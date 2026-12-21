import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createHandler, profileComment } from '../src/connector.mjs';

const CONTACT = 'wa_999999999999_888888888888_573000000001';
const SECRET = 'local-test-secret-for-mock-testing-only-12345';
const START = Date.parse('2026-11-03T21:00:00Z');
const SLOTS = [
  { startAt: '2026-11-04T14:00:00Z', advisorId: 'advisor-one' },
  { startAt: '2026-11-04T14:40:00Z', advisorId: 'advisor-one' },
  { startAt: '2026-11-04T15:20:00Z', advisorId: 'advisor-one' },
  { startAt: '2026-11-04T18:00:00Z', advisorId: 'advisor-one' },
  { startAt: '2026-11-04T18:40:00Z', advisorId: 'advisor-one' },
  { startAt: '2026-11-04T19:20:00Z', advisorId: 'advisor-one' },
  { startAt: '2026-11-05T15:00:00Z', advisorId: 'advisor-two' },
  { startAt: '2026-11-05T15:40:00Z', advisorId: 'advisor-two' },
  { startAt: '2026-11-05T16:20:00Z', advisorId: 'advisor-two' },
  { startAt: '2026-11-05T19:00:00Z', advisorId: 'advisor-two' },
  { startAt: '2026-11-05T19:40:00Z', advisorId: 'advisor-two' },
  { startAt: '2026-11-05T20:20:00Z', advisorId: 'advisor-two' },
  { startAt: '2026-11-06T16:00:00Z', advisorId: 'advisor-one' },
].map(slot => ({ ...slot, endAt: new Date(Date.parse(slot.startAt) + 2_700_000).toISOString() }));

function fixture({ initial = {}, bookingError = null, invalidBooking = false,
  human = false, live = true, failLead = false, latestText = 'Sí, quiero agendar una llamada',
  naturalStatus = 'closed', naturalAssignee = 'FuelyAIAssignee', botReplied = true, botReplyText = undefined, staleHandoffIndex = false, previousReply = '', olderMessages = [], availabilitySlots = SLOTS,
  inaccessibleEarlierContact = false, transferredEarlierContact = false, externalEarlierContact = false,
  database = null, stagePending = false, resolveError = null, resolveErrorCode = null, availabilityErrors = [], bookingMessages = [], bookingBarrier = null, incomingSentTime = new Date(START).toISOString(), extraEnv = {} } = {}) {
  const fields = { nombre_completo: 'Persona de Prueba', ciudad_municipio: 'Bogotá',
    obligacion_vivienda_activa: 'si',rch_banco:'Bancolombia',rch_reportes_negativos:'no',rch_puede_aumentar_cuota:'si',
    rch_plazo_inicial:'20 años',rch_tiempo_pagando:'10 años', ...initial };
  const calls = [];
  const initialSearchFields = { ...fields };
  let time = START;
  let failed = false;
  const mockFetch = async (url, init) => {
    const payload = JSON.parse(init.body);
    calls.push({ url, payload, headers: init.headers });
    if (url.endsWith('/graphql')) {
      if (payload.query.includes('query NaturalBookingContext')) return Response.json({ data: { bot: { contact:{assignee:naturalAssignee ? {__typename:naturalAssignee}:null},conversation: {
        status: naturalStatus, messages: { edges: [...(botReplied ? [{ node: { __typename: 'WhatsAppOutTextMessage', id: 'outgoing-1', ...(botReplyText ? { text: botReplyText } : {}) } }] : []), { node: { __typename: 'WhatsAppInTextMessage', id: 'incoming-1', text: latestText,sentTime:incomingSentTime } }, ...(previousReply ? [{ node: { __typename: 'WhatsAppOutTextMessage', id: 'offer-1', text: previousReply } }] : []), ...olderMessages.map(node => ({ node }))] },
      } } } });
      if (payload.query.includes('mutation NaturalBookingFlow')) return Response.json({ data: {
        conversationFinishSendToFlow: { id: CONTACT, status: 'closed' },
      } });
      if (payload.query.includes('query HandoffCandidates')) return Response.json({ data: { bot: { contactChatsConnection: {
          edges: [...(inaccessibleEarlierContact||externalEarlierContact?[{node:{id:'wa_999999999999_888888888888_573000000002',phone:'573000000002',assignee:externalEarlierContact?{__typename:'ExternalAppAssignee'}:{__typename:'PublicUserAccount',accountType:'Human'},attributes:[]}}]:[]),{ node: { id: CONTACT, name: 'Perfil WhatsApp de prueba', phone: '573000000001',
          assignee: human === 'shared' ? null : human ? { __typename: 'PublicUserAccount', accountType: 'Human' } : { __typename: 'FuelyAIAssignee' },
          attributes: Object.entries(staleHandoffIndex ? initialSearchFields : fields).map(([name, value]) => ({ attr: { name }, value: { stringValue: String(value) } })),
        } }], pageInfo: { hasNextPage: false, endCursor: null },
      } } } });
      if(payload.query.includes('query HandoffState')&&payload.variables.id?.endsWith('000002'))throw Object.assign(
        new Error(transferredEarlierContact?'INVALID_BITRIX_DEAL':'CHATFUEL_UNAVAILABLE'),
        {code:transferredEarlierContact?'INVALID_BITRIX_DEAL':'CHATFUEL_UNAVAILABLE'});
      if (payload.query.includes('query HandoffState')) return Response.json({ data: { bot: {
        conversation: { status: live ? 'open' : 'closed' },
      } } });
      if (payload.query.includes('query BookingContact')) return Response.json({ data: { bot: { contact: {
        id: CONTACT, phone: '573000000001', attributes: Object.entries(fields).map(([name, value]) =>
          ({ attr: { name }, value: { stringValue: String(value) } })),
      },conversation:{messages:{edges:bookingMessages.map(node=>({node}))}} } } });
      const data = {};
      for (const match of payload.query.matchAll(/a(\d+):contactAttributeUpdate\(id:\$id,attrName:("(?:\\.|[^"\\])*"),attrValue:\$v\d+\)/g)) {
        fields[JSON.parse(match[2])] = payload.variables[`v${match[1]}`];
        data[`a${match[1]}`] = { id: CONTACT };
      }
      assert.ok(Object.keys(data).length, 'Mutation must update known custom attributes');
      return Response.json({ data });
    }
    if (url.endsWith('/prospecting-bot/lead')) return Response.json({ ok: !failLead, persisted: !failLead, clientId: failLead ? null : 'CLI-MOCK-ONLY' });
    if (url.endsWith('/leads/resolve')) return resolveError
      ? Response.json({ ok: false, error: { code: 'UNAUTHORIZED' } }, { status: resolveError })
      : Response.json({ ok: true, data: { clientCode: 'CLI-MOCK-ONLY', advisorAssigned: true, created: false } });
    if (url.endsWith('/availability')) {
      const failure = availabilityErrors.shift();
      if (failure === 'network') throw new TypeError('Synthetic network error');
      if (failure) return Response.json({ ok: false }, { status: failure });
      return Response.json({ ok: true, data: {
      source: 'bitrix_accessibility', slots: availabilitySlots.filter(s => !payload.excludeStarts.includes(s.startAt))
        // V1.3.0: Bitrix devuelve huecos de la duración pedida (RCH 45, PNNC 30).
        .map(s => ({ ...s, endAt: new Date(Date.parse(s.startAt) + payload.durationMinutes * 60_000).toISOString() })),
      } });
    }
    if (url.endsWith('/appointments')) {
      if (bookingBarrier) await bookingBarrier();
      if (bookingError === 'advisor-removed' && !failed) {
        failed = true;
        throw Object.assign(new Error('INVALID_ADVISOR'), { retryable: false });
      }
      if (bookingError === 'conflict' && !failed) {
        failed = true;
        return Response.json({ ok: false, error: { code: 'SLOT_UNAVAILABLE' } }, { status: 409 });
      }
      if (bookingError === 'network-once' && !failed) { failed = true; throw new Error('simulated lost response'); }
      return Response.json({ ok: true, data: { appointmentId: 'mock-booking', bitrixEventId: invalidBooking ? '' : '12345',
        ...(payload.bitrixDealId ? { crmSync: { dealId: payload.bitrixDealId, stageId: payload.bitrixStageId, status: stagePending ? 'pending' : 'completed' } } : {}),
        status: 'confirmed', startAt: payload.startAt, endAt: new Date(Date.parse(payload.startAt) + payload.durationMinutes * 60_000).toISOString() } });
    }
    if (url.endsWith('/appointments/retry-crm')) return Response.json({ ok: true, data: { results: [
      { appointmentId: payload.appointmentId, crmSync: { dealId: '777', stageId: 'C370:EXECUTING', status: 'completed' } },
    ] } });
    throw new Error(`Unexpected mocked endpoint: ${url}`);
  };
  const handle = createHandler({ env: { CHATFUEL_BOT_ID: 'mock-bot', CHATFUEL_BOOKING_SECRET: SECRET,
    CHATFUEL_API_TOKEN: 'mock-chatfuel-token', CHATFUEL_BOOKING_FLOW_ID: 'mock-flow', ...extraEnv }, fetchImpl: mockFetch, now: () => time, database, scheduling: { isTransferredClient:async phone=>transferredEarlierContact && phone==='573000000002', request: async (path, body, key) => {
      if(resolveErrorCode && path.endsWith('/leads/resolve'))throw Object.assign(new Error(resolveErrorCode),{code:resolveErrorCode,retryable:false});
      const response = await mockFetch('local:' + path, { body: JSON.stringify(body), headers: { 'Idempotency-Key': key } });
      const result = await response.json();
      if (!response.ok || result.ok !== true) throw Object.assign(new Error(
        response.status === 401 || response.status === 403 ? 'CRM_UNAUTHORIZED'
        : response.status === 409 && result.error?.code === 'SLOT_UNAVAILABLE' ? 'SLOT_UNAVAILABLE' : 'CRM_UNAVAILABLE'),
        { retryable: response.status >= 500 || response.status === 429 });
      return result;
    } } });
  const request = async (operation = 'step', answer, extras = {}) => {
    if (answer !== undefined) fields.bitrix_agenda_respuesta = answer;
    const response = await handle(new Request('https://connector.mock.invalid/booking', { method: 'POST',
      headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contactId: CONTACT, operation, ...extras }) }));
    return { status: response.status, ...await response.json() };
  };
  const bookings = () => calls.filter(c => c.url.endsWith('/appointments'));
  return { fields, calls, request, handle, bookings, advance: ms => { time += ms; } };
}

// Ruta aprobada: al aceptar la cita se ofrece de una vez la lista de horarios.
async function prepareOptions(f) {
  return f.request('start');
}
const stateOf = f => JSON.parse(Buffer.from(f.fields.bitrix_agenda_estado.split('.')[0], 'base64url'));
// Estado firmado como lo dejaba la versión anterior (franja → día → hora, nombre,
// ciudad o crédito activo). Las conversaciones abiertas deben seguir reanudando.
function legacyState(f, state, expires = START + 30 * 60_000) {
  const payload = Buffer.from(JSON.stringify({ clientCode: 'CLI-MOCK-ONLY', ...state, engine: 'local-v1', contactId: CONTACT, expires })).toString('base64url');
  f.fields.bitrix_agenda_estado = `${payload}.${createHmac('sha256', SECRET).update(payload).digest('base64url')}`;
}

test('accepts customer-written dates only when they match an offered day', async () => {
  // Paso de día heredado: las fechas libres del cliente se reconocen sin repetir la pregunta.
  for (const answer of ['miércoles 4 de noviembre','4 Noviembre','miércoles, 4 de noviembre de 2026','04/11/2026','4-11-2026',
    'Jueves 5','5 de noviembre jueves','5 jueves','el jueves','5 de Noviembre Jueves']) {
    const f=fixture();legacyState(f,{step:'period'});await f.request('step','en la mañana');
    const result=await f.request('step',answer);
    assert.match(result.message,/horarios libres/,answer);assert.equal(f.bookings().length,0);
    assert.doesNotMatch(result.message,/\b(?:1[3-9]|2\d):\d\d\b/,answer);
  }
  for (const answer of ['jueves 4 de noviembre','04/12/2026','04/11/2025','¿el 4 de noviembre?']) {
    const f=fixture();legacyState(f,{step:'period'});await f.request('step','en la mañana');
    assert.match((await f.request('step',answer)).message,/No logré identificar el día/,answer);assert.equal(f.bookings().length,0);
  }
});

test('el paso de día heredado no repite la misma pregunta: al segundo fallo pasa a un asesor', async () => {
  const f=fixture();legacyState(f,{step:'period'});await f.request('step','en la mañana');
  const first=await f.request('step','el que sea');
  assert.match(first.message,/No logré identificar el día/);assert.match(first.message,/1\. /);
  const second=await f.request('step','el otro');
  assert.equal(second.human,'si');assert.match(second.message,/asesor/);
  assert.notEqual(first.message,second.message);assert.equal(f.bookings().length,0);
});

test('resuming a cancelled or expired choice refreshes browsing without booking', async () => {
  for(const expired of [false,true]) {
    const f=fixture();await prepareOptions(f);await f.request('step','1');
    await f.request('step','CANCELAR');
    if(expired)f.advance(31*60_000);
    const resumed=await f.request('step','1');
    assert.match(resumed.message,/horarios disponibles/);assert.equal(f.bookings().length,0);
    assert.equal(stateOf(f).step,'choose');
  }
});

test('accepts a municipality followed by its department in parentheses', async () => {
  // Una conversación que quedó en la pregunta de ciudad (versión anterior) sigue funcionando.
  const f=fixture({initial:{nombre_completo:'Persona de Prueba',ciudad_municipio:''}});
  legacyState(f,{step:'city',clientCode:undefined});
  const result=await f.request('step','Manizales (Caldas)');
  assert.equal(f.fields.ciudad_municipio,'Manizales (Caldas)');assert.match(result.message,/horarios disponibles/);
});

test('una aceptación repetida tras el acuse retoma la oferta aceptada una sola vez',async()=>{
  for(const latestText of ['dale','dalee','de acuerdo']){
    const f=fixture({latestText,initial:{'last user freeform input':latestText},
      previousReply:'¡Con gusto! 😊 Revisemos los horarios para tu cita',olderMessages:[
        {__typename:'WhatsAppInTextMessage',text:'si'},
        {__typename:'WhatsAppOutTextMessage',text:'¿Te gustaría agendar una asesoría virtual de 30 minutos por Zoom con un asesor?'},
      ]});
    await f.handle.synchronizeHandoffs();await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
    assert.equal(f.bookings().length,0);
  }
  // V1.2.11: desde el flujo del 30/11 el anuncio de la IA («Revisemos los
  // horarios para tu cita») abre la agenda aunque el sí fuera a la cuota; si el
  // cliente vuelve a escribir antes de que se abra, el anuncio sigue valiendo una vez.
  const f=fixture({latestText:'si',initial:{'last user freeform input':'si'},
    previousReply:'¡Con gusto! Revisemos los horarios para tu cita',olderMessages:[
      {__typename:'WhatsAppInTextMessage',text:'si'},
      {__typename:'WhatsAppOutTextMessage',text:'¿Puedes aumentar un poco la cuota?'},
    ]});
  await f.handle.synchronizeHandoffs();await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
  // Si el flujo ya mostró los horarios después del anuncio, no se vuelve a abrir.
  const shown=fixture({latestText:'si',initial:{'last user freeform input':'si'},
    previousReply:'🗓️ Estos son los horarios disponibles para tu asesoría virtual de 30 minutos (hora de Colombia): 1. 9:00 a. m.',olderMessages:[
      {__typename:'WhatsAppOutTextMessage',text:'¡Con gusto! Revisemos los horarios para tu cita'},
      {__typename:'WhatsAppInTextMessage',text:'si'},
    ]});
  await shown.handle.synchronizeHandoffs();
  assert.equal(shown.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,0);
});

test('V1.2.6: una cita que ya pasó no impide abrir la agenda de una nueva solicitud',async()=>{
  const f=fixture();
  await prepareOptions(f);await f.request('step','1');await f.request('step','si');
  assert.equal(f.bookings().length,1);
  f.advance(7*24*60*60_000);
  const renewed=await f.request('start');
  // La agenda consulta horarios de nuevo (los de prueba ya pasaron: no_slots).
  assert.doesNotMatch(renewed.message,/fecha ya pasó|verificar el estado/);
  assert.ok(['choose','no_slots'].includes(stateOf(f).step),stateOf(f).step);
  assert.equal(f.bookings().length,1);
});

test('negar o condicionar otra cita no se interpreta como aceptación',async()=>{
  for(const answer of ['no me gustaría ver otro horario','no quiero otra cita',
    'no quiero ver otros horarios','tal vez me gustaría ver otro horario',
    'no sé si quiero otra cita','quiero otro horario solo si es gratis',
    'me gustaría saber cuánto cuesta','¿tengo que reservar otra cita?']){
    const f=fixture();
    await prepareOptions(f);await f.request('step','1');await f.request('step','si');
    f.advance(7*24*60*60_000);await f.request('start');
    const response=await f.request('step',answer);
    assert.doesNotMatch(response.message,/horarios disponibles|mañana o en la tarde/,answer);
    assert.equal(f.bookings().length,1);
  }
});

test('pedir otros horarios en una confirmación no confirma automáticamente la reserva',async()=>{
  const f=fixture();await prepareOptions(f);
  const chosen=(await f.request('step','1'));assert.match(chosen.message,/Confirmamos tu asesoría/);
  const firstSlot=stateOf(f).slot.startAt;
  for(const answer of ['me gustaría ver otro horario','prefiero cambiar el horario']){
    const response=await f.request('step',answer);
    assert.match(response.message,/horarios disponibles/,answer);assert.equal(stateOf(f).step,'choose');
    assert.ok(stateOf(f).slots.every(slot=>slot.startAt!==firstSlot),answer);
    assert.equal(f.bookings().length,0);
    await f.request('step','1');
  }
});

test('la hora escrita con punto selecciona únicamente el horario ofrecido y pide confirmación',async()=>{
  // V1.3.1: con citas de 1 hora la última hora posible es 16:00.
  for(const answer of ['16.00','16:00','4.00 pm','4.00 p. m.','a las 16.00']){
    const slot={startAt:'2026-11-05T21:00:00Z',endAt:'2026-11-05T22:00:00Z',advisorId:'advisor-one'};
    const f=fixture({availabilitySlots:[slot]});
    await f.request('start');
    const result=await f.request('step',answer);
    assert.match(result.message,/Elegiste/,answer);assert.match(result.message,/4:00 p/);
    assert.equal(f.bookings().length,0);
  }
});

test('una reserva lenta cambia el aviso de timeout a verificación en curso antes de terminar',async()=>{
  let started,release;
  const reached=new Promise(resolve=>{started=resolve;});
  const barrier=new Promise(resolve=>{release=resolve;});
  const f=fixture({bookingBarrier:async()=>{started();await barrier;}});
  await prepareOptions(f);await f.request('step','1');
  // The flow seeds these fallback attributes before invoking the connector.
  f.fields.bitrix_agenda_mensaje='No pude verificar la agenda en este momento.';
  f.fields.bitrix_agenda_finalizada='si';
  const pending=f.request('step','si');
  try {
    await reached;
    assert.match(f.fields.bitrix_agenda_mensaje,/Estoy verificando tu reserva/);
    assert.match(f.fields.bitrix_agenda_mensaje,/continuar/);
    assert.doesNotMatch(f.fields.bitrix_agenda_mensaje,/No pude|quedó agendada/);
    assert.equal(f.fields.bitrix_agenda_finalizada,'no');
    assert.equal(f.fields.bitrix_reserva_pendiente,'si');
  } finally {release();}
  assert.match((await pending).message,/quedó agendada/);
  assert.equal(f.fields.bitrix_reserva_pendiente,'no');
  assert.equal(f.fields.bitrix_agenda_finalizada,'si');
  assert.match((await f.request('step','continuar')).message,/ya está confirmada/);
  assert.equal(f.bookings().length,1);
});

test('un error real de reserva sustituye el aviso de espera y conserva la reserva pendiente',async()=>{
  const f=fixture({bookingError:'network-once'});
  await prepareOptions(f);await f.request('step','1');
  const failed=await f.request('step','si');
  assert.equal(failed.error,'BOOKING_CHECK_REQUIRED');
  assert.equal(f.fields.bitrix_agenda_mensaje,failed.message);
  assert.equal(f.fields.bitrix_agenda_finalizada,'si');
  assert.equal(f.fields.bitrix_reserva_pendiente,'si');
});

test('una cita confirmada futura sigue protegida ante una nueva solicitud',async()=>{
  const f=fixture();
  await prepareOptions(f);await f.request('step','1');await f.request('step','si');
  const repeated=await f.request('start');
  assert.match(repeated.message,/ya está confirmada/);
  assert.match(repeated.message,/último extracto de tu crédito en PDF/);
  assert.equal(f.bookings().length,1);
});

test('la cita futura se informa con su fecha aunque el estado de conversación haya vencido',async()=>{
  const f=fixture();
  await prepareOptions(f);await f.request('step','1');await f.request('step','si');
  f.advance(31*60_000);
  const response=await f.request('start');
  assert.match(response.message,/ya está confirmada/);
  assert.match(response.message,/último extracto de tu crédito en PDF/);
  assert.doesNotMatch(response.message,/no pude|verificando/i);
  assert.equal(f.bookings().length,1);
});

test('la propuesta de incremento mínimo permite completar datos y mostrar días y horarios reales',async()=>{
  const f=fixture({initial:{rch_puede_aumentar_cuota:'desconocido',nombre_completo:'',ciudad_municipio:'',obligacion_vivienda_activa:''},
    bookingMessages:[{__typename:'WhatsAppInTextMessage',text:'Si podría'},
      {__typename:'WhatsAppOutTextMessage',text:'¿Te gustaría reducir el tiempo de pago de tu crédito hipotecario y los intereses que te cobra el banco, aumentando mínimamente tu cuota mensual?'}]});
  // Ruta aprobada: con el perfil aplicable no se piden nombre, ciudad ni crédito activo.
  const start=await f.request('start');
  assert.match(start.message,/horarios disponibles/);
  assert.doesNotMatch(start.message,/nombre completo|ciudad|hipotecario o leasing|mañana o en la tarde/);
  assert.equal(f.fields.obligacion_vivienda_activa,'si');
  assert.match((await f.request('step','1')).message,/Confirmamos tu asesoría/);
  assert.equal(f.fields.rch_puede_aumentar_cuota,'si');
  assert.equal(f.bookings().length,0);
});

test('un sí a la propuesta financiera no acepta agendar aunque el perfil ya esté completo',async()=>{
  const f=fixture({latestText:'Sí',initial:{'last user freeform input':'Sí'},previousReply:'¿Te gustaría reducir el tiempo de pago de tu crédito hipotecario y los intereses que te cobra el banco, aumentando mínimamente tu cuota mensual?'});
  await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,0);
  assert.equal(f.bookings().length,0);
});

test('la felicitación con invitación reconoce dale sin crear una reserva automática',async()=>{
  const f=fixture({latestText:'Dale',initial:{'last user freeform input':'Dale'},previousReply:'¡Felicitaciones! Aplicas para la reducción de crédito hipotecario según nuestros filtros iniciales. ¿Te gustaría agendar una cita de asesoría virtual de 30 minutos por Zoom con un asesor? Es una reunión a la que debes conectarte en el horario elegido.'});
  await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
  assert.equal(f.bookings().length,0);
});

test('retoma una agenda ya aceptada cuando se recupera el filtro confirmado',async()=>{
  const f=fixture({initial:{rch_puede_aumentar_cuota:'desconocido'},latestText:'Genial',
    bookingMessages:[{__typename:'WhatsAppInTextMessage',text:'Si podría'},
      {__typename:'WhatsAppOutTextMessage',text:'¿Tendrías la posibilidad de aumentar un poco el valor de tu cuota mensual?'}]});
  // First create the pending state before the original evidence becomes visible.
  const pending=fixture({initial:{rch_puede_aumentar_cuota:'desconocido'}});
  const response=await pending.request('start');
  f.fields.bitrix_agenda_estado=response.state;
  f.fields.solicitud_agendamiento='no';f.fields['last user freeform input']='Genial';
  await f.handle.synchronizeHandoffs();await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
  assert.equal(f.bookings().length,0);
});

test('al entrar a agenda conserva la corrección real y no repite tiempos financieros',async()=>{
  const bookingMessages=[
    {__typename:'WhatsAppInTextMessage',text:'10 años ya te lo habia dicho'},
    {__typename:'WhatsAppOutTextMessage',text:'Gracias por aclararlo 😊 Entonces tomo como plazo original 30 años. Ahora sí, ¿cuánto tiempo llevas pagando tu crédito?'},
    {__typename:'WhatsAppInTextMessage',text:'Ya te dije que 30 años'},
    {__typename:'WhatsAppOutTextMessage',text:'¿A cuántos años tomaste originalmente tu crédito?'}];
  const f=fixture({initial:{rch_plazo_inicial:'aproximadamente 28 años',rch_tiempo_pagando:'aproximadamente 6 años'},bookingMessages});
  const response=await f.request('start');
  assert.equal(f.fields.rch_plazo_inicial,'30 años');assert.equal(f.fields.rch_tiempo_pagando,'10 años');
  assert.match(response.message,/horarios disponibles/);assert.doesNotMatch(response.message,/tomaste|llevas pagando/);
});

test('la agenda confirma solo un perfil aplicable y conserva el aviso final de la cita',async()=>{
  const f=fixture();
  const start=await f.request('start');assert.match(start.message,/horarios disponibles/);assert.match(start.message,/1 hora/);
  const confirmation=await f.request('step','1');
  assert.match(confirmation.message,/^Elegiste el miércoles 4 de noviembre a las 9:00 a\. m\. \(hora de Colombia\)\. ¿Confirmamos tu asesoría\?/);
  for(const reply of [start,confirmation])assert.doesNotMatch(reply.message,/gratuita|PDF|titulares|extracto/);
  const result=await f.request('step','sí');
  assert.match(result.message,/^✅ Vale, Persona, quedó agendada tu cita el miércoles 4 de noviembre a las 9:00 a\. m\. \(hora de Colombia\) con un asesor\./);
  assert.match(result.message,/virtual por Zoom de 1 hora/);
  assert.match(result.message,/la asesoría inicial es gratuita/);
  assert.match(result.message,/Antes de la reunión el asesor te compartirá el enlace de Zoom\./);
  assert.match(result.message,/a nombre tuyo y de otra persona, es importante que también nos acompañe/);
  assert.match(result.message,/Vale Persona, casi se me olvida decirte 🤦🏻‍♀️, es importante que tengas el extracto del crédito en PDF/);
  assert.doesNotMatch(result.message,/Gracias por confiar/);
  assert.match(result.message,/Ten un buen día ☺️$/);
  // Un solo cierre, sin instrucciones contradictorias ni variables vacías.
  assert.doesNotMatch(result.message,/canal autorizado|No necesitas enviarlo|pendiente|undefined|null|\[|\{\{/);
  assert.equal(result.message.match(/casi se me olvida/g).length,1);
  // El flujo del 30/11 anuncia que el asesor comparte el enlace; el bot no publica ninguno.
  assert.doesNotMatch(result.message,/Tatiana|https?:\/\//);assert.equal(f.bookings().length,1);
});

test('la confirmación final omite el nombre cuando no se conoce, sin dejar variables vacías',async()=>{
  const f=fixture({initial:{nombre_completo:''}});
  await prepareOptions(f);await f.request('step','1');
  const result=await f.request('step','sí');
  assert.match(result.message,/^✅ Vale, quedó agendada tu cita/);
  assert.match(result.message,/\n\nVale, casi se me olvida decirte 🤦🏻‍♀️, es importante que tengas el extracto del crédito en PDF/);assert.match(result.message,/Ten un buen día ☺️$/);
  assert.doesNotMatch(result.message,/pendiente|undefined|null|, !/);
});

test('aceptación enfática y petición directa de horarios recuperan el flujo una sola vez',async()=>{
  for(const text of ['Que siiiiiii','Listo dame los horarios','Si me gustaría','Sí, me gustaría',
    'de acuerdo','sí claro','me parece bien','dale','listo','adelante','sigamos',
    'sí, claro, me gustaría mucho','ok gracias','Sí señora','👍',
    'me gustaria ver otro horario','quiero ver horarios disponibles','me interesa una nueva asesoría']){
    const f=fixture({latestText:text,initial:{'last user freeform input':text},previousReply:'¿Te gustaría agendar una llamada de 30 minutos con un asesor?'});
    await f.handle.synchronizeHandoffs();await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
    assert.equal(f.bookings().length,0);
  }
});

test('un filtro pendiente no consulta ni reserva; solo pregunta el dato que falta',async()=>{
  for(const initial of [{rch_banco:''},{rch_reportes_negativos:'pendiente'},
    {rch_puede_aumentar_cuota:'desconocido'},{rch_plazo_inicial:'aproximadamente 20 años'},{rch_tiempo_pagando:''}]){
    const f=fixture({initial});const result=await f.request('start');
    assert.equal(result.done,'si');assert.equal(f.fields.rch_estado_elegibilidad,'PENDIENTE');
    assert.equal(f.calls.filter(c=>c.url.endsWith('/availability')).length,0);assert.equal(f.bookings().length,0);
  }
});
test('BBVA declarado en el chat bloquea agenda aunque la captura antigua diga Bancolombia',async()=>{
  const f=fixture({bookingMessages:[{__typename:'WhatsAppInTextMessage',text:'BBVA'},
    {__typename:'WhatsAppOutTextMessage',text:'¿Con qué banco tienes actualmente tu crédito hipotecario?'}]});
  const result=await f.request('start');assert.equal(f.fields.rch_banco,'BBVA');
  assert.equal(f.fields.rch_estado_elegibilidad,'NO_APLICA');assert.equal(result.done,'si');
  assert.equal(f.bookings().length,0);assert.equal(f.calls.filter(c=>c.url.endsWith('/availability')).length,0);
});

test('una credencial rechazada tras confirmar el crédito conserva los datos sin anunciar una reserva', async () => {
  const f = fixture({ initial: { nombre_completo: '', ciudad_municipio: '', obligacion_vivienda_activa: '' }, resolveError: 401 });
  const response = await f.request('start');
  assert.equal(response.status, 200);
  assert.equal(response.error, 'BOOKING_LOOKUP_FAILED');
  assert.equal(response.cause, 'CRM_UNAUTHORIZED');
  assert.match(response.message, /no se ha solicitado/);
  assert.equal(f.fields.obligacion_vivienda_activa, 'si');
  assert.equal(f.bookings().length, 0);
  assert.notEqual(f.fields.bitrix_reserva_pendiente, 'si');
  assert.equal(f.calls.filter(c => c.url.endsWith('/leads/resolve')).length, 1);
});

test('las consultas de horarios toleran dos fallos temporales sin duplicar reservas', async () => {
  const f = fixture({ availabilityErrors: [503, 'network'] });
  const response = await f.request('start');
  assert.equal(response.error, undefined);
  assert.match(response.message, /horarios disponibles/);
  assert.equal(f.calls.filter(c => c.url.endsWith('/availability')).length, 3);
  assert.equal(f.bookings().length, 0);
});

test('los fallos persistentes de consulta terminan con un mensaje recuperable y sin reservar', async () => {
  const f = fixture({ availabilityErrors: [503, 503, 503, 503] });
  const response = await f.request('start');
  assert.equal(response.error, 'BOOKING_LOOKUP_FAILED');
  assert.equal(f.calls.filter(c => c.url.endsWith('/availability')).length, 3);
  assert.equal(f.bookings().length, 0);
  assert.notEqual(f.fields.bitrix_reserva_pendiente, 'si');
});

test('un perfil rechazado no repite comentarios ni anuncia una reserva pendiente', async () => {
  const f = fixture({ failLead: true });
  const response = await f.request('start');
  assert.equal(response.error, 'BOOKING_LOOKUP_FAILED');
  assert.equal(f.calls.filter(c => c.url.endsWith('/prospecting-bot/lead')).length, 1);
  assert.equal(f.bookings().length, 0);
});

test('un horario rechazado no queda como reserva incierta si falla la siguiente consulta', async () => {
  const failures = [];
  const f = fixture({ bookingError: 'conflict', availabilityErrors: failures });
  await prepareOptions(f);
  await f.request('step', '1');
  failures.push(503, 503, 503);
  const response = await f.request('step', 'sí');
  assert.equal(response.error, 'BOOKING_LOOKUP_FAILED');
  assert.equal(f.fields.bitrix_reserva_pendiente, 'no');
  assert.equal(f.bookings().length, 1);
});

test('busca MySQL antes de reservar y envía negociación y etapa exactas', async () => {
  let lookups = 0;
  const f = fixture({ database: { async findClienteByPhone(phone) {
    assert.equal(phone, '573000000001');
    assert.equal(f.bookings().length, 0);
    lookups++;
    return { id_negociacion: '777' };
  } } });
  await prepareOptions(f);
  await f.request('step', '1');
  assert.equal(lookups, 0);
  const response = await f.request('step', 'sí');
  assert.match(response.message, /quedó agendada/);
  assert.equal(lookups, 1);
  assert.equal(f.bookings()[0].payload.bitrixDealId, '777');
  assert.equal(f.bookings()[0].payload.bitrixStageId, 'C370:EXECUTING');
  assert.equal(f.fields.bitrix_negociacion_sync, 'completado');
  await f.request('step', 'sí');
  assert.equal(f.bookings().length, 1);
  assert.equal(lookups, 1);
});

test('un cliente ausente en MySQL conserva el contrato anterior', async () => {
  const f = fixture({ database: { findClienteByPhone: async () => null } });
  await prepareOptions(f);
  await f.request('step', '1');
  assert.match((await f.request('step', 'sí')).message, /quedó agendada/);
  assert.equal('bitrixDealId' in f.bookings()[0].payload, false);
  assert.equal('bitrixStageId' in f.bookings()[0].payload, false);
  assert.equal(f.fields.bitrix_negociacion_sync, 'no_aplica');
});

test('error de MySQL o teléfono ambiguo no crean citas ni marcan reserva pendiente', async () => {
  for (const code of ['DB_DOWN', 'TELEFONO_AMBIGUO']) {
    const f = fixture({ database: { findClienteByPhone: async () => { throw Object.assign(new Error(), { code }); } } });
    await prepareOptions(f);
    await f.request('step', '1');
    const response = await f.request('step', 'sí');
    assert.equal(response.human, code === 'TELEFONO_AMBIGUO' ? 'si' : 'no');
    assert.equal(f.bookings().length, 0);
    assert.notEqual(f.fields.bitrix_reserva_pendiente, 'si');
  }
});

test('un reintento con respuesta perdida congela el vínculo incluso si no existía', async () => {
  for (const original of [null, '777']) {
    let lookups = 0;
    const f = fixture({ bookingError: 'network-once', database: { findClienteByPhone: async () => {
      lookups++;
      return original ? { id_negociacion: original } : null;
    } } });
    await prepareOptions(f);
    await f.request('step', '1');
    await f.request('step', 'sí');
    await f.request('step', 'sí');
    assert.equal(lookups, 1);
    assert.deepEqual(f.bookings()[0].payload, f.bookings()[1].payload);
    assert.equal(f.fields.bitrix_reserva_pendiente, 'no');
  }
});

test('etapa pendiente conserva cita confirmada y solo reintenta CRM de esa cita', async () => {
  const f = fixture({ stagePending: true, database: { findClienteByPhone: async () => ({ id_negociacion: '777' }) } });
  await prepareOptions(f);
  await f.request('step', '1');
  assert.match((await f.request('step', 'sí')).message, /quedó agendada/);
  assert.equal(f.fields.bitrix_negociacion_sync, 'pendiente');
  assert.equal(f.fields.bitrix_reserva_pendiente, 'no');
  await f.request('step', 'sí');
  assert.equal(f.bookings().length, 1);
  assert.equal(f.fields.bitrix_negociacion_sync, 'completado');
  assert.deepEqual(f.calls.find(call => call.url.endsWith('/retry-crm')).payload, { appointmentId: 'mock-booking' });
});

test('unauthorized and preview requests create no CRM records', async () => {
  const f = fixture();
  const response = await f.handle(new Request('https://connector.mock.invalid/booking', { method: 'POST', body: '{}' }));
  assert.equal(response.status, 401);
  assert.equal((await f.request('start', undefined, { contactId: 'cfPreview:mock' })).status, 200);
  assert.equal((await f.request('start', undefined, { contactId: 'wa_cfPreview:mock' })).status, 200);
  assert.equal(f.calls.length, 0);
});

test('missing name, city or active-credit answer are not asked again once the profile applies', async () => {
  const f = fixture({ initial: { nombre_completo: '', ciudad_municipio: '', obligacion_vivienda_activa: '' } });
  const start = await f.request('start');
  assert.match(start.message, /horarios disponibles/);
  assert.doesNotMatch(start.message, /nombre completo|ciudad|municipio|actualmente/i);
  assert.equal(f.fields.obligacion_vivienda_activa, 'si');
  assert.equal(f.fields.crm_30x_codigo, 'CLI-MOCK-ONLY');
  assert.equal(f.fields.ciudad_municipio, '');
  assert.equal(f.bookings().length, 0);
});

test('el nombre del formulario se toma del CRM en lugar de preguntarlo', async () => {
  const f = fixture({ initial: { nombre_completo: '', ciudad_municipio: '' },
    database: { findClienteByPhone: async () => ({ id_negociacion: '777', nombre_completo: 'Neyda Ayala Africano' }) } });
  const start = await f.request('start');
  assert.match(start.message, /horarios disponibles/);assert.doesNotMatch(start.message, /nombre/);
  assert.equal(f.fields.nombre_completo, 'Neyda Ayala Africano');
  const lead = f.calls.filter(c => c.url.endsWith('/prospecting-bot/lead')).at(-1);
  assert.equal(lead.payload.contactName, 'Neyda Ayala Africano');
  await f.request('step', '1');
  assert.match((await f.request('step', 'sí')).message, /^✅ Vale, Neyda, quedó agendada/);
  assert.equal(f.bookings().length, 1);
});

test('un fallo al consultar el nombre en el CRM no bloquea la agenda', async () => {
  const f = fixture({ initial: { nombre_completo: '' },
    database: { findClienteByPhone: async () => { throw Object.assign(new Error(), { code: 'DB_DOWN' }); } } });
  const start = await f.request('start');
  assert.equal(start.error, undefined);assert.match(start.message, /horarios disponibles/);
  assert.equal(f.bookings().length, 0);
});

test('selection alone never reserves; explicit confirmation does; repeated requests are idempotent', async () => {
  const f = fixture();
  await prepareOptions(f);
  assert.equal(f.bookings().length, 0);
  assert.match((await f.request('step', '1')).message, /Confirmamos tu asesoría/);
  assert.equal(f.bookings().length, 0);
  assert.match((await f.request('step', 'quizás')).message, /Confirmamos tu asesoría/);
  const booked = await f.request('step', 'SÍ');
  assert.equal(booked.done, 'si');
  assert.match(booked.message, /quedó agendada/);
  assert.match(booked.message, /1 hora/);
  assert.equal(f.bookings()[0].payload.durationMinutes, 60);
  assert.equal(f.fields.bitrix_evento_id, '12345');
  assert.equal(f.fields.bitrix_reserva_pendiente, 'no');
  await f.request('step', 'SÍ');
  await f.request('start');
  assert.equal(f.bookings().length, 1);
  assert.equal(f.bookings()[0].headers['Idempotency-Key'], f.bookings()[0].payload.idempotencyKey);
});

test('cancel and negative active-credit answer never book', async () => {
  // Una conversación que quedó en la pregunta de crédito activo (versión anterior).
  const f = fixture({ initial: { obligacion_vivienda_activa: '' } });
  legacyState(f, { step: 'active', clientCode: undefined });
  assert.equal((await f.request('step', 'NO')).done, 'si');
  assert.equal(f.bookings().length, 0);
  assert.equal(f.calls.filter(c => c.url.includes('crm.mock')).length, 0);
  assert.equal(f.fields.obligacion_vivienda_activa, 'no');
});

test('tampered and expired selections cannot book', async () => {
  for (const mode of ['tampered', 'expired']) {
    const f = fixture();
    await prepareOptions(f);
    if (mode === 'tampered') f.fields.bitrix_agenda_estado = `${f.fields.bitrix_agenda_estado}x`;
    else f.advance(31 * 60_000);
    const resumed = await f.request('step','1');
    assert.doesNotMatch(resumed.message,/venció/);
    assert.equal(resumed.error,undefined);
    assert.equal(f.bookings().length, 0);
  }
});

test('una franja respondida después de treinta minutos retoma con disponibilidad nueva',async()=>{
  const f=fixture();
  legacyState(f,{step:'period'});
  f.advance(2*60*60_000);
  const response=await f.request('step','Tarde');
  assert.equal(response.error,undefined);
  assert.match(response.message,/Qué día/);
  assert.doesNotMatch(response.message,/venció|no se ha confirmado/);
  assert.equal(f.bookings().length,0);
});

test('lost booking response retries the same reservation with the same idempotency key', async () => {
  const f = fixture({ bookingError: 'network-once' });
  await prepareOptions(f); await f.request('step', '1');
  assert.equal((await f.request('step', 'SÍ')).error, 'BOOKING_CHECK_REQUIRED');
  assert.equal(f.fields.bitrix_reserva_pendiente, 'si');
  const result = await f.request('start');
  assert.match(result.message, /quedó agendada/);
  assert.equal(f.bookings().length, 2);
  assert.equal(f.bookings()[0].payload.idempotencyKey, f.bookings()[1].payload.idempotencyKey);
});

test('missing actual Bitrix event id never yields a confirmed message', async () => {
  const f = fixture({ invalidBooking: true });
  await prepareOptions(f); await f.request('step', '1');
  const result = await f.request('step', 'SÍ');
  assert.equal(result.error, 'BOOKING_CHECK_REQUIRED');
  assert.doesNotMatch(result.message, /quedó agendada/);
  assert.equal(f.fields.bitrix_reserva_pendiente, 'si');
});

test('conflicting slot refreshes real availability and requires a new selection', async () => {
  const f = fixture({ bookingError: 'conflict' });
  await prepareOptions(f); await f.request('step', '1');
  const result = await f.request('step', 'SÍ');
  assert.equal(result.done, 'no');
  assert.match(result.message, /horarios/);
  assert.equal(f.fields.bitrix_reserva_pendiente, 'no');
  assert.equal(f.bookings().length, 1);
});

test('un asesor retirado actualiza las opciones sin reservar ni dejar una reserva incierta',async()=>{
  const availabilitySlots=SLOTS.map(slot=>({...slot}));
  const f=fixture({availabilitySlots,bookingError:'advisor-removed'});
  await prepareOptions(f);await f.request('step','1');
  for(const slot of availabilitySlots)slot.advisorId='tatiana';
  const response=await f.request('step','sí');
  assert.equal(response.error,undefined);assert.match(response.message,/horarios libres/);
  assert.equal(f.fields.bitrix_reserva_pendiente,'no');
  const state=JSON.parse(Buffer.from(response.state.split('.')[0],'base64url'));
  assert.ok(state.slots.length);assert.ok(state.slots.every(slot=>slot.advisorId==='tatiana'));
  assert.equal(f.bookings().length,1);
  await f.request('step','1');assert.equal(f.bookings().length,1);
  assert.match((await f.request('step','sí')).message,/quedó agendada/);
  assert.equal(f.bookings().at(-1).payload.advisorId,'tatiana');
});

test('human handoff creates a negotiation once and updates the same code when the profile changes', async () => {
  const f = fixture({ human: true, initial: { senal_reducir_plazo: 'sí, quiere terminar antes' } });
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 1);
  assert.equal(f.fields.crm_30x_codigo, 'CLI-MOCK-ONLY');
  assert.equal(f.fields.crm_30x_handoff_estado, 'registrado');
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 0);
  f.fields.banco_entidad = 'Entidad de prueba';
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 1);
  const leads = f.calls.filter(c => c.url.endsWith('/prospecting-bot/lead'));
  assert.equal(leads.length, 2);
  assert.equal(leads[1].payload.externalLeadId, 'CLI-MOCK-ONLY');
  assert.equal(leads[1].payload.status, 'requiere_asesor');
  assert.equal(leads[1].payload.answers.solicitudAsesor, true);
  assert.equal(leads[1].payload.answers.senal_reducir_plazo, 'sí, quiere terminar antes');
  assert.equal(f.bookings().length, 0);
});

test('automated and closed conversations do not create handoff negotiations', async () => {
  for (const options of [{ human: false }, { human: true, live: false }, { human: 'shared', live: false }]) {
    const f = fixture(options);
    assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 0);
    assert.equal(f.calls.filter(c => c.url.includes('crm.mock')).length, 0);
  }
});

test('human handoff accepts an incomplete profile without inventing credit status or a score', async () => {
  const f = fixture({ human: true, initial: { nombre_completo: '', ciudad_municipio: '', obligacion_vivienda_activa: '' } });
  await f.handle.synchronizeHandoffs();
  const lead = f.calls.find(c => c.url.endsWith('/prospecting-bot/lead')).payload;
  assert.equal(lead.answers.nombreConfirmado, false);
  assert.equal(lead.answers.tieneCreditoHipotecario, null);
  assert.equal(lead.score, undefined);
  assert.equal(lead.city, undefined);
  assert.equal(lead.contactName, 'Perfil WhatsApp de prueba');
});

test('new Chatfuel answers produce an advisor comment and reach the existing 30X negotiation', async () => {
  const f = fixture({ human: 'shared', initial: { rch_banco: 'Bancolombia', rch_frech: 'si',
    rch_saldo_millones: '80', rch_saldo_evidencia: 'me faltan 80 millones',
    rch_anos_pagando: '2', rch_cuotas_atrasadas: '0', banco_entidad: 'Dato anterior' } });
  await f.handle.synchronizeHandoffs();
  const lead = f.calls.find(c => c.url.endsWith('/prospecting-bot/lead')).payload;
  assert.match(lead.summary, /Chatfuel conversó con Persona de Prueba, de Bogotá/);
  assert.match(lead.summary, /Entidad del crédito: Bancolombia/);
  assert.match(lead.summary, /tener cobertura de tasa Mi Casa Ya o FRECH/);
  assert.match(lead.summary, /80\.000\.000/);
  assert.match(lead.summary, /Tiempo que lleva pagando, en años: 2/);
  assert.match(lead.summary, /cero cuotas vencidas/);
  assert.match(lead.summary, /transferencia al equipo humano/);
  assert.doesNotMatch(lead.summary, /Datos pendientes:/);
  assert.equal(lead.answers.banco, 'Bancolombia');
  assert.equal(lead.answers.rch_saldo_millones, '80');
  assert.equal(lead.answers.rch_cuotas_atrasadas, '0');
  assert.equal(lead.score, undefined);
  assert.equal(lead.temperature, undefined);
});

test('profile comments distinguish missing facts and display names from confirmed customer data', () => {
  const comment = profileComment({ rch_banco: 'FNA', rch_saldo_millones: 'PENDIENTE',
    rch_saldo_evidencia: 'debo como 50', rch_frech: 'desconocido', rch_anos_pagando: 'no sabe' },
  { handoff: true, displayName: 'Nombre del perfil' });
  assert.match(comment, /contacto de WhatsApp: Nombre del perfil/);
  assert.match(comment, /nombre completo confirmado/);
  assert.match(comment, /«debo como 50»/);
  assert.match(comment, /saldo pendiente en dinero por confirmar/);
  assert.doesNotMatch(comment, /50\.000\.000|clasifica al cliente|no tener cobertura|Chatfuel conversó con Nombre del perfil/);
});

test('feedback organiza hechos, señales y acciones sin inventar objeciones ni resultados', () => {
  const summary = profileComment({nombre_completo:'Persona de prueba', obligacion_vivienda_activa:'sí',
    rch_cuotas_atrasadas:'2', rch_frech:'sí', senal_consulta_honorarios:'sí', senal_reducir_plazo:'sí',
    senal_deuda_aumenta:'no', modalidad_pesos_uvr:'UVR', anos_restantes:'12'}, {handoff:true});
  assert.match(summary,/DATOS RECOPILADOS\n• /);
  assert.match(summary,/\n\nANÁLISIS PARA EL ASESOR\n/);
  assert.match(summary,/Modalidad del crédito: UVR/);
  assert.match(summary,/Hay cuotas vencidas declaradas/);
  assert.match(summary,/Explicar los honorarios/);
  assert.match(summary,/Validar las condiciones y vigencia de la cobertura/);
  assert.match(summary,/sin prometer resultados/);
  assert.match(summary,/No se dispone de un registro específico de objeciones/);
  assert.doesNotMatch(summary,/Preocupación registrada por el aumento|cliente aprobado|cita confirmada/i);
  const missing = profileComment({});
  assert.match(missing,/Confirmar si existe una obligación/);
  assert.doesNotMatch(missing,/Hay cuotas vencidas declaradas|Declara no tener cobertura|Existe una obligación de vivienda activa declarada/);
});

test('zero balance, zero elapsed years and explicit no coverage are preserved without inference', async () => {
  const f = fixture({ human: true, initial: { rch_banco: 'FNA', rch_frech: false,
    rch_saldo_millones: 0, rch_anos_pagando: 0, rch_cuotas_atrasadas: 0 } });
  await f.handle.synchronizeHandoffs();
  const lead = f.calls.find(c => c.url.endsWith('/prospecting-bot/lead')).payload;
  assert.match(lead.summary, /Declara no tener cobertura/);
  assert.match(lead.summary, /Saldo pendiente de dinero declarado:.*0.*COP/);
  assert.match(lead.summary, /Tiempo que lleva pagando, en años: 0/);
  assert.match(lead.summary, /cero cuotas vencidas/);
  assert.equal(lead.answers.rch_saldo_millones, '0');
  assert.equal(lead.answers.rch_frech, 'false');
});

test('a changed new questionnaire answer refreshes the same lead once without duplicate comments', async () => {
  const f = fixture({ human: true, initial: { rch_banco: 'Davivienda', rch_saldo_millones: '80' } });
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 1);
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 0);
  f.fields.rch_saldo_millones = '50,5';
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 1);
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 0);
  const leads = f.calls.filter(c => c.url.endsWith('/prospecting-bot/lead'));
  assert.equal(leads.length, 2);
  assert.equal(leads[1].payload.externalLeadId, leads[0].payload.externalLeadId);
  assert.match(leads[1].payload.summary, /50\.500\.000/);
});

test('stale contact search and legacy deployment fingerprints do not duplicate profile comments', async () => {
  const f = fixture({ human: true, staleHandoffIndex: true,
    initial: { rch_banco: 'Bancolombia', crm_30x_handoff_hash: 'legacy-deployment-hash' } });
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 1);
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 0);
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 0);
  assert.equal(f.calls.filter(c => c.url.endsWith('/prospecting-bot/lead')).length, 1);
  assert.equal(f.fields.crm_30x_handoff_hash, 'legacy-deployment-hash');
  assert.ok(f.fields.crm_30x_profile_comment_hash);
});

test('booking profile uses legacy facts as fallback and keeps reservation unconfirmed', async () => {
  const f = fixture({ initial: { rch_banco:'',banco_entidad: 'Caja Social', anos_pagados: 'entre 2 y 3', estado_pago: 'al día' } });
  await f.request('start');
  const lead = f.calls.find(c => c.url.endsWith('/prospecting-bot/lead')).payload;
  assert.match(lead.summary, /Entidad del crédito: Caja Social/);
  assert.match(lead.summary, /años: entre 2 y 3/);
  assert.match(lead.summary, /no confirma una reserva/);
  assert.doesNotMatch(lead.summary, /Datos pendientes: cobertura de tasa Mi Casa Ya o FRECH; saldo pendiente en dinero/);
  assert.match(lead.summary,/Filtro comercial inicial.*APLICA/);
  assert.doesNotMatch(lead.summary, /número de cuotas vencidas sin pagar/);
  assert.equal(f.bookings().length, 0);
});

test('a rejected CRM write does not mark handoff synchronization as complete', async () => {
  const f = fixture({ human: true, failLead: true });
  await assert.rejects(f.handle.synchronizeHandoffs());
  assert.equal(f.fields.crm_30x_handoff_hash, undefined);
  assert.equal(f.fields.crm_30x_handoff_estado, undefined);
  assert.equal(f.handle.handoffStatus.lastError, 'HANDOFF_SYNC_FAILED');
});

test('un teléfono ambiguo queda pendiente sin abortar el ciclo ni marcarlo sincronizado',async()=>{
  const f=fixture({human:true,resolveErrorCode:'TELEFONO_AMBIGUO'});
  for(let i=0;i<2;i++){
    assert.equal((await f.handle.synchronizeHandoffs()).synchronized,0);
    assert.equal(f.handle.handoffStatus.ambiguousContacts,1);
    assert.equal(f.handle.handoffStatus.lastError,null);
    assert.ok(f.handle.handoffStatus.lastSyncAt);
  }
  assert.equal(f.fields.crm_30x_handoff_estado,undefined);
  assert.equal(f.fields.crm_30x_codigo,undefined);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/prospecting-bot/lead')).length,0);
  assert.equal(f.bookings().length,0);
});

test('un descarte con teléfono ambiguo no pierde la protección de identidad ni bloquea el ciclo',async()=>{
  const f=fixture({human:true,resolveErrorCode:'TELEFONO_AMBIGUO',initial:{rch_banco:'BBVA'}});
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized,0);
  assert.equal(f.handle.handoffStatus.ambiguousContacts,1);
  assert.equal(f.handle.handoffStatus.lastError,null);
  assert.equal(f.fields.crm_30x_codigo,undefined);
  assert.equal(f.bookings().length,0);
});

test('handoff to an unassigned shared inbox creates the negotiation once', async () => {
  const f = fixture({ human: 'shared' });
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 1);
  assert.equal(f.fields.crm_30x_codigo, 'CLI-MOCK-ONLY');
  assert.equal(f.fields.crm_30x_handoff_estado, 'registrado');
  assert.equal((await f.handle.synchronizeHandoffs()).synchronized, 0);
  assert.equal(f.calls.filter(c => c.url.endsWith('/prospecting-bot/lead')).length, 1);
});

test('al aceptar la cita ofrece de una vez hasta ocho horarios reales en 12 horas, por día y franja', async () => {
  const f = fixture();
  const offer = await f.request('start');
  const state = JSON.parse(Buffer.from(offer.state.split('.')[0], 'base64url'));
  assert.equal(state.step, 'choose');
  assert.ok(state.slots.length > 0 && state.slots.length <= 8);
  assert.ok(state.slots.every(s => Date.parse(s.startAt) <= START + 48 * 3_600_000));
  assert.match(offer.message, /^Listo Persona, me gustaría que nos reuniéramos en una videollamada de 1 hora para iniciar con tu proceso de RCH, te voy a compartir mi agenda.\n\n🗓️ Estos son los horarios disponibles \(hora de Colombia\):/);
  assert.match(offer.message, /\nMañana, miércoles 4 de noviembre\nEn la mañana:\n1\. 9:00 a\. m\.\n2\. 10:20 a\. m\.\nEn la tarde:\n3\. 1:00 p\. m\.\n4\. 2:20 p\. m\./);
  assert.match(offer.message, /\nJueves 5 de noviembre\nEn la mañana:\n5\. 10:00 a\. m\.\n6\. 11:20 a\. m\.\nEn la tarde:\n7\. 2:00 p\. m\.\n8\. 3:20 p\. m\./);
  assert.match(offer.message, /Si no puedes ninguno de estos días, puede ser la próxima semana: dime qué día te queda bien y te agendo\./);
  assert.doesNotMatch(offer.message, /\b(?:0\d|1\d|2[0-3]):\d\d\b(?! [ap]\. m\.)/);
  assert.doesNotMatch(offer.message, /mañana o en la tarde|Qué día|nombre completo|ciudad|AGENDAR/);
  assert.equal(f.bookings().length, 0);
});

test('las opciones de una franja quedan separadas al menos cuarenta minutos y nunca pasan de ocho', async () => {
  const availabilitySlots = [];
  for (const day of ['04', '05']) for (let minutes = 8 * 60 + 30; minutes <= 16 * 60 + 30; minutes += 10) {
    const startAt = `2026-11-${day}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00-05:00`;
    availabilitySlots.push({ startAt, endAt: new Date(Date.parse(startAt) + 2_700_000).toISOString(), advisorId: 'advisor-one' });
  }
  const f = fixture({ availabilitySlots });
  const slots = JSON.parse(Buffer.from((await f.request('start')).state.split('.')[0], 'base64url')).slots;
  assert.equal(slots.length, 8);
  const franja = slot => `${slot.startAt.slice(0, 10)}|${Number(new Date(slot.startAt).toLocaleString('en-GB', { timeZone: 'America/Bogota', hour: '2-digit', hourCycle: 'h23' })) < 12}`;
  for (const [index, slot] of slots.entries()) for (const other of slots.slice(index + 1)) {
    if (franja(slot) === franja(other)) assert.ok(Math.abs(Date.parse(other.startAt) - Date.parse(slot.startAt)) >= 40 * 60_000);
  }
  assert.equal(new Set(slots.map(franja)).size, 4);
});

test('sin espacios en 48 horas ofrece los siguientes disponibles y lo dice', async () => {
  const later = [{ startAt: '2026-11-09T14:00:00Z' }, { startAt: '2026-11-09T19:00:00Z' }]
    .map(slot => ({ ...slot, advisorId: 'advisor-one', endAt: new Date(Date.parse(slot.startAt) + 2_700_000).toISOString() }));
  const f = fixture({ availabilitySlots: later });
  const offer = await f.request('start');
  assert.match(offer.message, /No encontré espacios en las próximas 48 horas/);
  assert.match(offer.message, /Lunes 9 de noviembre\nEn la mañana:\n1\. 9:00 a\. m\.\nEn la tarde:\n2\. 2:00 p\. m\./);
  assert.equal(f.bookings().length, 0);
});

test('«otros días» muestra horarios distintos sin reservar', async () => {
  const f = fixture();
  const first = JSON.parse(Buffer.from((await f.request('start')).state.split('.')[0], 'base64url')).slots.map(s => s.startAt);
  const next = await f.request('step', 'otros días');
  assert.match(next.message, /horarios disponibles/);
  const slots = JSON.parse(Buffer.from(next.state.split('.')[0], 'base64url')).slots;
  assert.ok(slots.length && slots.every(s => !first.includes(s.startAt)));
  assert.equal(f.bookings().length, 0);
});

test('booking asks for a period, offers two verified days, then three times in that period', async () => {
  // Estado heredado de la versión anterior: franja → día → hora sigue funcionando.
  const f = fixture();
  legacyState(f, { step: 'period' });
  const period = { message: '' };
  const days = await f.request('step', 'en la tarde');
  assert.match(days.message, /Qué día prefieres/);
  assert.equal(JSON.parse(Buffer.from(days.state.split('.')[0], 'base64url')).days.length, 2);
  const times = await f.request('step', 'mañana');
  const state = JSON.parse(Buffer.from(times.state.split('.')[0], 'base64url'));
  assert.equal(state.date, '2026-11-04');
  assert.equal(state.slots.length, 3);
  assert.equal(state.fromTime, '12:00');
  assert.ok(state.slots.every(s => Date.parse(s.startAt) >= Date.parse('2026-11-04T17:00:00Z')));
  assert.doesNotMatch(period.message + days.message + times.message, /AGENDAR/);
  assert.equal(f.bookings().length, 0);
});

test('weekday, ordinal selection and natural confirmation reserve only the selected time', async () => {
  const f = fixture();
  await f.request('start');
  const thursday = await f.request('step', 'jueves por la tarde');
  assert.match(thursday.message, /jueves 5 de noviembre en la tarde/);
  assert.match((await f.request('step', 'la primera')).message, /Confirmamos tu asesoría/);
  assert.equal(f.bookings().length, 0);
  assert.match((await f.request('step', 'dale')).message, /quedó agendada/);
  assert.equal(f.bookings()[0].payload.startAt, '2026-11-05T19:00:00Z');
});

test('un día escrito a mano en la lista filtra ese día y la fecha con hora elige el horario', async () => {
  for (const answer of ['Jueves 5', '5 de noviembre jueves', '5 jueves', 'el jueves']) {
    const f = fixture();await f.request('start');
    const response = await f.request('step', answer);
    assert.match(response.message, /horarios del jueves 5 de noviembre/, answer);
    assert.ok(stateOf(f).slots.every(s => s.startAt.startsWith('2026-11-05')), answer);
    assert.equal(stateOf(f).misses, 0);assert.equal(f.bookings().length, 0);
  }
  for (const answer of ['jueves 5 a las 2 pm', 'el jueves a las 2:00 p. m.']) {
    const f = fixture();await f.request('start');
    const response = await f.request('step', answer);
    assert.match(response.message, /^Elegiste el jueves 5 de noviembre a las 2:00 p\. m\./, answer);
    assert.equal(f.bookings().length, 0);
  }
});

test('the user can ask for another day or period without restarting the profile', async () => {
  const f = fixture();
  await prepareOptions(f);
  assert.match((await f.request('step', 'otra franja')).message, /mañana o en la tarde/);
  assert.match((await f.request('step', 'en la tarde')).message, /Qué día prefieres/);
  const times = await f.request('step', 'mañana');
  assert.match(times.message, /horarios libres/);assert.match(times.message, /1:00 p\. m\./);
  const state = JSON.parse(Buffer.from(times.state.split('.')[0], 'base64url'));
  assert.equal(state.date, '2026-11-04');
  assert.equal(state.fromTime, '12:00');
  assert.match((await f.request('step', 'otro día')).message, /Qué día prefieres/);
  assert.equal(f.calls.filter(c => c.url.endsWith('/prospecting-bot/lead')).length, 1);
});

test('questions and negated mentions of a time do not select or book it', async () => {
  for (const answer of ['no quiero la primera', '¿la primera?', 'si puedo, la primera']) {
    const f = fixture();
    await prepareOptions(f);
    const response = await f.request('step', answer);
    assert.match(response.message, /No logré identificar el horario/, answer);
    assert.equal(f.bookings().length, 0);
    assert.match((await f.request('step', '9 am')).message, /Confirmamos tu asesoría/);
    assert.equal(f.bookings().length, 0);
  }
});

test('no repite la misma pregunta: al segundo horario no reconocido pasa a un asesor sin reservar', async () => {
  const f = fixture();
  await prepareOptions(f);
  const first = await f.request('step', 'el de siempre');
  assert.match(first.message, /No logré identificar el horario/);assert.equal(first.human, 'no');
  const second = await f.request('step', 'el de siempre');
  assert.equal(second.human, 'si');assert.equal(second.done, 'si');
  assert.match(second.message, /asesor de Avanzar/);
  assert.notEqual(first.message, second.message);
  assert.equal(f.bookings().length, 0);
});

test('la confirmación ambigua tampoco se repite: al segundo intento pasa a un asesor', async () => {
  const f = fixture();
  await prepareOptions(f);await f.request('step', '1');
  const first = await f.request('step', 'Si5');
  assert.match(first.message, /¿Confirmamos tu asesoría del miércoles 4 de noviembre a las 9:00 a\. m\./);
  const second = await f.request('step', 'mmm');
  assert.equal(second.human, 'si');assert.equal(f.bookings().length, 0);
});

test('asking for a person during booking exits toward human attention without reserving', async () => {
  const f = fixture();
  await prepareOptions(f);
  const response = await f.request('step', 'quiero hablar con un asesor');
  assert.equal(response.done, 'si');
  assert.equal(response.human, 'si');
  assert.equal(f.bookings().length, 0);
});

test('new CRM negotiations resolve through the enabled advisor rotation before profile upsert', async () => {
  const f = fixture({ human: 'shared' });
  await f.handle.synchronizeHandoffs();
  const crmCalls = f.calls.filter(c => c.url.startsWith('local:'));
  assert.ok(crmCalls[0].url.endsWith('/leads/resolve'));
  assert.equal(crmCalls[1].payload.externalLeadId, 'CLI-MOCK-ONLY');
});

test('accepting the offered call opens the booking flow once without a keyword', async () => {
  const f = fixture({ initial: { solicitud_agendamiento: 'si', texto_solicitud_agendamiento: 'Sí, quiero agendar una llamada' } });
  await f.handle.synchronizeHandoffs();
  const routes = () => f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow'));
  assert.equal(routes().length, 1);
  assert.equal(f.handle.handoffStatus.bookingFlowsStarted, 1);
  assert.ok(f.fields.crm_30x_booking_intent_hash);
  await f.handle.synchronizeHandoffs();
  assert.equal(routes().length, 1);
  assert.equal(f.bookings().length, 0);
});

test('stale or declined booking intent never routes an unrelated reply', async () => {
  for (const latestText of ['¿Cuánto cuesta el servicio?', 'no']) {
    const f = fixture({ initial: { solicitud_agendamiento: 'si', texto_solicitud_agendamiento: 'sí' }, latestText });
    await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow')).length, 0);
  }
});

test('la búsqueda atrasada no reinicia la agenda para el mismo mensaje', async () => {
  const f = fixture({ staleHandoffIndex: true, initial: {
    solicitud_agendamiento: 'si', texto_solicitud_agendamiento: 'Sí, quiero agendar una llamada',
  } });
  await f.handle.synchronizeHandoffs();
  await f.handle.synchronizeHandoffs();
  const routes = f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow'));
  assert.equal(routes.length, 1);
  assert.equal(f.bookings().length, 0);
});

test('the observer leaves an active booking conversation in its current step', async () => {
  const f = fixture({ initial: { solicitud_agendamiento: 'si', texto_solicitud_agendamiento: 'Sí, quiero agendar una llamada' } });
  await prepareOptions(f);
  await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow')).length, 0);
});

test('deferring the call stops the dialogue without reserving or demanding a keyword', async () => {
  const f = fixture();
  await prepareOptions(f);
  const result = await f.request('step', 'por ahora no');
  assert.equal(result.done, 'si');
  assert.doesNotMatch(result.message, /AGENDAR/);
  assert.equal(f.bookings().length, 0);
});

test('a direct natural request works without depending on a captured keyword', async () => {
  const text = 'Quisiera agendar una llamada para revisar mi crédito';
  const f = fixture({ initial: { 'last user freeform input': text }, latestText: text });
  await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow')).length, 1);
  assert.equal(f.bookings().length, 0);
});

test('solicitudes coloquiales y preguntas de capacidad abren la agenda aunque la captura esté pendiente',async()=>{
  for(const latestText of ['Pero agendame no?','Bueno tengo tiempo en la mañana, tienes la capacidad de agendarme?',
    '¿Tienes la posibilidad de agendarme?','Hoy no tengo tiempo, pero quiero agendar mañana']){
    const f=fixture({latestText,initial:{'last user freeform input':latestText,solicitud_agendamiento:'PENDIENTE'}});
    await f.handle.synchronizeHandoffs();await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1,latestText);
    assert.equal(f.bookings().length,0);
  }
});

test('una jornada tras la oferta abre opciones; una negativa, dato financiero o mensaje antiguo no las abre',async()=>{
  const offer='¿Te gustaría agendar una asesoría virtual de 30 minutos con un asesor?';
  const latestText='Ehhhh pero hoy no tengo tiempo, bueno si tengo tiempo pero en la noche';
  const f=fixture({latestText,previousReply:offer,initial:{'last user freeform input':latestText}});
  await f.handle.synchronizeHandoffs();assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
  for(const [text,previousReply,incomingSentTime]of [['No quiero agendar',offer],['No me agendes',offer],['No puedo en la mañana',offer],
    ['en la noche','¿Puedes aumentar tu cuota?'],['Pero agendame no?',offer,new Date(START-31*60_000).toISOString()]]){
    const blocked=fixture({latestText:text,previousReply,...(incomingSentTime?{incomingSentTime}:{}),initial:{'last user freeform input':text}});
    await blocked.handle.synchronizeHandoffs();assert.equal(blocked.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,0,text);
  }
});

test('pedir noche en la lista explica el horario y deja las mismas opciones sin reservar',async()=>{
  const f=fixture();await f.request('start');
  const response=await f.request('step','en la noche');
  assert.match(response.message,/No tenemos horarios nocturnos/);assert.match(response.message,/8:30/);assert.match(response.message,/5:00/);
  assert.match(response.message,/1\. 9:00 a\. m\./);
  assert.equal(stateOf(f).step,'choose');assert.equal(f.bookings().length,0);
  assert.match((await f.request('step','1')).message,/Confirmamos tu asesoría/);assert.equal(f.bookings().length,0);
});

test('pedir noche explica el horario y permite continuar en la mañana sin reservar',async()=>{
  const f=fixture();legacyState(f,{step:'period'});
  const response=await f.request('step','en la noche');
  assert.match(response.message,/8:30/);assert.match(response.message,/5:00/);assert.match(response.message,/No tenemos horarios nocturnos/);
  assert.doesNotMatch(response.message,/no est[aá] disponible|Booking through/);
  assert.equal(f.bookings().length,0);assert.equal(JSON.parse(Buffer.from(response.state.split('.')[0],'base64url')).step,'period');
  assert.match((await f.request('step','en la mañana')).message,/Qué día/);
});

test('elegir jornada tras invitación sin interrogación activa la agenda aunque la captura esté pendiente',async()=>{
  const previousReply='Sí, podemos coordinar tu asesoría desde este chat 😊 Las asesorías se coordinan de lunes a viernes entre 8:30 a. m. y 5:00 p. m., hora de Colombia. No hay citas nocturnas ni de fin de semana. Si quieres, dime si prefieres mañana o tarde.';
  for(const latestText of ['en la mañana','en la tarde','prefiero en la mañana']){
    const f=fixture({latestText,previousReply,initial:{'last user freeform input':latestText,solicitud_agendamiento:'PENDIENTE'}});
    await f.handle.synchronizeHandoffs();await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
    assert.equal(f.bookings().length,0);
  }
});

test('una jornada fuera de contexto de cita, rechazo o atención humana no inicia agenda',async()=>{
  const prompts=['El banco atiende mañana o tarde. ¿Cuál prefieres?',
    'Las asesorías se coordinan en la mañana o tarde.',
    'Por este chat no puedo consultar agendas. Si prefieres mañana o tarde, llama al equipo.'];
  for(const previousReply of prompts){
    const f=fixture({latestText:'en la mañana',previousReply,initial:{'last user freeform input':'en la mañana'}});
    await f.handle.synchronizeHandoffs();assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,0);
  }
  const f=fixture({latestText:'en la mañana',previousReply:'Coordinemos tu llamada. Si prefieres mañana o tarde, dime.',naturalStatus:'open',initial:{'last user freeform input':'en la mañana'}});
  await f.handle.synchronizeHandoffs();assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,0);
});

test('aceptar una asesoría virtual activa el flujo una vez sin reservar',async()=>{
  const f=fixture({latestText:'sí',initial:{'last user freeform input':'sí'},previousReply:'¿Te gustaría agendar tu asesoría virtual de 30 minutos con Tatiana Chilito?'});
  await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
  assert.equal(f.bookings().length,0);
});

test('un caso excluido no consulta horarios ni crea citas',async()=>{
  for(const initial of [{rch_banco:'BBVA'},{rch_reportes_negativos:'si'},{rch_puede_aumentar_cuota:'no'},
    {rch_tiempo_pagando:'15 años'}]){
    const f=fixture({initial});const response=await f.request('start');
    assert.equal(response.done,'si');assert.equal(f.bookings().length,0);
    assert.equal(f.calls.filter(c=>c.url.endsWith('/availability')).length,0);
    assert.ok(['PENDIENTE','NO_APLICA'].includes(f.fields.rch_estado_elegibilidad));
  }
});

test('el observador sincroniza el descarte aunque el cliente no solicite agendamiento',async()=>{
  for(const initial of [{rch_banco:'BBVA'},{obligacion_vivienda_activa:'no'},
    {rch_reportes_negativos:'si'},{rch_puede_aumentar_cuota:'no'}]){
    const f=fixture({initial,latestText:'gracias'});await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c=>c.url.endsWith('/prospecting-bot/lead')).length,1);
    assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,0);
    assert.equal(f.bookings().length,0);
  }
});

test('el observador recupera los cuatro tipos de descarte del informe y no repite la sincronización por cortesías',async()=>{
  for(const [text,reason] of [['BBVA','BANK_EXCLUDED'],['No disculpa no es hipotecario','PRODUCT_NOT_ELIGIBLE'],
    ['Es de libranza','PRODUCT_NOT_ELIGIBLE'],['No señorita. Mi caso es que tengo una libranza con SUDAMERIS y pago mensualmente 1.250.000.','PRODUCT_NOT_ELIGIBLE']]){
    const f=fixture({initial:{rch_banco:'',obligacion_vivienda_activa:''},bookingMessages:[
      {__typename:'WhatsAppOutTextMessage',text:'Con gusto'},
      {__typename:'WhatsAppInTextMessage',text:'Gracias'},
      {__typename:'WhatsAppInTextMessage',text}]});
    await f.handle.synchronizeHandoffs();
    f.fields['last user freeform input']='Ok gracias';
    await f.handle.synchronizeHandoffs();
    assert.equal(f.fields.rch_motivo_elegibilidad,reason);
    const writes=f.calls.filter(c=>c.url.endsWith('/prospecting-bot/lead'));
    assert.equal(writes.length,1);assert.match(writes[0].payload.summary,/descarte del perfilamiento/);
    assert.doesNotMatch(writes[0].payload.summary,/cita está pendiente|solicitud de agendamiento/);
    assert.equal(f.calls.filter(c=>c.url.endsWith('/availability')||c.url.endsWith('/appointments')||c.payload.query?.includes('mutation NaturalBookingFlow')).length,0);
  }
});

test('los resúmenes identifican Chatfuel y distinguen descarte, perfilamiento, agenda y atención humana',()=>{
  const fields={rch_banco:'BBVA'};
  for(const options of [{},{booking:true},{handoff:true}]){
    const summary=profileComment(fields,options);
    assert.match(summary,/RESUMEN Y FEEDBACK DE CHATFUEL/);
    assert.match(summary,/BANK_EXCLUDED/);assert.match(summary,/No continuar el cuestionario/);
    assert.doesNotMatch(summary,/DALIA|cita está pendiente|solicitud de agendamiento|Completar los datos pendientes/);
  }
  assert.match(profileComment({}),/Motivo de atención: perfilamiento por WhatsApp/);
  assert.match(profileComment({},{booking:true}),/Motivo de atención: solicitud de agendamiento/);
  assert.match(profileComment({},{handoff:true}),/Motivo de atención: transferencia al equipo humano/);
});

test('natural routing waits for the assistant reply before starting the calendar dialogue', async () => {
  const text = 'Quiero agendar una llamada';
  const f = fixture({ initial: { 'last user freeform input': text }, latestText: text, botReplied: false });
  await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow')).length, 0);
});

test('las preguntas reales por disponibilidad abren opciones sin reservar',async()=>{
  for(const latestText of ['Que agenda tienen disponible','¿Qué horarios tienen disponibles?',
    '¿Cuál es la disponibilidad para una cita?','Que horarios hay disponibles por favor']){
    const f=fixture({latestText,initial:{'last user freeform input':latestText,solicitud_agendamiento:'PENDIENTE'}});
    await f.handle.synchronizeHandoffs();await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1,latestText);
    assert.equal(f.bookings().length,0);
  }
  for(const latestText of ['¿Qué tasa tienen disponible?','No quiero consultar la agenda',
    'Si tuviera tiempo, ¿qué horarios tienen disponibles?','¿Tienen agenda disponible solo si es gratis?']){
    const f=fixture({latestText,initial:{'last user freeform input':latestText}});
    await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,0,latestText);
  }
});

test('un sí a la invitación retoma la agenda si el bot no responde tras la espera',async()=>{
  const f=fixture({botReplied:false,latestText:'Si',previousReply:'¡Felicitaciones! Aplicas según nuestros filtros iniciales. ¿Te gustaría agendar una cita de asesoría virtual de 30 minutos por Zoom con un asesor?',
    initial:{'last user freeform input':'Si',solicitud_agendamiento:'PENDIENTE',texto_solicitud_agendamiento:'PENDIENTE'}});
  await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,0);
  assert.equal(f.handle.handoffStatus.bookingRetryAfterMs,10_000);
  f.advance(10_000);await f.handle.synchronizeHandoffs();await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
  assert.equal(f.bookings().length,0);
});

test('la recuperación de agenda respeta rechazos, preguntas financieras, mensajes antiguos y atención humana',async()=>{
  const offer='¿Te gustaría agendar una cita de asesoría virtual con un asesor?';
  for(const options of [
    {latestText:'no gracias',previousReply:offer},
    {latestText:'si',previousReply:'¿Puedes aumentar un poco tu cuota mensual?'},
    {latestText:'si',previousReply:offer,naturalStatus:'open'},
    {latestText:'si',previousReply:offer,naturalAssignee:'PublicUserAccount'},
    {latestText:'si',previousReply:offer,naturalAssignee:null},
    {latestText:'si',previousReply:offer,incomingSentTime:new Date(START-31*60_000).toISOString()},
    {latestText:'si',previousReply:offer,incomingSentTime:new Date(START+60_000).toISOString()},
  ]){
    const f=fixture({botReplied:false,initial:{'last user freeform input':options.latestText},...options});
    f.advance(10_000);await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,0,JSON.stringify(options));
    assert.equal(f.bookings().length,0);
  }
});


test('a yes to the actual call offer routes once when AI intent extraction stays pending', async () => {
  const f = fixture({ initial: { 'last user freeform input': 'si', solicitud_agendamiento: 'PENDIENTE', texto_solicitud_agendamiento: 'PENDIENTE' }, latestText: 'si',
    previousReply: 'Gracias. Resumen del caso. ¿Está correcto y quiere que organicemos una llamada con un asesor?' });
  await f.handle.synchronizeHandoffs();
  await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow')).length, 1);
  assert.equal(f.bookings().length, 0);
});

test('a yes to profile data never starts booking even if AI attributes incorrectly say yes', async () => {
  for (const previousReply of ['¿Tiene un crédito activo?', '¿Su nombre está correcto?', '¿Estos datos están correctos?', '¿Tiene cobertura Mi Casa Ya?']) {
    const f = fixture({ initial: { 'last user freeform input': 'si', solicitud_agendamiento: 'SI', texto_solicitud_agendamiento: 'si' }, latestText: 'si', previousReply });
    await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow')).length, 0);
    assert.equal(f.bookings().length, 0);
  }
});

test('an older call offer cannot authorize a yes to a newer unrelated question', async () => {
  const f = fixture({ initial: { 'last user freeform input': 'si' }, latestText: 'si', previousReply: '¿Su banco es BBVA?',
    olderMessages: [{ __typename: 'WhatsAppOutTextMessage', id: 'older-offer', text: '¿Quiere que organicemos una llamada con un asesor?' }] });
  await f.handle.synchronizeHandoffs();
  assert.equal(f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow')).length, 0);
});

test('declined or conditional answers to a call offer cannot start the booking flow', async () => {
  for (const latestText of ['no', 'por ahora no', 'si puedo', 'tal vez']) {
    const f = fixture({ initial: { 'last user freeform input': latestText }, latestText, previousReply: '¿Quiere que organicemos una llamada con un asesor?' });
    await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow')).length, 0);
    assert.equal(f.bookings().length, 0);
  }
});

test('contextual consent still waits for the current assistant reply and leaves live chats alone', async () => {
  for (const config of [{ botReplied: false }, { naturalStatus: 'open' }]) {
    const f = fixture({ initial: { 'last user freeform input': 'si' }, latestText: 'si', previousReply: '¿Quiere que organicemos una llamada con un asesor?', ...config });
    await f.handle.synchronizeHandoffs();
    assert.equal(f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow')).length, 0);
  }
});


function localFreeSlot(time, advisorId = 'advisor-one') {
  const startAt = `2026-11-04T${time}:00-05:00`;
  return { startAt, endAt: new Date(Date.parse(startAt) + 2_700_000).toISOString(), advisorId };
}

test('la agenda reparte las opciones entre el inicio, la mitad y el final de la franja libre', async () => {
  const availabilitySlots = Array.from({ length: 21 }, (_, index) => {
    const minutes = 8 * 60 + 30 + index * 10;
    return localFreeSlot(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
  });
  const f = fixture({ availabilitySlots });
  const response = await prepareOptions(f);
  const slots = JSON.parse(Buffer.from(response.state.split('.')[0], 'base64url')).slots;
  // Huecos cada 10 minutos: se ofrecen inicios separados 40 minutos, de 8:30 a 11:50.
  assert.deepEqual(slots.map(slot => slot.startAt), ['08:30', '09:10', '09:50', '10:30', '11:10', '11:50'].map(time => localFreeSlot(time).startAt));
  assert.equal(f.bookings().length, 0);
});

test('legacy: la franja elegida reparte las horas entre el inicio, la mitad y el final', async () => {
  const availabilitySlots = Array.from({ length: 21 }, (_, index) => {
    const minutes = 8 * 60 + 30 + index * 10;
    return localFreeSlot(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
  });
  const f = fixture({ availabilitySlots });
  legacyState(f, { step: 'period' });
  await f.request('step', 'en la mañana');
  const response = await f.request('step', '1');
  const slots = JSON.parse(Buffer.from(response.state.split('.')[0], 'base64url')).slots;
  // V1.3.1: con citas de 1 hora la última hora de la mañana es 11:00.
  assert.deepEqual(slots.map(slot => slot.startAt), ['08:30', '09:40', '11:00'].map(time => localFreeSlot(time).startAt));
  assert.match(response.message, /1\. 8:30 a\. m\.\n2\. 9:40 a\. m\.\n3\. 11:00 a\. m\./);
  assert.equal(f.bookings().length, 0);
});

test('solo ofrece huecos realmente libres y no duplica horas de distintos asesores', async () => {
  const availabilitySlots = ['08:30', '08:40', '10:40', '11:20'].map(time => localFreeSlot(time));
  availabilitySlots.push(localFreeSlot('10:40', 'advisor-two'));
  const f = fixture({ availabilitySlots });
  const response = await prepareOptions(f);
  const slots = JSON.parse(Buffer.from(response.state.split('.')[0], 'base64url')).slots;
  assert.deepEqual(slots.map(slot => slot.startAt), ['08:30', '10:40', '11:20'].map(time => localFreeSlot(time).startAt));
  assert.ok(slots.every(slot => availabilitySlots.some(free => free.startAt === slot.startAt && free.advisorId === slot.advisorId)));
  assert.equal(new Set(slots.map(slot => Date.parse(slot.startAt))).size, slots.length);
  assert.equal(f.bookings().length, 0);
});

test('con pocos huecos devuelve menos opciones antes que horas consecutivas', async () => {
  for (const [times, expected] of [[['08:30', '09:00', '09:30'], ['08:30', '09:30']], [['08:30', '09:00'], ['08:30']]]) {
    const f = fixture({ availabilitySlots: times.map(time => localFreeSlot(time)) });
    const response = await prepareOptions(f);
    const slots = JSON.parse(Buffer.from(response.state.split('.')[0], 'base64url')).slots;
    assert.deepEqual(slots.map(slot => slot.startAt), expected.map(time => localFreeSlot(time).startAt));
    assert.equal(f.bookings().length, 0);
  }
});

test('una opción antigua de diez minutos exige horarios y confirmación nuevos', async()=>{
  for(const step of ['choose','confirm']){
    const f=fixture();await prepareOptions(f);
    if(step==='confirm')await f.request('step','1');
    const state=JSON.parse(Buffer.from(f.fields.bitrix_agenda_estado.split('.')[0],'base64url'));
    for(const slot of [...state.slots,...(state.slot?[state.slot]:[])])slot.endAt=new Date(Date.parse(slot.startAt)+600_000).toISOString();
    const payload=Buffer.from(JSON.stringify(state)).toString('base64url');
    f.fields.bitrix_agenda_estado=payload+'.'+createHmac('sha256',SECRET).update(payload).digest('base64url');
    const refreshed=await f.request('step',step==='confirm'?'sí':'1');
    assert.match(refreshed.message,/1 hora/);assert.equal(f.bookings().length,0);
    const current=JSON.parse(Buffer.from(refreshed.state.split('.')[0],'base64url'));
    assert.ok(current.slots.every(s=>Date.parse(s.endAt)-Date.parse(s.startAt)===3_600_000));
    await f.request('step','1');assert.equal(f.bookings().length,0);
    assert.match((await f.request('step','sí')).message,/virtual por Zoom de 1 hora/);
  }
});

for(const latestText of ['25 nov 9am','viernes a las 12:30 pm','Dime horario'])
test('abre agenda ante la preferencia del cliente: '+latestText,async()=>{
 const f=fixture({latestText,previousReply:'Con gusto. Revisemos los horarios para tu cita',initial:{'last user freeform input':latestText}});
 await f.handle.synchronizeHandoffs();
 assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
 assert.equal(f.bookings().length,0);
});
test('un contacto inaccesible no impide abrir la agenda del siguiente cliente',async()=>{
 const f=fixture({inaccessibleEarlierContact:true,initial:{'last user freeform input':'Quiero agendar'}});
 await assert.rejects(f.handle.synchronizeHandoffs(),/HANDOFF_CONTACTS_PENDING/);
 assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
 assert.equal(f.handle.handoffStatus.contactErrors,1);
 assert.equal(f.handle.handoffStatus.lastError,'HANDOFF_SYNC_FAILED');
});

test('un traslado comercial verificado se omite sin detener la sincronización',async()=>{
 const f=fixture({inaccessibleEarlierContact:true,transferredEarlierContact:true,initial:{'last user freeform input':'Quiero agendar'}});
 await f.handle.synchronizeHandoffs();
 assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
 assert.equal(f.handle.handoffStatus.transferredContacts,1);
 assert.equal(f.handle.handoffStatus.contactErrors,0);
 assert.equal(f.handle.handoffStatus.lastError,null);
 assert.ok(f.handle.handoffStatus.lastSyncAt);
});

test('el observador respeta conversaciones controladas por otra aplicación',async()=>{
 const f=fixture({externalEarlierContact:true,initial:{'last user freeform input':'Quiero agendar'}});
 await f.handle.synchronizeHandoffs();
 assert.equal(f.handle.handoffStatus.externalContacts,1);
 assert.equal(f.handle.handoffStatus.contactErrors,0);
 assert.equal(f.calls.filter(c=>c.payload.query?.includes('query BookingContact')&&c.payload.variables.id.endsWith('000002')).length,0);
 assert.equal(f.calls.filter(c=>c.payload.query?.includes('mutation NaturalBookingFlow')).length,1);
});


// V1.0.53: casos reales del 28 y 29 de noviembre de 2026.
const routesOf = f => f.calls.filter(c => c.payload.query?.includes('mutation NaturalBookingFlow')).length;
const OFFER_V1053 = '¡Felicitaciones! Aplicas para la reducción de crédito hipotecario según nuestros filtros iniciales. ¿Te gustaría agendar una cita de asesoría virtual de 30 minutos por Zoom con un asesor? Es una reunión a la que debes conectarte en el horario elegido.';
const HANDOFF_V1053 = '¡Con gusto! 😊 Revisemos los horarios para tu cita';

test('un sí con día o condición abre la agenda cuando la IA anuncia «Revisemos los horarios»', async () => {
  for (const latestText of ['Si para el miércoles', 'Hola si dale pero me toca hasta el lunes', 'En este momento tengo tiempo']) {
    const f = fixture({ latestText, previousReply: OFFER_V1053, botReplyText: HANDOFF_V1053,
      initial: { solicitud_agendamiento: 'PENDIENTE', 'last user freeform input': latestText } });
    await f.handle.synchronizeHandoffs();
    assert.equal(routesOf(f), 1, latestText);
    assert.equal(f.bookings().length, 0);
  }
});

test('sin el anuncio de agenda de la IA, un sí condicionado sigue sin abrir la agenda', async () => {
  const f = fixture({ latestText: 'Hola si dale pero me toca hasta el lunes', previousReply: OFFER_V1053,
    botReplyText: 'Entiendo 😊 ¿Prefieres que te escribamos el lunes?',
    initial: { solicitud_agendamiento: 'PENDIENTE', 'last user freeform input': 'Hola si dale pero me toca hasta el lunes' } });
  await f.handle.synchronizeHandoffs();
  assert.equal(routesOf(f), 0);
});

test('una plantilla de recordatorio entre la invitación y el sí no impide abrir la agenda', async () => {
  const f = fixture({ latestText: 'si', previousReply: '', initial: { 'last user freeform input': 'si', solicitud_agendamiento: 'PENDIENTE' },
    olderMessages: [{ __typename: 'WhatsAppOutTemplateMessage', id: 'reminder-1' },
      { __typename: 'WhatsAppOutTextMessage', id: 'offer-1', text: OFFER_V1053 }] });
  await f.handle.synchronizeHandoffs();
  assert.equal(routesOf(f), 1);
});

test('«muy bien» acepta la invitación a la cita', async () => {
  const f = fixture({ latestText: 'Muy bien', previousReply: OFFER_V1053, initial: { 'last user freeform input': 'Muy bien', solicitud_agendamiento: 'no' } });
  await f.handle.synchronizeHandoffs();
  assert.equal(routesOf(f), 1);
});

test('una aceptación vista tarde por un recorrido lento todavía abre la agenda', async () => {
  const f = fixture({ latestText: 'si', previousReply: OFFER_V1053, incomingSentTime: new Date(START - 20 * 60_000).toISOString(),
    initial: { 'last user freeform input': 'si' } });
  await f.handle.synchronizeHandoffs();
  assert.equal(routesOf(f), 1);
});

test('un contacto sin cambios no se vuelve a leer en cada recorrido', async () => {
  const f = fixture({ latestText: 'gracias', previousReply: 'Con gusto 😊', botReplyText: 'Con gusto 😊', initial: { 'last user freeform input': 'si' } });
  await f.handle.synchronizeHandoffs();
  const reads = () => f.calls.filter(c => c.payload.query?.includes('query BookingContact') || c.payload.query?.includes('query NaturalBookingContext')).length;
  const first = reads();
  await f.handle.synchronizeHandoffs();
  assert.equal(reads(), first);
  assert.equal(routesOf(f), 0);
});

test('«Lunes 9 9.0am» con un cero de minutos elige la hora en punto ofrecida', async () => {
  for (const answer of ['Lunes 9 9.0am', 'lunes 9 a las 9.0 am', '9.0am']) {
    const slots = [{ startAt: '2026-11-09T14:00:00Z', endAt: '2026-11-09T14:30:00Z', advisorId: 'advisor-one' },
      { startAt: '2026-11-09T17:00:00Z', endAt: '2026-11-09T17:30:00Z', advisorId: 'advisor-one' }];
    const f = fixture({ availabilitySlots: slots });
    await f.request('start');
    const result = await f.request('step', answer);
    assert.match(result.message, /Elegiste/, answer);
    assert.match(result.message, /9:00 a/, answer);
    assert.equal(f.bookings().length, 0);
  }
});

// V1.1.0: flujo del 30/11/2026.
const INVITE_V110 = 'Listo, Persona, me gustaría que nos reunamos en una videollamada por Zoom de 30 minutos con un asesor para iniciar tu proceso. Te comparto la agenda.';
const CAPACITY_V110 = 'Te cuento, Persona: con estos datos tu caso cumple nuestros filtros iniciales para la reducción de crédito hipotecario 🥳\n\nEl paso a seguir es validar si puedes aumentar mínimamente tu cuota mensual. ¿Te es posible? 🤝';

test('V1.1.0: el sí a la cuota abre la agenda cuando la IA responde «Te comparto la agenda»', async () => {
  const f = fixture({ latestText: 'Sí', previousReply: CAPACITY_V110, botReplyText: INVITE_V110,
    initial: { solicitud_agendamiento: 'PENDIENTE', 'last user freeform input': 'Sí' } });
  await f.handle.synchronizeHandoffs();
  assert.equal(routesOf(f), 1);
  assert.equal(f.bookings().length, 0);
});

test('V1.1.0: sin el anuncio de agenda, el sí a la cuota no abre la agenda por sí solo', async () => {
  const f = fixture({ latestText: 'Sí', previousReply: CAPACITY_V110, botReplyText: 'Perfecto 😊',
    initial: { solicitud_agendamiento: 'PENDIENTE', 'last user freeform input': 'Sí' } });
  await f.handle.synchronizeHandoffs();
  assert.equal(routesOf(f), 0);
});

const NEXT_WEEK_SLOTS = [...SLOTS, ...[
  { startAt: '2026-11-10T14:00:00Z', advisorId: 'advisor-one' },
  { startAt: '2026-11-10T19:00:00Z', advisorId: 'advisor-two' },
].map(slot => ({ ...slot, endAt: new Date(Date.parse(slot.startAt) + 2_700_000).toISOString() }))];

test('V1.1.0: la oferta invita a pedir un día de la próxima semana y consulta sus horarios reales', async () => {
  const f = fixture({ availabilitySlots: NEXT_WEEK_SLOTS });
  const offer = await prepareOptions(f);
  assert.match(offer.message, /Si no puedes ninguno de estos días, puede ser la próxima semana: dime qué día te queda bien y te agendo\.$/);
  assert.doesNotMatch(offer.message, /10 de noviembre/);
  const week = await f.request('step', 'Mejor la próxima semana');
  assert.match(week.message, /¿Qué día de la próxima semana te queda bien\?/);
  const times = await f.request('step', 'el martes de la próxima semana');
  assert.match(times.message, /martes, 10 de noviembre/);
  assert.match(times.message, /9:00 a\. m\./);
  assert.match(times.message, /2:00 p\. m\./);
  assert.equal(f.bookings().length, 0);
  const picked = await f.request('step', '2');
  assert.match(picked.message, /^Elegiste el martes 10 de noviembre a las 2:00 p\. m\./);
  const done = await f.request('step', 'sí');
  assert.match(done.message, /^✅ Vale, Persona, quedó agendada tu cita el martes 10 de noviembre a las 2:00 p\. m\./);
  assert.equal(f.bookings().length, 1);
});

test('V1.1.0: un día pedido sin horarios libres no inventa opciones ni reserva', async () => {
  const f = fixture({ availabilitySlots: NEXT_WEEK_SLOTS });
  await prepareOptions(f);
  const reply = await f.request('step', 'el jueves 12 de noviembre');
  assert.match(reply.message, /No encontré otros horarios libres en ese día/);
  assert.equal(f.bookings().length, 0);
});

test('V1.1.2: un horario escrito con coma y palabras de más elige la opción sin reservar', async () => {
  const f = fixture();
  const offer = await prepareOptions(f);
  assert.match(offer.message, /9:00 a\. m\./);
  const picked = await f.request('step', 'Hoy miercole 4 de noviembre en la mañana 1 9,00 a, m');
  assert.match(picked.message, /^Elegiste el .* a las 9:00 a\. m\./);
  assert.equal(f.bookings().length, 0);
});

test('V1.1.2: «marte», «jueve» o «hoy» con error de escritura filtran el día sin contar error', async () => {
  const f = fixture();await f.request('start');
  const response = await f.request('step', 'jueve');
  assert.match(response.message, /horarios del jueves 5 de noviembre/);
  assert.equal(stateOf(f).misses, 0);assert.equal(f.bookings().length, 0);
});

test('V1.1.2: «no puedo, estoy fuera» ofrece la próxima semana en vez del error', async () => {
  const f = fixture({ availabilitySlots: NEXT_WEEK_SLOTS });
  await prepareOptions(f);
  const reply = await f.request('step', 'No puedo estoy fuera');
  assert.doesNotMatch(reply.message, /No logré identificar/);
  assert.match(reply.message, /próxima semana\. ¿Qué día te queda bien\?/);
  assert.equal(stateOf(f).misses, 0);
  const times = await f.request('step', 'el martes');
  assert.match(times.message, /martes, 10 de noviembre/);
  assert.equal(f.bookings().length, 0);
});

test('V1.1.2: un «sí» suelto en la lista pide el número sin contar error ni pasar a asesor', async () => {
  const f = fixture();
  await prepareOptions(f);
  for (let i = 0; i < 3; i++) {
    const reply = await f.request('step', 'Si');
    assert.match(reply.message, /¿Cuál horario te sirve\?/);
    assert.equal(reply.human, 'no');
  }
  assert.match((await f.request('step', '1')).message, /^Elegiste/);
  assert.equal(f.bookings().length, 0);
});

// V1.2.0: insolvencia (PNNC) con la misma agenda de 30 minutos.
const PNNC = { linea_interes:'PNNC', obligacion_vivienda_activa:'', rch_banco:'', rch_reportes_negativos:'',
  rch_puede_aumentar_cuota:'', rch_plazo_inicial:'', rch_tiempo_pagando:'',
  pnnc_monto_entidades:'50 millones', pnnc_deudas_mora:'3', pnnc_monto_mora:'40 millones', pnnc_acreedores:'3' };
test('V1.2.0: insolvencia agenda con su ficha y su confirmación, sin marcarla como RCH',async()=>{
  const f=fixture({initial:PNNC});
  const start=await f.request('start');assert.match(start.message,/horarios disponibles/);
  assert.equal(f.fields.pnnc_estado_elegibilidad,'APLICA');
  assert.equal(f.fields.linea_interes,'PNNC');assert.equal(f.fields.obligacion_vivienda_activa,'');
  const lead=f.calls.find(c=>c.url.endsWith('/prospecting-bot/lead')).payload;
  assert.equal(lead.answers.lineaInteres,'PNNC');assert.equal(lead.answers.tieneCreditoHipotecario,null);
  assert.match(lead.summary,/insolvencia/);assert.doesNotMatch(lead.summary,/vivienda activa|hipotecario/);
  await f.request('step','1');
  const result=await f.request('step','sí');
  assert.match(result.message,/^📅 ¡Listo, Persona! Tu asesoría quedó agendada para el miércoles 4 de noviembre a las 9:00 a\. m\./);
  assert.match(result.message,/Zoom de 1 hora, sin costo y 100% confidencial/);
  assert.match(result.message,/valor de tus deudas/);
  assert.doesNotMatch(result.message,/extracto|crédito hipotecario|titulares/);
  assert.equal(f.bookings().length,1);
});
test('V1.2.0: insolvencia bajo el mínimo o sin mora no consulta la agenda',async()=>{
  // V1.2.10: «ninguna» (atraso reciente) queda en seguimiento; «al día» no aplica.
  for(const [patch,pattern,status] of [[{pnnc_monto_entidades:'20 palos'},/monto mínimo/,'NO_APLICA'],
    [{pnnc_deudas_mora:'ninguna'},/tiempo de mora/,'SEGUIMIENTO'],[{pnnc_deudas_mora:'0 al dia'},/están en mora/,'NO_APLICA']]){
    const f=fixture({initial:{...PNNC,...patch}});const result=await f.request('start');
    assert.match(result.message,pattern);assert.equal(f.fields.pnnc_estado_elegibilidad,status);
    assert.equal(f.calls.filter(c=>c.url.endsWith('/availability')).length,0);assert.equal(f.bookings().length,0);
  }
});
test('V1.2.0: requisitos de ley en duda pasan a una persona; datos faltantes se preguntan',async()=>{
  for(const patch of [{pnnc_acreedores:'1'},{pnnc_deudas_mora:'una'},{pnnc_monto_mora:'10 millones'}]){
    const f=fixture({initial:{...PNNC,...patch}});const result=await f.request('start');
    assert.equal(result.human,'si');assert.equal(f.fields.pnnc_estado_elegibilidad,'POR_EVALUAR');
    assert.equal(f.calls.filter(c=>c.url.endsWith('/availability')).length,0);
  }
  const f=fixture({initial:{...PNNC,pnnc_acreedores:''}});const result=await f.request('start');
  assert.match(result.message,/cuántas entidades distintas/);assert.equal(result.human,'no');
});
test('V1.2.0: crea el lead antes de abrir la agenda para que la primera consulta sea rápida',async()=>{
  const f=fixture({latestText:'Sí, quiero agendar una llamada',initial:{'last user freeform input':'Sí, quiero agendar una llamada'}});
  await f.handle.synchronizeHandoffs();
  const lead=f.calls.findIndex(c=>c.url.endsWith('/prospecting-bot/lead'));
  const route=f.calls.findIndex(c=>c.payload.query?.includes('mutation NaturalBookingFlow'));
  assert.ok(lead>=0 && route>lead);assert.equal(f.fields.crm_30x_codigo,'CLI-MOCK-ONLY');
  assert.equal(f.bookings().length,0);
});
test('V1.2.1: la respuesta a la plantilla nueva decide la línea aunque el historial diga RCH',async()=>{
  // Contacto que ya calificó en RCH vuelve en otra negociación y responde «2».
  const f=fixture({initial:{linea_interes:'RCH',rch_estado_elegibilidad:'APLICA',pnnc_monto_entidades:'',pnnc_deudas_mora:'',pnnc_monto_mora:'',pnnc_acreedores:''},
    bookingMessages:[{__typename:'WhatsAppInTextMessage',text:'2'},{__typename:'WhatsAppOutTemplateMessage'},
      {__typename:'WhatsAppInTextMessage',text:'Bancolombia'},{__typename:'WhatsAppOutTemplateMessage'}]});
  const result=await f.request('start');
  assert.equal(f.fields.linea_interes,'PNNC');
  assert.match(result.message,/Cuánto suman aproximadamente todas tus deudas/);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/availability')).length,0);
});
test('V1.2.1: «1» tras la plantilla sigue en RCH y sin plantilla no cambia nada',async()=>{
  const { templateLine } = await import('../src/calendar/eligibility.js');
  assert.equal(templateLine([{__typename:'WhatsAppInTextMessage',text:'1'},{__typename:'WhatsAppOutTemplateMessage'}]),'RCH');
  assert.equal(templateLine([{__typename:'WhatsAppInTextMessage',text:'Proceso de insolvencia'},{__typename:'WhatsAppOutTemplateMessage'}]),'PNNC');
  assert.equal(templateLine([{__typename:'WhatsAppInTextMessage',text:'2'}]),null);
  assert.equal(templateLine([{__typename:'WhatsAppInTextMessage',text:'hola'},{__typename:'WhatsAppOutTemplateMessage'}]),null);
});
test('V1.2.2: eligió «1» y acepta la insolvencia que le ofrece el asistente (caso Mariela)',async()=>{
  const { templateLine } = await import('../src/calendar/eligibility.js');
  const inc=text=>({__typename:'WhatsAppInTextMessage',text}), bot=text=>({__typename:'WhatsAppOutTextMessage',text});
  const offer=bot('Entiendo 😊 Esas deudas no son de vivienda. ¿Quieres que revisemos tu caso por el proceso de insolvencia?');
  const base=[bot('¡Súper! ¿Con qué banco tienes tu crédito hipotecario o leasing habitacional?'),inc('1'),{__typename:'WhatsAppOutTemplateMessage'}];
  assert.equal(templateLine([inc('Sí, por favor'),offer,inc('Con cinco financieras'),...base]),'PNNC');
  assert.equal(templateLine([inc('No gracias'),offer,inc('Con cinco financieras'),...base]),'RCH');
  assert.equal(templateLine([inc('Sí'),bot('¿Tienes reportes negativos en centrales de riesgo?'),inc('Bancolombia'),...base]),'RCH');
});

test('V1.2.13: el «2» de un horario no cambia la línea a insolvencia (caso 8275 del 06/12)',async()=>{
  const { templateLine } = await import('../src/calendar/eligibility.js');
  const inc=text=>({__typename:'WhatsAppInTextMessage',text}), bot=text=>({__typename:'WhatsAppOutTextMessage',text});
  const slots=bot('No logré identificar el horario. Te dejo de nuevo las opciones; respóndeme solo con el número:\n\n1. 9:00 a. m.\n2. 10:00 a. m.');
  const chat=[inc('2'),slots,inc('Por favor'),bot('¿Tienes reportes negativos en centrales de riesgo?'),inc('No sra'),inc('Por favor'),
    {__typename:'WhatsAppInTemplateQuickReplyButtonClickMessage'},{__typename:'WhatsAppOutTemplateMessage'}];
  assert.equal(templateLine(chat),null);
  // Con «1» a la plantilla, el «2» del horario sigue siendo RCH.
  assert.equal(templateLine([inc('2'),slots,inc('20 y llevo 6 meses'),inc('1'),{__typename:'WhatsAppOutTemplateMessage'}]),'RCH');
  // El menú del asistente sí espera la elección.
  const menu=bot('¿Te interesa 1️⃣ la reducción de crédito hipotecario o 2️⃣ el proceso de insolvencia? 😊');
  assert.equal(templateLine([inc('2'),menu,inc('hola'),{__typename:'WhatsAppOutTemplateMessage'}]),'PNNC');
  assert.equal(templateLine([inc('1'),menu,inc('👍'),{__typename:'WhatsAppOutTemplateMessage'}]),'RCH');
  // Solo la primera respuesta tras el menú elige; un «2» posterior no.
  assert.equal(templateLine([inc('2'),bot('¿Cuántos años llevas pagando?'),inc('hola'),menu,inc('ok'),{__typename:'WhatsAppOutTemplateMessage'}]),null);
});

test('V1.2.7: «¿Te comparto la agenda?» espera un sí; la frase afirmativa sigue abriendo la agenda',async()=>{
  const {AI_BOOKING_HANDOFF_FOR_TEST:re,offersBookingForTest:offers}=await import('../src/connector.mjs');
  const n=t=>t.normalize('NFD').replace(/[̀-ͯ]/g,'').trim().toLowerCase();
  assert.equal(re.test(n('¡Listo! Tu caso se puede revisar 🤝 ¿Te comparto la agenda? 📅')),false);
  assert.equal(re.test(n('Listo: tu caso se puede revisar. Te comparto la agenda.')),true);
  assert.equal(re.test(n('¡Con gusto! 😊 Revisemos los horarios para tu cita')),true);
  assert.equal(offers('¡Listo! Tu caso se puede revisar 🤝 ¿Te comparto la agenda? 📅'),true);
});

// V1.2.11: casos reales del 02 y 03/12/2026.
const ANSWER_AMOUNT = 'No te puedo indicar un monto o porcentaje exacto desde aquí 😊 Ese detalle lo revisa un asesor según tu crédito y tus condiciones.';
test('V1.2.11: una pregunta del cliente justo después del anuncio de agenda no la bloquea (caso Veronica)', async () => {
  const f = fixture({ latestText: '¿Cuánto debería aumentar?', previousReply: CAPACITY_V110, botReplyText: INVITE_V110,
    initial: { 'last user freeform input': '¿Cuánto debería aumentar?' } });
  await f.handle.synchronizeHandoffs();
  assert.equal(routesOf(f), 1);
  assert.equal(f.bookings().length, 0);
});
test('V1.2.11: «Ok» o «Hola» después del anuncio abre la agenda una sola vez (casos Carlos y Jose Campiño)', async () => {
  for (const [latestText, botReplyText] of [['Ok', 'Perfecto 😊 Te cuento: la asesoría inicial es gratuita; los honorarios de una gestión posterior los confirma un asesor.'],
    ['Puedo pagar 300.000 mas', 'Perfecto 😊 Eso confirma que sí podrías aumentar un poco la cuota.'],
    ['Hola', '¿Te interesa 1️⃣ la reducción de crédito hipotecario o 2️⃣ el proceso de insolvencia? 🙂']]) {
    const f = fixture({ latestText, botReplyText, previousReply: INVITE_V110,
      olderMessages: [{ __typename: 'WhatsAppInTextMessage', id: 'yes-1', text: 'Si' }, { __typename: 'WhatsAppOutTextMessage', id: 'cap-1', text: CAPACITY_V110 }],
      initial: { 'last user freeform input': latestText } });
    await f.handle.synchronizeHandoffs(); await f.handle.synchronizeHandoffs();
    assert.equal(routesOf(f), 1, latestText);
    assert.equal(f.bookings().length, 0, latestText);
  }
});
test('V1.2.11: un anuncio viejo, rechazado o ya respondido por el flujo no abre la agenda', async () => {
  const old = fixture({ latestText: 'Hola', botReplyText: '¿Te interesa 1️⃣ o 2️⃣?', previousReply: '',
    olderMessages: [{ __typename: 'WhatsAppOutTextMessage', id: 'h-old', text: INVITE_V110, sentTime: new Date(START - 31 * 60_000).toISOString() },
      { __typename: 'WhatsAppInTextMessage', id: 'yes-1', text: 'Si' }],
    initial: { 'last user freeform input': 'Hola' } });
  await old.handle.synchronizeHandoffs();
  assert.equal(routesOf(old), 0);
  const declined = fixture({ latestText: 'Ya no me interesa, gracias', botReplyText: 'Entiendo 😊', previousReply: INVITE_V110,
    initial: { 'last user freeform input': 'Ya no me interesa, gracias' } });
  await declined.handle.synchronizeHandoffs();
  assert.equal(routesOf(declined), 0);
  const notQualified = fixture({ latestText: '¿Cuánto cuesta?', botReplyText: 'La asesoría inicial es gratuita 😊', previousReply: '¿Con qué banco tienes tu crédito?',
    initial: { rch_puede_aumentar_cuota: '', 'last user freeform input': '¿Cuánto cuesta?' } });
  await notQualified.handle.synchronizeHandoffs();
  assert.equal(routesOf(notQualified), 0);
});
test('V1.2.11: si Bitrix tarda más de lo que espera Chatfuel, la confirmación se muestra sola (caso Jefferson)', async () => {
  const late = fixture({ extraEnv: { CHATFUEL_REPLY_LIMIT_MS: '0' } });
  await prepareOptions(late); await late.request('step', '1');
  const done = await late.request('step', 'sí');
  assert.match(done.message, /quedó agendada/);
  assert.equal(late.bookings().length, 1);
  assert.equal(routesOf(late), 1);
  // A tiempo: no se reabre el flujo.
  const fast = fixture();
  await prepareOptions(fast); await fast.request('step', '1'); await fast.request('step', 'sí');
  assert.equal(fast.bookings().length, 1);
  assert.equal(routesOf(fast), 0);
});
test('V1.2.11: «Hoy 3 30 pm» con espacio entre hora y minutos elige el horario (caso Wilmer)', async () => {
  const slots = [{ startAt: '2026-11-04T15:00:00Z', endAt: '2026-11-04T15:30:00Z', advisorId: 'advisor-one' },
    { startAt: '2026-11-04T20:30:00Z', endAt: '2026-11-04T21:00:00Z', advisorId: 'advisor-one' }];
  for (const answer of ['3 30 pm', 'mañana 3 30 pm', 'Mañana 3 30 p. m.']) {
    const f = fixture({ availabilitySlots: slots });
    await f.request('start');
    const picked = await f.request('step', answer);
    assert.match(picked.message, /^Elegiste .* 3:30 p\. m\./, answer);
    assert.equal(f.bookings().length, 0);
  }
});
test('V1.2.11: un nombre de WhatsApp sin letras no deja «contacto de WhatsApp: .» en el resumen (caso Wilmer)', () => {
  const fields = { rch_banco: 'Davivienda', rch_reportes_negativos: 'no', rch_puede_aumentar_cuota: 'si', rch_plazo_inicial: '20 años', rch_tiempo_pagando: '10 años', obligacion_vivienda_activa: 'si' };
  assert.doesNotMatch(profileComment(fields, { displayName: '🚍' }), /contacto de WhatsApp/);
  assert.match(profileComment(fields, { displayName: 'Cathe 🌸' }), /contacto de WhatsApp: Cathe/);
});
test('V1.2.11: «No sé» a los reportes abre los horarios y queda para el asesor (caso Cathe)', async () => {
  const f = fixture({ initial: { rch_reportes_negativos: 'desconocido' } });
  const result = await f.request('start');
  assert.match(result.message, /horarios disponibles/);
  assert.equal(f.bookings().length, 0);
  assert.match(profileComment({ ...f.fields }), /el cliente no está seguro/);
});

test('V1.3.3: día y hora de una opción ofrecida la eligen (casos Ramón y Yaneth)', async () => {
  for (const answer of ['Miércoles 4 a las 9:00am', 'Miercoles a las 9', 'Miércoles 4 Dr noviembre  a las 9:00a.m', 'Miércoles 4 \n1', 'miercoles 4 de noviembre a las 9: 00 am']) {
    const f = fixture();
    const offer = await prepareOptions(f);
    assert.match(offer.message, /1\. 9:00 a\. m\./);
    const picked = await f.request('step', answer);
    assert.match(picked.message, /^Elegiste el miércoles 4 de noviembre a las 9:00 a\. m\./, answer);
    assert.equal(f.bookings().length, 0);
  }
});

test('V1.3.3: el día pedido no está en la lista: nunca elige la misma hora de otro día', async () => {
  const f = fixture({ availabilitySlots: NEXT_WEEK_SLOTS });
  await prepareOptions(f);
  const reply = await f.request('step', 'martes 10 a las 9:00 am');
  assert.doesNotMatch(reply.message, /^Elegiste el miércoles/);
  assert.match(reply.message, /martes,? 10 de noviembre/);
  assert.equal(f.bookings().length, 0);
});

test('V1.3.3: un día sin cupos conserva la lista y luego se puede elegir', async () => {
  const f = fixture({ availabilitySlots: NEXT_WEEK_SLOTS });
  await prepareOptions(f);
  const before = stateOf(f).slots;
  const empty = await f.request('step', 'el jueves 12 de noviembre');
  assert.match(empty.message, /No encontré otros horarios libres en ese día[\s\S]*1\. 9:00 a\. m\./);
  assert.deepEqual(stateOf(f).slots, before);
  const picked = await f.request('step', '1');
  assert.match(picked.message, /^Elegiste el .* a las 9:00 a\. m\./);
  assert.equal(f.bookings().length, 0);
});
