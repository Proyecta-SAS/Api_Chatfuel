import { phoneVariants } from '../phone.js';
import { evaluateEligibility } from './eligibility.js';

export const REJECTION_STAGE = 'C370:UC_ELJQDE';
export const REJECTION_SOURCE_STAGE = 'C370:NEW';
// V1.2.3: etapa donde está el lead → su NO APLICA, siempre en el mismo embudo.
// CHATFUEL PNNC y Gestión Setter Chatfuel también se descartan; los leads que
// el equipo pasó a PROSPECTO REDES SOCIALES RCH (RCH COMERCIAL) van a su NO
// APLICA para que no los vuelvan a llamar. Etapas con una persona trabajando
// (EN PROCESO, citas, DalIA) no se tocan.
export const REJECTION_ROUTES = Object.freeze({
  'C370:NEW': REJECTION_STAGE,
  'C370:UC_BWGFWH': REJECTION_STAGE,
  'C370:UC_31XNVN': REJECTION_STAGE,
  'C8:14': 'C8:23',
});
const REJECTION_TARGETS = new Set(Object.values(REJECTION_ROUTES));
export const REJECTION_CATEGORIES = new Set(['370', '8']);
const PHONE_FIELD = 'UF_CRM_1584616588730';
const APPOINTMENT_FIELD = 'UF_CRM_1726241234';
const fail = code => { throw Object.assign(new Error(code), { code }); };

/** Only the deterministic eligibility result can request this transition. */
export async function synchronizeRejection({ profile, registered, store, bitrix }) {
  const eligibility = evaluateEligibility(profile.data?.answers);
  const previous = profile.data?.rejectionSync;
  const correction = eligibility.status === 'APLICA' && previous?.status === 'completed'
    && previous.changedByAutomation === true && REJECTION_TARGETS.has(previous.stageId);
  if (eligibility.status !== 'NO_APLICA' && !correction) return { status:'skipped', reason:'NOT_DISQUALIFIED' };
  if (!registered) return { status:'pending', reason:'DEAL_NOT_LINKED' };
  const dealId = String(registered.id_negociacion);
  if (!/^[1-9]\d{0,15}$/.test(dealId)) fail('INVALID_REJECTION_DEAL');
  return store.withLock('sync:' + dealId, async locked => {
    if (await locked.hasActiveAppointment(profile.clientCode)) return { status:'skipped', reason:'BOOKING_EXISTS', dealId };
    const read = async () => {
      const deal = await bitrix.call('crm.deal.get', { id:dealId });
      if (String(deal.ID) !== dealId || !REJECTION_CATEGORIES.has(String(deal.CATEGORY_ID))) fail('INVALID_REJECTION_DEAL');
      return deal;
    };
    const deal = await read();
    const phone = String(deal[PHONE_FIELD] ?? '').replace(/\D/g, '');
    if (!phone || !phoneVariants(profile.phone).includes(phone)) return { status:'skipped', reason:'PHONE_NOT_VERIFIED', dealId };
    if (deal.CLOSED === 'Y' || deal[APPOINTMENT_FIELD]) return { status:'skipped', reason:'DEAL_HAS_APPOINTMENT_OR_CLOSED', dealId };
    if (correction) {
      if (previous.dealId !== dealId || deal.STAGE_ID !== previous.stageId) return {status:'skipped',reason:'DEAL_STAGE_CHANGED',dealId};
      // Vuelve a la etapa de donde salió (antes de V1.2.3 siempre CAMPAÑAS CHATFUEL).
      const back = REJECTION_ROUTES[previous.fromStageId] === previous.stageId ? previous.fromStageId : REJECTION_SOURCE_STAGE;
      if (await bitrix.call('crm.deal.update',{id:dealId,fields:{STAGE_ID:back}})!==true
        || (await read()).STAGE_ID!==back) fail('REJECTION_CORRECTION_NOT_CONFIRMED');
      return {status:'restored',dealId,stageId:back,reason:'CUSTOMER_CORRECTED_PROFILE'};
    }
    if (REJECTION_TARGETS.has(deal.STAGE_ID)) return { status:'completed', dealId, stageId:deal.STAGE_ID, reason:eligibility.reason,
      changedByAutomation:previous?.dealId===dealId && previous.changedByAutomation===true,
      ...(previous?.dealId===dealId && previous.fromStageId ? {fromStageId:previous.fromStageId} : {}) };
    const target = REJECTION_ROUTES[deal.STAGE_ID];
    if (!target) return { status:'skipped', reason:'DEAL_STAGE_CHANGED', dealId };
    if (await bitrix.call('crm.deal.update', { id:dealId, fields:{STAGE_ID:target} }) !== true) fail('REJECTION_NOT_CONFIRMED');
    if ((await read()).STAGE_ID !== target) fail('REJECTION_NOT_CONFIRMED');
    return { status:'completed', dealId, stageId:target, fromStageId:deal.STAGE_ID, reason:eligibility.reason,changedByAutomation:true };
  });
}
