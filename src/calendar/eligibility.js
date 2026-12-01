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

const plain = value => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/**
 * Línea elegida en la respuesta a la plantilla más reciente (mensajes del más
 * nuevo al más viejo, como los entrega Chatfuel). Decide sobre lo que la IA
 * capture del historial: un contacto que vuelve con una plantilla nueva elige
 * de nuevo su servicio.
 */
export function templateLine(messages = []) {
  let line = null, afterTemplate = false;
  for (const message of [...messages].reverse()) {
    if (/Template/.test(message?.__typename || '')) { line = null; afterTemplate = true; continue; }
    if (!afterTemplate || line || message?.__typename !== 'WhatsAppInTextMessage') continue;
    const text = plain(message.text).replace(/[^\w ]/g, ' ').replace(/\s+/g, ' ').trim();
    if (/^(?:la |el |opcion |numero )?(?:2|dos|segund[oa])\b/.test(text) || /\binsolven/.test(text)) line = 'PNNC';
    else if (/^(?:la |el |opcion |numero )?(?:1|uno|primer[oa])\b/.test(text) || /\b(?:reduc|hipotec)/.test(text)) line = 'RCH';
  }
  return line;
}
