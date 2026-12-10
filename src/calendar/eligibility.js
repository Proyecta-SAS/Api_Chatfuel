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
  // V1.2.13: un «1» o «2» solo elige servicio si responde a la plantilla o al
  // menú «¿Te interesa 1️⃣ … o 2️⃣ …?». El «2» de un horario no es insolvencia.
  let line = null, afterTemplate = false, offeredPnnc = false, awaitingChoice = false;
  for (const message of [...messages].reverse()) {
    if (/Template/.test(message?.__typename || '')) { line = null; afterTemplate = true; offeredPnnc = false; awaitingChoice = true; continue; }
    // Eligió «1» pero cuenta deudas que no son de vivienda: si acepta la
    // insolvencia que le ofrece el asistente, cambia de línea (caso Mariela).
    if (message?.__typename === 'WhatsAppOutTextMessage') {
      const out = plain(message.text);
      offeredPnnc = line === 'RCH' && /insolvencia/.test(out) && /\?\s*\S*\s*$/.test(out);
      if (/(?:^|\D)1\D[\s\S]*(?:reduc|hipotec)[\s\S]*(?:^|\D)2\D[\s\S]*insolven/.test(out)) awaitingChoice = true;
      continue;
    }
    if (offeredPnnc && message?.__typename === 'WhatsAppInTextMessage') {
      offeredPnnc = false;
      const reply = plain(message.text).replace(/[^\w ]/g, ' ').replace(/\s+/g, ' ').trim();
      if (/^(?:si+|claro|dale|bueno|ok|listo|por favor|me interesa|de una)\b/.test(reply) && !/\bno\b/.test(reply)) { line = 'PNNC'; continue; }
    }
    if (!afterTemplate || line || message?.__typename !== 'WhatsAppInTextMessage') continue;
    const text = plain(message.text).replace(/[^\w ]/g, ' ').replace(/\s+/g, ' ').trim();
    const choosing = awaitingChoice;
    awaitingChoice = false;
    if ((choosing && /^(?:la |el |opcion |numero )?(?:2|dos|segund[oa])\b/.test(text)) || /\binsolven/.test(text)) line = 'PNNC';
    else if ((choosing && /^(?:la |el |opcion |numero )?(?:1|uno|primer[oa])\b/.test(text)) || /\b(?:reduc|hipotec)/.test(text)) line = 'RCH';
  }
  return line;
}
