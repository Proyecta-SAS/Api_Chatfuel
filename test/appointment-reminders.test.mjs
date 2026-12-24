import test from 'node:test';
import assert from 'node:assert/strict';
import { readReminderConfig, createReminderService, createReminderStore } from '../src/calendar/reminders.js';

const query = new URLSearchParams({ uuid: '00000000-0000-0000-0000-000000000002', from_id: '24020', etapa: 'Cita' });
const url = `https://atlasflow.proyectasolutions.co/app-whatsapp-automation/bitrix?${query}`;
const delivered = { accepted: true, actions_result: { primary_action: { artifacts: { delivery_result: {
  mode: 'wasapi', status: 'submitted_wasapi', can_dispatch: true, http_status: 200,
  response_payload: { sent: 1, not_sent: 0, logs: [{ success: true, id: 555, from_id: '24020', recipient: '573001234567' }] } } } } } };

function fakeStore(rows) {
  const claimed = new Set(), outcomes = {}, released = [];
  return { outcomes, released,
    async due() { return rows.filter(row => !claimed.has(row.id)); },
    async claim(id) { if (claimed.has(id)) return false; claimed.add(id); return true; },
    async release(id) { claimed.delete(id); released.push(id); },
    async finish(id, outcome) { outcomes[id] = outcome; } };
}
const row = { id: 'c1', startAt: '2026-12-29T15:00:00.000Z', phone: '573001234567', dealId: '4321' };
const bitrix = (deal = { ID: '4321', CLOSED: 'N' }) => ({ calls: 0, async call(method, params) {
  this.calls++; assert.equal(method, 'crm.deal.get'); assert.equal(params.id, '4321'); return deal; } });

test('apagado o con una URL que no es de Atlas para la línea 24020 no se activa', () => {
  assert.equal(readReminderConfig({}).enabled, false);
  assert.equal(readReminderConfig({ APPOINTMENT_REMINDER_WEBHOOK_URL: url }).enabled, false);
  assert.equal(readReminderConfig({ APPOINTMENT_REMINDER_ENABLED: 'true', APPOINTMENT_REMINDER_WEBHOOK_URL: url }).enabled, true);
  const dalia = url.replace('from_id=24020', 'from_id=25152');
  assert.equal(readReminderConfig({ APPOINTMENT_REMINDER_ENABLED: 'true', APPOINTMENT_REMINDER_WEBHOOK_URL: dalia }).enabled, false);
});

test('envía un solo recordatorio por cita con el body de Atlas y guarda el recibo', async () => {
  const store = fakeStore([row]); const posts = [];
  const service = createReminderService({ config: { enabled: true, url }, store, bitrix: bitrix(), logger: {},
    fetchImpl: async (target, request) => { posts.push([target, JSON.parse(request.body)]); return Response.json(delivered); } });
  await service.tick(); await service.tick();
  assert.equal(posts.length, 1);
  assert.equal(posts[0][0], 'https://atlasflow.proyectasolutions.co/app-whatsapp-automation/bitrix');
  assert.deepEqual(posts[0][1], { deal_id: '4321', uuid: '00000000-0000-0000-0000-000000000002', from_id: '24020',
    numero_cel: '573001234567', etapa: 'Cita', variables: {} });
  assert.equal(store.outcomes.c1.status, 'enviado'); assert.equal(store.outcomes.c1.messageId, '555');
});

test('no envía si la negociación está cerrada o no tiene negociación', async () => {
  const store = fakeStore([row, { ...row, id: 'c2', dealId: null }]); let posts = 0;
  const service = createReminderService({ config: { enabled: true, url }, store, bitrix: bitrix({ CLOSED: 'Y' }), logger: {},
    fetchImpl: async () => { posts++; return Response.json(delivered); } });
  await service.tick();
  assert.equal(posts, 0);
  assert.equal(store.outcomes.c1.reason, 'NEGOCIACION_CERRADA');
  assert.equal(store.outcomes.c2.reason, 'SIN_NEGOCIACION_O_TELEFONO');
});

test('si Bitrix falla la cita se libera; si Atlas no confirma no se reintenta', async () => {
  const store = fakeStore([row]);
  const down = { async call() { throw new Error('down'); } };
  await createReminderService({ config: { enabled: true, url }, store, bitrix: down, logger: {},
    fetchImpl: async () => assert.fail('no debe enviar') }).tick();
  assert.deepEqual(store.released, ['c1']);
  let posts = 0;
  const service = createReminderService({ config: { enabled: true, url }, store, bitrix: bitrix(), logger: {},
    fetchImpl: async () => { posts++; return Response.json({ accepted: false }); } });
  await service.tick(); await service.tick();
  assert.equal(posts, 1); assert.equal(store.outcomes.c1.status, 'incierto');
});

test('apagado no consulta citas', async () => {
  const store = { async due() { assert.fail('no debe consultar'); } };
  await createReminderService({ config: { enabled: false, url }, store, bitrix: bitrix() }).tick();
});

test('la consulta busca citas confirmadas entre 10 y 60 minutos sin recordatorio previo', async () => {
  const calls = [];
  const pool = { async execute(sql, params) { calls.push([sql, params]);
    return [[{ id: 'c1', inicio: new Date('2026-12-29T15:00:00Z'), telefono: '573001234567', deal_id: 4321 }]]; } };
  const now = Date.parse('2026-12-29T14:05:00Z');
  const [due] = await createReminderStore(pool).due(now);
  assert.deepEqual(due, { id: 'c1', startAt: '2026-12-29T15:00:00.000Z', phone: '573001234567', dealId: '4321' });
  const [sql, params] = calls[0];
  assert.match(sql, /estado='confirmed'/); assert.match(sql, /\$\.reminder'\) IS NULL/);
  assert.deepEqual(params.map(value => value.toISOString()), ['2026-12-29T14:15:00.000Z', '2026-12-29T15:05:00.000Z']);
});
