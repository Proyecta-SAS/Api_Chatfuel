import { createHash, randomUUID } from 'node:crypto';
import { validId, CLIENT_PHONE_FIELD } from '../bitrix.js';
import { phoneVariants } from '../phone.js';
import { bogotaToday, candidateDates, parseBitrixDate, weekdayForDate } from './appointmentAvailability.js';
import { calculateAdvisorDateSlots } from './appointmentAdvisorAvailability.js';
import { requireBitrixEventId } from './appointmentBooking.js';
import { confirmedCalendarOwner } from './confirmedEvent.js';
import { DEAL_SUMMARY_FIELD, timelineSummary, bitrixSummaryText, withAppointmentSummary, PROFILE_FEEDBACK_VERSION, commentFingerprintText } from './profileSummary.js';
import { APPOINTMENT_DURATION_MINUTES, MEETING_DURATION_MINUTES, RCH_APPOINTMENT_DURATION_MINUTES } from './policy.js';
// V1.3.1: todas las citas son de 1 hora (antes PNNC 30 y RCH 45).
const ALLOWED_DURATIONS = new Set([APPOINTMENT_DURATION_MINUTES, RCH_APPOINTMENT_DURATION_MINUTES, MEETING_DURATION_MINUTES]);
import { evaluateEligibility } from './eligibility.js';
import { synchronizeRejection, REJECTION_CATEGORIES, REJECTION_ROUTES } from './rejection.js';
const REJECTION_ROUTES_VERSION = 'v1.2.4';
import {bitrixHolidays,isHoliday} from './holidays.js';

export const APPOINTMENT_STAGE = 'C370:EXECUTING';
// CAMPAÑAS CHATFUEL, CHATFUEL PNNC y Gestión Setter Chatfuel.
const CHATFUEL_OPEN_STAGES = ['C370:NEW', 'C370:UC_BWGFWH', 'C370:UC_31XNVN'];
export const APPOINTMENT_DATE_FIELD = 'UF_CRM_1726241234';
const dateValue = value => value == null || value === '' || value === false ? null : Date.parse(value);
const fail = code => { throw Object.assign(new Error(code), { code, retryable: false }); };
const dateOf = value => bogotaToday(new Date(value));
const sqlDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(Date.parse(`${value}T12:00:00Z`))
  && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;

export function readAdvisors(env) {
  let advisors;
  try { advisors = JSON.parse(env.APPOINTMENT_ADVISORS_JSON || '[]'); } catch { fail('INVALID_ADVISORS'); }
  if (!Array.isArray(advisors) || !advisors.length || advisors.length > 50) fail('INVALID_ADVISORS');
  const ids = new Set(), users = new Set();
  for (const a of advisors) {
    if (!a || typeof a.id !== 'string' || !/^[\w:-]{1,128}$/.test(a.id) || !validId(String(a.bitrixUserId))
      || ids.has(a.id) || users.has(String(a.bitrixUserId))) fail('INVALID_ADVISORS');
    ids.add(a.id); users.add(String(a.bitrixUserId));
  }
  return advisors.map(a => ({ id: a.id, name: String(a.name || 'Asesor').slice(0, 255), bitrixUserId: String(a.bitrixUserId) }));
}

export function createSchedulingService({ database, bitrix, calendar = bitrix, advisors, now = () => Date.now() }) {
  const store = database.scheduling;
  if (!store || !advisors?.length || !bitrix?.call || !calendar?.call) fail('CALENDAR_NOT_CONFIGURED');
  async function deal(id) {
    const row = await bitrix.call('crm.deal.get', { id });
    if (String(row.ID) !== id || String(row.CATEGORY_ID) !== '370') fail('INVALID_BITRIX_DEAL');
    return row;
  }
  // V1.2.3: la ficha y el descarte también llegan a un lead que el equipo pasó
  // al embudo RCH COMERCIAL; las citas siguen solo en el embudo de Chatfuel.
  async function linkedDeal(id) {
    const row = await bitrix.call('crm.deal.get', { id });
    if (String(row.ID) !== id || !REJECTION_CATEGORIES.has(String(row.CATEGORY_ID))) fail('INVALID_BITRIX_DEAL');
    return row;
  }
  // V1.2.6: la negociación de la campaña actual. Primero la negociación abierta
  // con ese teléfono en una etapa de Chatfuel (aunque se haya creado directo en
  // CHATFUEL PNNC, sin el robot de registro); con varias, la más reciente.
  // Sin ninguna, el registro del conector (también el más reciente).
  async function currentChatfuelDeal(phone) {
    const variants = phoneVariants(phone);
    const local = variants.find(p => /^3\d{9}$/.test(p));
    if (local) {
      const rows = await bitrix.call('crm.deal.list', { order: { ID: 'DESC' }, filter: { CATEGORY_ID: '370',
        STAGE_ID: CHATFUEL_OPEN_STAGES, CLOSED: 'N', [`%${CLIENT_PHONE_FIELD}`]: local },
        select: ['ID', 'STAGE_ID', CLIENT_PHONE_FIELD] });
      const found = (Array.isArray(rows) ? rows : []).filter(row => /^[1-9]\d{0,15}$/.test(String(row.ID))
        && CHATFUEL_OPEN_STAGES.includes(row.STAGE_ID)
        && variants.includes(String(row[CLIENT_PHONE_FIELD] ?? '').replace(/\D/g, '')))
        .sort((a, b) => Number(b.ID) - Number(a.ID));
      if (found.length) return { id_negociacion: String(found[0].ID), linkedBy: 'BITRIX_PHONE' };
    }
    return database.findClienteByPhone(phone);
  }
  async function registeredClient(phone) {
    const client=await currentChatfuelDeal(phone);
    if(!client)return {client:null};
    try{await linkedDeal(String(client.id_negociacion));return {client};}
    catch(error){
      // A deleted CRM deal is no longer a valid association. Keep the local
      // record as history; never attach a new event to a nonexistent deal.
      if(error.code!=='NEGOCIACION_NO_ENCONTRADA')throw error;
      return {client:null,missingDealId:String(client.id_negociacion)};
    }
  }
  async function resolve(body) {
    const variants = phoneVariants(body.phone);
    if (!variants.length) fail('INVALID_PHONE');
    const phone = variants.find(p => p.startsWith('57') && p.length === 12) || variants[0];
    const profile = await store.resolveProfile(phone, body.clientCode);
    return { ok: true, data: { clientCode: profile.clientCode, advisorAssigned: true } };
  }
  async function upsert(body) {
    const result = await resolve({ phone: body.phone, clientCode: body.externalLeadId });
    const profile = await store.getProfile(result.data.clientCode);
    await store.saveProfile(profile, body);
    // Stage synchronization is independent from rendering a CRM summary. A text
    // field failure must not prevent a verified commercial rejection.
    const rejectionSync = await syncRejectedProfile(profile.clientCode);
    const registration=await registeredClient(body.phone);
    const registered=registration.client;
    if(registration.missingDealId)await store.saveProfile(profile,{...body,
      crmLinkIssue:{code:'REGISTERED_DEAL_DELETED',dealId:registration.missingDealId,
        detectedAt:new Date(now()).toISOString()}});
    // Profiles are local. An existing registered deal receives a deduplicated
    // summary; a missing match never creates an unrelated Bitrix deal.
    if (registered && body.summary) {
      await writeProfileSummary(profile,body,String(registered.id_negociacion));
    }
    return { ok: true, persisted: true, clientId: profile.clientCode, rejectionSync, feedbackPersisted:Boolean(registered && body.summary) };
  }
  async function writeProfileSummary(profile, body, id, readDeal = () => linkedDeal(id)) {
    const latest = await store.latestAppointment(profile.clientCode);
    const linkedDeal = latest?.request?.bitrixDealId || latest?.response?.crmSync?.dealId;
    const appointment = !linkedDeal || String(linkedDeal) === id ? latest : null;
    const fullSummary = withAppointmentSummary(body.summary, appointment, {
      advisorName:advisors.find(a=>a.id===appointment?.advisorId)?.name || '',now:now(),
    });
    const saved = await store.getProfile(profile.clientCode);
    await store.saveProfile(saved, {...body,summary:fullSummary});
    const summary = bitrixSummaryText(fullSummary);
    await store.withLock('profile-summary:' + id, async db => {
      const current = await readDeal();
      // A summary field write is safe to retry. Verify it before claiming a comment,
      // so a failure cannot lose the comment or report the profile as synchronized.
      if (current[DEAL_SUMMARY_FIELD] !== summary) {
        if (await bitrix.call('crm.deal.update', { id, fields: { [DEAL_SUMMARY_FIELD]: summary } }) !== true
          || (await readDeal())[DEAL_SUMMARY_FIELD] !== summary) fail('SUMMARY_NOT_CONFIRMED');
      }
      const hash = createHash('sha256').update(`${id}|${profile.clientCode}|${commentFingerprintText(summary)}`).digest('hex');
      // Huella anterior a V1.2.11 (texto completo): ese mismo resumen ya se comentó.
      const legacyHash = createHash('sha256').update(`${id}|${profile.clientCode}|${summary}`).digest('hex');
      if (await db.commentStatus(legacyHash) === 'confirmed') return;
      if (await db.claimComment(hash, id)) {
        const commentId = await bitrix.call('crm.timeline.comment.add', { fields: {
          ENTITY_ID: id, ENTITY_TYPE: 'deal', COMMENT: timelineSummary(summary),
        } });
        await db.confirmComment(hash, requireBitrixEventId(commentId));
      } else if (await db.commentStatus(hash) !== 'confirmed') {
        // An unknown send result is not permission to post the comment again.
        fail('COMMENT_CONFIRMATION_REQUIRED');
      }
    });
  }
  // V1.2.4: un lead sin registro (creado directo en PROSPECTO o con el teléfono
  // en varias negociaciones) se vincula solo si Bitrix tiene exactamente una
  // negociación abierta con ese teléfono en una etapa que se puede descartar.
  async function rejectionClient(phone) {
    try { const client = await database.findClienteByPhone(phone); if (client) return client; }
    catch (error) { if (error.code !== 'TELEFONO_AMBIGUO') throw error; }
    const variants = phoneVariants(phone);
    const local = variants.find(p => /^3\d{9}$/.test(p)) || String(phone).replace(/\D/g, '').slice(-10);
    if (!/^3\d{9}$/.test(local)) return null;
    const rows = await bitrix.call('crm.deal.list', { filter: { STAGE_ID: Object.keys(REJECTION_ROUTES), CLOSED: 'N',
      [`%${CLIENT_PHONE_FIELD}`]: local }, select: ['ID', 'STAGE_ID', 'CATEGORY_ID', CLIENT_PHONE_FIELD] });
    const found = (Array.isArray(rows) ? rows : []).filter(row => /^[1-9]\d{0,15}$/.test(String(row.ID))
      && REJECTION_ROUTES[row.STAGE_ID] && variants.includes(String(row[CLIENT_PHONE_FIELD] ?? '').replace(/\D/g, '')));
    return found.length === 1 ? { id_negociacion: String(found[0].ID), linkedBy: 'BITRIX_PHONE' } : null;
  }
  async function syncRejectedProfile(code) {
    const profile = await store.getProfile(code);
    if (!profile) return null;
    const previous = profile.data?.rejectionSync;
    const fingerprint = createHash('sha256').update(JSON.stringify(profile.data?.answers || {})).digest('hex');
    // V1.2.3: un descarte que antes no se pudo mover por la etapa o el embudo
    // se reintenta una vez con las etapas nuevas.
    const retryRoutes = previous && previous.routesVersion !== REJECTION_ROUTES_VERSION
      && ['DEAL_STAGE_CHANGED','INVALID_REJECTION_DEAL','INVALID_BITRIX_DEAL','DEAL_NOT_LINKED','TELEFONO_AMBIGUO'].includes(previous.reason);
    if (!retryRoutes && previous?.fingerprint === fingerprint && (previous.status !== 'pending'
      || previous.reviewRequired || Date.parse(previous.nextAttemptAt) > now())) return previous;
    const attempts = (!retryRoutes && previous?.fingerprint === fingerprint ? Number(previous.attempts || 0) : 0) + 1;
    let result;
    try {
      const registered = (evaluateEligibility(profile.data?.answers).status === 'NO_APLICA'
        || profile.data?.rejectionSync?.changedByAutomation === true)
        ? await rejectionClient(profile.phone) : null;
      result = await synchronizeRejection({ profile, registered, store, bitrix });
    } catch (error) {
      result = { status:'pending', reason:/^[A-Z_]{1,64}$/.test(error.code || '') ? error.code : 'REJECTION_SYNC_UNAVAILABLE' };
    }
    if (result.status === 'skipped' && result.reason === 'NOT_DISQUALIFIED' && !previous) return null;
    result = { ...result, fingerprint, attempts, routesVersion:REJECTION_ROUTES_VERSION, reviewRequired:result.status==='pending' && attempts>=8,
      nextAttemptAt:result.status==='pending' ? new Date(now()+Math.min(1_800_000,30_000*2**Math.min(attempts-1,6))).toISOString() : null };
    await store.saveRejectionSync(code, result);
    return result;
  }
  async function syncAppointmentFeedback(id) {
    const initial = await store.getAppointment(id);
    if (!initial || initial.status !== 'confirmed' || !initial.bitrixEventId) return null;
    const dealId = initial.response?.crmSync?.dealId || initial.request?.bitrixDealId;
    return store.withLock('sync:' + (dealId || id), async db => {
      const row = await db.getAppointment(id);
      const profile = await db.getProfile(row.clientCode);
      const previous = row.response?.feedbackSync;
      const attempts = Number(previous?.attempts || 0) + 1;
      let outcome;
      try {
        if (!profile?.data?.summary) {
          outcome={status:'skipped',reason:'NO_PROFILE_SUMMARY',attempts};
        } else {
          const registered=await database.findClienteByPhone(profile.phone);
          if (dealId && String(registered?.id_negociacion) !== String(dealId)) fail('FEEDBACK_DEAL_CHANGED');
          if (!registered) outcome={status:'skipped',reason:'DEAL_NOT_LINKED',attempts};
          else {
            const id=String(registered.id_negociacion);
            const readFeedbackDeal = async () => {
              // A confirmed appointment keeps its original deal even if a person
              // moved it to another pipeline. This path writes summary text only.
              const current=await bitrix.call('crm.deal.get',{id});
              if(String(current.ID)!==id)fail('INVALID_BITRIX_DEAL');
              if(!dealId && String(current.CATEGORY_ID)!=='370')fail('INVALID_BITRIX_DEAL');
              const phone=String(current[CLIENT_PHONE_FIELD]||'').replace(/\D/g,'');
              if(!phone||!phoneVariants(profile.phone).includes(phone))fail('FEEDBACK_PHONE_CHANGED');
              return current;
            };
            await writeProfileSummary(profile,profile.data,id,readFeedbackDeal);
            outcome={status:'completed',attempts,version:PROFILE_FEEDBACK_VERSION,nextAttemptAt:null,lastError:null};
          }
        }
      } catch (error) {
        const code=/^[A-Z_]{1,64}$/.test(error.code||'')?error.code:'FEEDBACK_SYNC_UNAVAILABLE';
        outcome={status:'pending',attempts,lastError:code,version:PROFILE_FEEDBACK_VERSION,
          reviewRequired:['FEEDBACK_DEAL_CHANGED','FEEDBACK_PHONE_CHANGED','INVALID_BITRIX_DEAL','COMMENT_CONFIRMATION_REQUIRED'].includes(code)||attempts>=8,
          nextAttemptAt:new Date(now()+Math.min(1_800_000,30_000*2**Math.min(attempts-1,6))).toISOString()};
      }
      await db.saveFeedbackSync(id,outcome);
      return outcome;
    });
  }
  async function calendars(from, to, db = store) {
    const [payload,settings] = await Promise.all([
      calendar.call('calendar.accessibility.get', { from, to, users: advisors.map(a => Number(a.bitrixUserId)) }),
      calendar.call('calendar.settings.get'),
    ]);
    const additionalHolidays=bitrixHolidays(settings);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) fail('INVALID_AVAILABILITY');
    const [rows, assignments] = await Promise.all([db.reservations(from, to), db.advisorAssignments()]);
    const list = advisors.map(a => {
      const reservations = rows.filter(r => r.bitrixUserId === a.bitrixUserId);
      const confirmed = reservations.filter(r => r.status === 'confirmed');
      const counts = {};
      for (const row of confirmed) { const date = dateOf(row.startAt); counts[date] = (counts[date] || 0) + 1; }
      return { advisorId: a.id, bitrixUserId: a.bitrixUserId, additionalHolidays,
        events: Array.isArray(payload[a.bitrixUserId]) ? payload[a.bitrixUserId] : null,
        reservations, confirmedByDate: counts,
        lastAssignedAt: assignments[a.id] || null };
    });
    if (list.every(c => c.events === null)) fail('INVALID_AVAILABILITY');
    return list;
  }
  async function availability(code, body) {
    if (!await store.getProfile(code)) fail('LEAD_NOT_FOUND');
    const { dateFrom: from, dateTo: to, fromTime = '08:30', toTime = '17:00', durationMinutes = APPOINTMENT_DURATION_MINUTES, quantity = 2 } = body;
    const days = (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000;
    if (!sqlDate(from) || !sqlDate(to) || days < 0 || days > 60 || from < dateOf(now())) fail('INVALID_PERIOD');
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(fromTime) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(toTime)
      || fromTime < '08:30' || toTime > '17:00' || fromTime >= toTime || !ALLOWED_DURATIONS.has(durationMinutes)
      || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) fail('INVALID_HOURS');
    const busy = await calendars(from, to);
    const excluded = new Set((Array.isArray(body.excludeStarts) ? body.excludeStarts : []).slice(0, 500).map(Date.parse));
    const result = candidateDates({ from, daysAhead: days, weekdays: ['lunes','martes','miercoles','jueves','viernes'] })
      .map(date => ({ date, slots: calculateAdvisorDateSlots({ date, calendars: busy, durationMinutes, fromTime, toTime, now: new Date(now()) })
        .filter(s => Date.parse(s.startAt) > now() && !excluded.has(Date.parse(s.startAt))) }))
      .filter(d => d.slots.length).slice(0, quantity);
    return { ok: true, data: { source: 'bitrix_accessibility', days: result, slots: result.flatMap(d => d.slots) } };
  }
  async function syncCrm(id) {
    const initial = await store.getAppointment(id);
    return store.withLock('sync:' + (initial?.response?.crmSync?.dealId || id), async db => {
      const row = await db.getAppointment(id);
      if (!row || row.status !== 'confirmed' || !row.bitrixEventId) fail('APPOINTMENT_NOT_CONFIRMED');
      const sync = row.response?.crmSync;
      if (!sync?.dealId || sync.status === 'completed') return sync || null;
      // Never allow legacy/imported stages to move a deal to another pipeline.
      if (sync.stageId !== APPOINTMENT_STAGE) return sync;
      const requiresAppointmentDate = sync.requiresAppointmentDate === true || sync.requiresResponsible === true;
      let outcome;
      const attempts = Number(sync.attempts || 0) + 1;
      try {
        let owner = null;
        if (sync.requiresResponsible) {
          if (await db.hasNewerBooking(row)) fail('NEWER_BOOKING_EXISTS');
          const event = await calendar.call('calendar.event.getbyid', { id:row.bitrixEventId });
          owner = confirmedCalendarOwner(row,event,advisors);
        }
        const current = await deal(String(sync.dealId));
        const expectedDate = new Date(row.startAt).toISOString();
        const currentDate = dateValue(current[APPOINTMENT_DATE_FIELD]);
        if (requiresAppointmentDate && currentDate !== null
          && ![dateValue(sync.fromAppointmentDate),Date.parse(expectedDate)].includes(currentDate)) fail('DEAL_APPOINTMENT_DATE_CHANGED');
        if (current.CLOSED === 'Y' || ['C370:WON','C370:LOSE'].includes(current.STAGE_ID)
          || (sync.fromStageId && ![sync.fromStageId,APPOINTMENT_STAGE].includes(current.STAGE_ID))) fail('DEAL_STAGE_CHANGED');
        if (owner && ![String(sync.fromResponsibleId),owner].includes(String(current.ASSIGNED_BY_ID))) fail('DEAL_RESPONSIBLE_CHANGED');
        if (current.STAGE_ID !== APPOINTMENT_STAGE || (owner && String(current.ASSIGNED_BY_ID) !== owner)
          || (requiresAppointmentDate && currentDate !== Date.parse(expectedDate))) {
          if (await bitrix.call('crm.deal.update', { id: sync.dealId,
            fields: { STAGE_ID:APPOINTMENT_STAGE, ...(owner ? {ASSIGNED_BY_ID:owner} : {}),
              ...(requiresAppointmentDate ? {[APPOINTMENT_DATE_FIELD]:expectedDate} : {}) } }) !== true) fail('STAGE_NOT_CONFIRMED');
          const verified = await deal(String(sync.dealId));
          if (verified.STAGE_ID !== APPOINTMENT_STAGE || (owner && String(verified.ASSIGNED_BY_ID) !== owner)) fail('STAGE_NOT_CONFIRMED');
          if (requiresAppointmentDate && dateValue(verified[APPOINTMENT_DATE_FIELD]) !== Date.parse(expectedDate)) fail('APPOINTMENT_DATE_NOT_CONFIRMED');
        }
        outcome = { ...sync, status:'completed', ...(owner ? {responsibleId:owner} : {}),
          ...(requiresAppointmentDate ? {requiresAppointmentDate:true,appointmentStartAt:expectedDate} : {}),
          attempts,reviewRequired:false,lastError:null,nextAttemptAt:null };
      } catch (error) {
        const code = /^[A-Z_]{1,64}$/.test(error.code || '') ? error.code : 'BITRIX_SYNC_UNAVAILABLE';
        const reviewRequired = error.reviewRequired === true || ['DEAL_STAGE_CHANGED','DEAL_RESPONSIBLE_CHANGED',
          'DEAL_APPOINTMENT_DATE_CHANGED','NEWER_BOOKING_EXISTS','INVALID_BITRIX_DEAL'].includes(code) || attempts >= 8;
        outcome = { ...sync, status:'pending',attempts,reviewRequired,lastError:code,
          nextAttemptAt:new Date(now()+Math.min(1_800_000,30_000*2**Math.min(attempts-1,6))).toISOString() };
      }
      await db.saveSync(id, { ...row.response, crmSync: outcome });
      return outcome;
    });
  }
  const resultFor = (row, duplicate, crmSync = row.response?.crmSync) => ({ ok: true, data: {
    appointmentId: row.id, bitrixEventId: row.bitrixEventId, startAt: row.startAt, endAt: row.endAt,
    status: 'confirmed', duplicate, crmSync,
    advisor:{name:advisors.find(a=>a.id===row.advisorId)?.name||'la especialista asignada',bitrixUserId:row.bitrixUserId},
  } });
  async function recoverPending(db, row) {
    // A lost response is NOT permission to create another event. Recover only
    // one exact marker in the selected owner's calendar; otherwise block.
    const date = dateOf(row.startAt);
    const events = await calendar.call('calendar.event.get', { type: 'user', ownerId: Number(row.bitrixUserId), from: date, to: date });
    const marker = row.response?.marker || `CHATFUEL_APPOINTMENT:${row.id}`;
    const matches = Array.isArray(events) ? events.filter(e => e.DELETED !== 'Y'
      && String(e.DESCRIPTION || e['~DESCRIPTION'] || '').includes(marker)
      && String(e.OWNER_ID) === row.bitrixUserId) : [];
    if (matches.length !== 1) fail('BOOKING_CHECK_REQUIRED');
    const event = matches[0], start = parseBitrixDate(event.DATE_FROM), end = parseBitrixDate(event.DATE_TO);
    const expectedStart = parseBitrixDate(row.startAt), expectedEnd = parseBitrixDate(row.endAt);
    if (!start || !end || start.date !== expectedStart.date || start.minutes !== expectedStart.minutes
      || end.date !== expectedEnd.date || end.minutes !== expectedEnd.minutes) fail('BOOKING_CHECK_REQUIRED');
    const eventId = requireBitrixEventId(event.ID);
    await db.confirm(row.id, eventId, row.response);
    return { ...row, bitrixEventId: eventId, status: 'confirmed' };
  }
  async function book(code, body, key) {
    key ||= body.idempotencyKey;
    if (!/^[\w.:-]{1,128}$/.test(key || '')) fail('IDEMPOTENCY_KEY_REQUIRED');
    const start = Date.parse(body.startAt), duration = body.durationMinutes;
    const parsed = parseBitrixDate(body.startAt);
    if (!Number.isFinite(start) || !parsed || !Number.isInteger(duration) || duration <= 0) fail('INVALID_START');
    const requestedDeal = Object.hasOwn(body, 'bitrixDealId') ? String(body.bitrixDealId) : null;
    if (requestedDeal && (!validId(requestedDeal) || body.bitrixStageId !== APPOINTMENT_STAGE)
      || !requestedDeal && Object.hasOwn(body, 'bitrixStageId')) fail('INVALID_BITRIX_BINDING');
    const row = await store.withLock('booking:' + key, async db => {
      const previous = await db.getByKey(key);
      if (previous) {
        const oldDeal = previous.request.bitrixDealId ? String(previous.request.bitrixDealId) : null;
        if (previous.clientCode !== code || Date.parse(previous.startAt) !== start
          || Date.parse(previous.endAt) - start !== duration * 60000
          || previous.request.advisorId !== body.advisorId || oldDeal !== requestedDeal
          || (previous.request.bitrixStageId || null) !== (body.bitrixStageId || null)) fail('IDEMPOTENCY_KEY_CONFLICT');
        if (previous.status === 'confirmed') return { ...previous, duplicate: true };
        if (previous.status === 'pending') return { ...await recoverPending(db, previous), duplicate: true };
        fail('BOOKING_CHECK_REQUIRED');
      }
      // Existing reservations retain their exact stored interval; only new
      // reservations must use the current duration.
      if (!ALLOWED_DURATIONS.has(duration)) fail('INVALID_START');
      if (body.resumeOnly) fail('LEGACY_BOOKING_REVIEW_REQUIRED');
      if(isHoliday(parsed.date))fail('SLOT_UNAVAILABLE');
      if (start <= now() || !sqlDate(parsed.date) || ['sabado','domingo'].includes(weekdayForDate(parsed.date))
        || parsed.minutes < 510 || parsed.minutes + duration > 1020) fail('INVALID_START');
      const profile = await db.getProfile(code);
      if (!profile) fail('LEAD_NOT_FOUND');
      const eligibility=evaluateEligibility(profile.data?.answers,{requireActive:true});
      if(eligibility.status!=='APLICA'){
        const code=eligibility.status==='NO_APLICA'?'RCH_NOT_ELIGIBLE':'RCH_PROFILE_INCOMPLETE';
        throw Object.assign(new Error(code),{code,retryable:false,eligibility});
      }
      if (!advisors.some(a => a.id === body.advisorId)) fail('INVALID_ADVISOR');
      let originalStage = null, originalResponsible = null, originalAppointmentDate = null;
      if (requestedDeal) {
        const registered = await currentChatfuelDeal(profile.phone);
        if (String(registered?.id_negociacion) !== requestedDeal) fail('INVALID_BITRIX_BINDING');
        const original = await deal(requestedDeal);
        originalStage = original.STAGE_ID;
        if (original.CLOSED === 'Y' || ['C370:WON','C370:LOSE'].includes(originalStage)) fail('DEAL_STAGE_CHANGED');
        originalResponsible = String(original.ASSIGNED_BY_ID);
        originalAppointmentDate = original[APPOINTMENT_DATE_FIELD] || null;
        if (!validId(originalResponsible)) fail('INVALID_DEAL_RESPONSIBLE');
      }
      // One durable turn across all appointment dates; merely reading slots
      // never changes it. Idempotent retries return above without taking a turn.
      return db.withLock('advisor-rotation', async locked => {
        const busy = await calendars(parsed.date, parsed.date, locked);
        const fmt = mins => `${String(Math.floor(mins / 60)).padStart(2,'0')}:${String(mins % 60).padStart(2,'0')}`;
        const available = calculateAdvisorDateSlots({ date: parsed.date, calendars: busy, durationMinutes: duration,
          fromTime: fmt(parsed.minutes), toTime: fmt(parsed.minutes + duration), now: new Date(now()) });
        const slot = available.find(s => Date.parse(s.startAt) === start);
        if (!slot) fail('SLOT_UNAVAILABLE');
        const advisor = advisors.find(a => a.id === slot.advisorId);
        const id = randomUUID(), marker = `CHATFUEL_APPOINTMENT:${id}`;
        const response = { marker, ...(profile.data?.summary ? {feedbackSync:{status:'pending',attempts:0,nextAttemptAt:null}} : {}), crmSync: requestedDeal ? {
          dealId: requestedDeal, stageId: APPOINTMENT_STAGE, fromStageId: originalStage, status: 'pending',
          requiresResponsible:true,fromResponsibleId:originalResponsible,
          requiresAppointmentDate:true,fromAppointmentDate:originalAppointmentDate,
        } : null };
        const pending = { id, clientCode: code, advisorId: advisor.id, bitrixUserId: advisor.bitrixUserId, key,
          startAt: slot.startAt, endAt: slot.endAt, request: body, response, status: 'pending' };
        // Autocommit before calendar.event.add survives process/DB/network failure.
        await locked.insertPending(pending);
        const eventId = requireBitrixEventId(await calendar.call('calendar.event.add', {
          type: 'user', ownerId: Number(advisor.bitrixUserId), auto_detect_section: 'Y',
          ...(requestedDeal ? { crm_fields: [`D_${requestedDeal}`] } : {}),
          name: `Cita Chatfuel - ${profile.name}`, description: `Cliente: ${profile.name}\nTeléfono: ${profile.phone}\n${marker}`,
          from: slot.startAt, to: slot.endAt, skip_time: 'N', timezone_from: 'America/Bogota', timezone_to: 'America/Bogota',
          accessibility: 'busy', importance: 'normal', private_event: 'N', is_meeting: 'Y',
          host: Number(advisor.bitrixUserId), attendees: [Number(advisor.bitrixUserId)], remind: [{ type: 'min', count: 30 }],
        }));
        await locked.confirm(id, eventId, response);
        return { ...pending, bitrixEventId: eventId, status: 'confirmed', duplicate: false };
      });
    });
    const sync = await syncCrm(row.id).catch(() => row.response?.crmSync);
    return resultFor(row, row.duplicate, sync);
  }
  return {
    availability, book, resolve, upsert, syncCrm, syncAppointmentFeedback,
    async isTransferredClient(phone) {
      const registered=await database.findClienteByPhone(phone);
      if(!registered)return false;
      const id=String(registered.id_negociacion);
      const current=await bitrix.call('crm.deal.get',{id});
      if(String(current.ID)!==id)fail('INVALID_BITRIX_DEAL');
      const actual=String(current[CLIENT_PHONE_FIELD]||'').replace(/\D/g,'');
      if(!actual || !phoneVariants(phone).includes(actual))fail('FEEDBACK_PHONE_CHANGED');
      return String(current.CATEGORY_ID)!=='370';
    },
    async findRegisteredClient(phone){return (await registeredClient(phone)).client;},
    async getBookingState({appointmentId,key,clientCode}) {
      const row = appointmentId ? await store.getAppointment(appointmentId) : key ? await store.getByKey(key) : null;
      if (row && row.clientCode !== clientCode) fail('IDEMPOTENCY_KEY_CONFLICT');
      return row;
    },
    async retryPendingCrm() {
      const ids = await store.pendingCrmAppointments(new Date(now()).toISOString());
      for (const id of ids) await syncCrm(id);
      const feedbackIds = await store.pendingFeedbackAppointments(new Date(now()).toISOString());
      for (const id of feedbackIds) await syncAppointmentFeedback(id);
      const rejections = await store.pendingRejectionProfiles(new Date(now()).toISOString());
      for (const code of rejections) await syncRejectedProfile(code);
      return ids.length + feedbackIds.length + rejections.length;
    },
    async request(path, body, key) {
      if (path === '/api/v1/leads/resolve') return resolve(body);
      if (path === '/api/webhooks/prospecting-bot/lead') return upsert(body);
      if (path === '/api/v1/appointments/retry-crm') return { ok: true, data: { results: [
        { appointmentId: body.appointmentId, crmSync: await syncCrm(body.appointmentId) },
      ] } };
      const match = /^\/api\/v1\/leads\/([^/]+)\/(availability|appointments)$/.exec(path);
      if (!match) fail('UNKNOWN_CALENDAR_OPERATION');
      return match[2] === 'availability' ? availability(decodeURIComponent(match[1]), body) : book(decodeURIComponent(match[1]), body, key);
    },
  };
}

export function startCrmSyncWorker(service, { logger = console, intervalMs = 30_000 } = {}) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await service.retryPendingCrm(); }
    catch { logger.error({ evento:'sincronizacion_responsable',causa:'RETRY_FAILED' }); }
    finally { running = false; }
  };
  void run();
  const timer = setInterval(() => { void run(); },intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
