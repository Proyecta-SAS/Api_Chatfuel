// Elige el filtro según la línea del contacto: insolvencia (PNNC) o reducción
// de crédito hipotecario (RCH, por defecto, igual que antes de V1.2.0).
import { evaluateRchEligibility, eligibilityMessage as rchMessage } from './rchEligibility.js';
import { evaluatePnncEligibility, pnncEligibilityMessage, isPnnc, PNNC_POLICY_VERSION } from './pnncEligibility.js';

export { isPnnc };

export function evaluateEligibility(fields = {}, options = {}) {
  return isPnnc(fields) ? evaluatePnncEligibility(fields) : evaluateRchEligibility(fields, options);
}

export function eligibilityMessage(result) {
  return result?.policyVersion === PNNC_POLICY_VERSION ? pnncEligibilityMessage(result) : rchMessage(result);
}
