// Filtro de insolvencia (PNNC) para Chatfuel, con los mismos criterios que DalIA:
// monto mínimo de Avanzar con entidades y requisitos de ley de la base de
// conocimiento. Lo que la ley o el caso dejan en duda pasa a un asesor; nunca
// se descarta por un dato que el cliente no confirmó.
export const PNNC_POLICY_VERSION = 'pnnc-2026-12-01-chatfuel-v1';
export const PNNC_QUESTION_FIELDS = ['pnnc_monto_entidades', 'pnnc_deudas_mora', 'pnnc_monto_mora', 'pnnc_acreedores'];
// V1.2.12: desde 40 millones aplica (antes 35), igual que DalIA.
export const PNNC_MINIMUM_MILLIONS = 40;
const normalize = value => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const WORDS = { cero: 0, ninguna: 0, ninguno: 0, una: 1, uno: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
  seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };

export const isPnnc = fields => normalize(fields?.linea_interes) === 'pnnc';

/** Millones de pesos: «50», «50 millones», «50 palos», «$52.000.000», «entre 35 y 60». */
export function amountMillions(value) {
  let text = normalize(value);
  if (!text || /^(?:pendiente|desconocido|no se|no sabe|null|undefined)$/.test(text)) return null;
  text = text.replace(/\$/g, '').replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2').replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2');
  const below = /\b(?:menos de|menor a|por debajo de|no llega a)\b/.test(text);
  const numbers = [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map(m => Number(m[0].replace(',', '.')));
  if (!numbers.length) return null;
  const range = /\bentre\b/.test(text) && numbers.length === 2;
  if (numbers.length > 1 && !range) return null;
  let amount = numbers[0];
  if (/\b(?:mil millones|millardo)/.test(text)) amount *= 1000;
  else if (/\b(?:lucas?|mil)\b/.test(text) && !/\bmillon/.test(text)) amount /= 1000;
  else if (amount >= 100_000) amount /= 1_000_000;
  if (!Number.isFinite(amount) || amount < 0) return null;
  return below ? Math.max(0, amount - 0.001) : amount;
}

/** Número de deudas o entidades: «2», «dos», «3 deudas», «ninguna». */
export function countOf(value) {
  const text = normalize(value);
  if (!text) return null;
  const digits = text.match(/^\D*?(\d{1,2})\b/);
  if (digits && !/\d\D+\d/.test(text)) return Number(digits[1]);
  const word = text.match(/\b(cero|ninguna|ninguno|una|uno|un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\b/);
  return word ? WORDS[word[1]] : null;
}

export function evaluatePnncEligibility(fields = {}) {
  const amount = amountMillions(fields.pnnc_monto_entidades);
  const overdueCount = countOf(fields.pnnc_deudas_mora);
  const overdueAmount = amountMillions(fields.pnnc_monto_mora);
  const creditors = countOf(fields.pnnc_acreedores);
  const result = (status, reason, missing = []) => ({ status, reason, missing, amount, overdueCount, overdueAmount,
    creditors, policyVersion: PNNC_POLICY_VERSION });
  // V1.2.11 (caso Liz ***9695): el bot preguntó «¿Ese valor incluye todas tus
  // deudas…?» y el cliente aún no responde; el monto bajo no descarta todavía.
  if (amount !== null && amount < PNNC_MINIMUM_MILLIONS) return normalize(fields.pnnc_confirmacion_monto) === 'pendiente'
    ? result('PENDIENTE', 'PNNC_AMOUNT_TO_CONFIRM', ['pnnc_monto_entidades'])
    : result('NO_APLICA', 'PNNC_AMOUNT_BELOW_MINIMUM');
  // V1.2.10 (Entrenamiento Setter PNNC): al día con todo no califica; con
  // atraso de menos de 90 días «se nutre y se recontacta», sin descartar.
  if (overdueCount === 0) return /\bal dia\b|\bno debo\b/.test(normalize(fields.pnnc_deudas_mora))
    ? result('NO_APLICA', 'PNNC_NO_ARREARS') : result('SEGUIMIENTO', 'PNNC_ARREARS_UNDER_90_DAYS');
  const missing = [];
  if (amount === null) missing.push('pnnc_monto_entidades');
  if (overdueCount === null) missing.push('pnnc_deudas_mora');
  if (missing.length) return result('PENDIENTE', 'PNNC_INCOMPLETE_DATA', missing);
  if (overdueCount === 1) return result('POR_EVALUAR', 'PNNC_SINGLE_OBLIGATION_IN_ARREARS');
  if (creditors === 1) return result('POR_EVALUAR', 'PNNC_SINGLE_CREDITOR');
  if (overdueAmount !== null && overdueAmount < amount / 2) return result('POR_EVALUAR', 'PNNC_ARREARS_BELOW_HALF');
  if (overdueAmount === null) missing.push('pnnc_monto_mora');
  if (creditors === null) missing.push('pnnc_acreedores');
  return missing.length ? result('PENDIENTE', 'PNNC_INCOMPLETE_DATA', missing) : result('APLICA', 'ELIGIBLE');
}

export function pnncEligibilityMessage(result) {
  const declines = {
    PNNC_AMOUNT_BELOW_MINIMUM: 'Gracias por contarme 💛. Por ahora tu caso no cumple el monto mínimo con el que trabajamos este proceso, pero quedas registrado y, si tu situación cambia, aquí estamos para revisarlo.',
    PNNC_NO_ARREARS: 'Gracias por contarme 💛. Este proceso es para personas que ya no pueden cumplir con sus deudas y están en mora, así que hoy tu caso no cumple los requisitos. Quedas registrado y, si tu situación cambia, aquí estamos para revisarlo.',
  };
  if (result.status === 'NO_APLICA') return declines[result.reason];
  if (result.status === 'SEGUIMIENTO') return 'Gracias por contarme 💛. Por ahora tu caso aún no cumple el tiempo de mora que pide la ley, pero puede cumplirlo pronto. ¿Te parece si te escribo en unas semanas para revisarlo?';
  if (result.status === 'POR_EVALUAR') return 'Gracias por la información 😊. Tu caso tiene algunos detalles que prefiero que revise una persona de nuestro equipo; te escribirá por este mismo chat.';
  if (result.reason === 'PNNC_AMOUNT_TO_CONFIRM') return '¿Ese valor incluye todas tus deudas: tarjetas, libranzas, créditos de almacén y codeudas? 🤔';
  return ({
    pnnc_monto_entidades: '¿Cuánto suman aproximadamente todas tus deudas con bancos y entidades, sin contar intereses?',
    pnnc_deudas_mora: '¿Cuántas de esas deudas llevan más de 3 meses sin pagarse, y cuánto suman más o menos?',
    pnnc_monto_mora: '¿Y cuánto suman más o menos las deudas que llevan más de 3 meses sin pagarse?',
    pnnc_acreedores: '¿Con cuántas entidades distintas tienes deudas?',
  })[result.missing[0]] || 'Necesito aclarar algunos datos de tus deudas antes de consultar la agenda.';
}
