// V1.3.4: recordatorio de WhatsApp una hora antes de cada cita confirmada, con la
// plantilla aprobada en Meta y enviado por la automatización de AtlasFlow.
import { normalizePhone } from '../followups/policy.js';
import { atlasflowRequest, atlasflowAccepted, atlasflowReceipt } from '../followups/atlasflow.js';

export const CHATFUEL_FROM_ID = '24020';
const MINUTE = 60000;
export const SEND_BEFORE_MINUTES = 60;
// Si faltan menos de 10 minutos ya no se envía; tampoco a citas agendadas con
// menos de 75 minutos de anticipación (el cliente acaba de recibir la confirmación).
export const LATEST_SEND_MINUTES = 10;
export const MIN_NOTICE_MINUTES = 75;

export function readReminderConfig(env = process.env) {
  const url = env.APPOINTMENT_REMINDER_WEBHOOK_URL || '';
  let valid = false;
  try { atlasflowRequest(url, { fromId: CHATFUEL_FROM_ID, dealId: '1', phone: '573000000000' }); valid = true; }
  catch { valid = false; }
  return { enabled: env.APPOINTMENT_REMINDER_ENABLED === 'true' && valid, requested: env.APPOINTMENT_REMINDER_ENABLED === 'true',
    valid, url };
}

export function createReminderStore(pool) {
  return {
    async due(now) {
      const [rows] = await pool.execute(`SELECT c.id, c.inicio, p.telefono,
          COALESCE(JSON_UNQUOTE(JSON_EXTRACT(c.respuesta,'$.crmSync.dealId')),
                   JSON_UNQUOTE(JSON_EXTRACT(c.solicitud,'$.bitrixDealId'))) AS deal_id
        FROM chatfuel_citas c JOIN chatfuel_perfiles p ON p.codigo=c.cliente_codigo
        WHERE c.estado='confirmed' AND c.inicio>? AND c.inicio<=?
          AND c.creado_en<=DATE_SUB(c.inicio, INTERVAL ${MIN_NOTICE_MINUTES} MINUTE)
          AND JSON_EXTRACT(COALESCE(c.respuesta, JSON_OBJECT()),'$.reminder') IS NULL
        ORDER BY c.inicio LIMIT 20`,
      [new Date(now + LATEST_SEND_MINUTES * MINUTE), new Date(now + SEND_BEFORE_MINUTES * MINUTE)]);
      return rows.map(row => ({ id: row.id, startAt: new Date(row.inicio).toISOString(), phone: row.telefono,
        dealId: row.deal_id == null ? null : String(row.deal_id) }));
    },
    // Reserva atómica: solo una instancia gana la cita y nunca se envía dos veces.
    async claim(id, at) {
      const [result] = await pool.execute(`UPDATE chatfuel_citas
        SET respuesta=JSON_SET(COALESCE(respuesta, JSON_OBJECT()),'$.reminder',JSON_OBJECT('status','sending','at',?))
        WHERE id=? AND estado='confirmed' AND JSON_EXTRACT(COALESCE(respuesta, JSON_OBJECT()),'$.reminder') IS NULL`, [at, id]);
      return Number(result.affectedRows) === 1;
    },
    async release(id) {
      await pool.execute(`UPDATE chatfuel_citas SET respuesta=JSON_REMOVE(respuesta,'$.reminder') WHERE id=?`, [id]);
    },
    async finish(id, outcome) {
      await pool.execute(`UPDATE chatfuel_citas SET respuesta=JSON_SET(respuesta,'$.reminder',JSON_EXTRACT(?,'$')) WHERE id=?`,
        [JSON.stringify(outcome), id]);
    },
  };
}

export function createReminderService({ config, store, bitrix, fetchImpl = fetch, now = Date.now, logger = console }) {
  const status = { enabled: config.enabled, lastRun: null, lastError: null, sent: 0 };
  let running = false;
  async function send(appointment) {
    const at = new Date(now()).toISOString();
    if (!await store.claim(appointment.id, at)) return 'ocupado';
    const phone = normalizePhone(appointment.phone);
    if (!phone || !/^[1-9]\d*$/.test(appointment.dealId || '')) {
      await store.finish(appointment.id, { status: 'omitido', reason: 'SIN_NEGOCIACION_O_TELEFONO', at });
      return 'omitido';
    }
    try {
      const deal = await bitrix.call('crm.deal.get', { id: appointment.dealId });
      if (deal?.CLOSED === 'Y') {
        await store.finish(appointment.id, { status: 'omitido', reason: 'NEGOCIACION_CERRADA', at });
        return 'omitido';
      }
    } catch {
      // Sin Bitrix no se sabe si la cita sigue en pie: se libera para el próximo ciclo.
      await store.release(appointment.id);
      return 'reintentar';
    }
    const context = { fromId: CHATFUEL_FROM_ID, dealId: appointment.dealId, phone };
    const request = atlasflowRequest(config.url, context);
    let result;
    try {
      const response = await fetchImpl(request.url, { method: 'POST', redirect: 'error',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(request.body), signal: AbortSignal.timeout(20000) });
      result = await response.json().catch(() => null);
      if (!response.ok && response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) {
        await store.finish(appointment.id, { status: 'error', httpStatus: response.status, at });
        return 'error';
      }
    } catch {
      // Respuesta incierta: Atlas pudo haberlo enviado; no se reintenta para no duplicar.
      await store.finish(appointment.id, { status: 'incierto', at });
      return 'incierto';
    }
    if (!atlasflowAccepted(result)) {
      await store.finish(appointment.id, { status: 'incierto', at });
      return 'incierto';
    }
    await store.finish(appointment.id, { status: 'enviado', dealId: appointment.dealId,
      messageId: atlasflowReceipt(result, context)?.messageId || null, at });
    status.sent++;
    return 'enviado';
  }
  async function tick() {
    if (!config.enabled || running) return;
    running = true;
    try {
      for (const appointment of await store.due(now())) await send(appointment);
      status.lastRun = new Date(now()).toISOString(); status.lastError = null;
    } catch { status.lastError = 'APPOINTMENT_REMINDER_FAILED'; logger.error?.('No se pudo enviar recordatorios de cita.'); }
    finally { running = false; }
  }
  return { tick, send, status };
}

export function startReminderWorker(service, { intervalMs = 60000 } = {}) {
  if (!service.status.enabled) return () => {};
  const timer = setInterval(() => void service.tick(), intervalMs); timer.unref();
  void service.tick(); return () => clearInterval(timer);
}
