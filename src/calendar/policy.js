export const APPOINTMENT_DURATION_MINUTES = 30;
export const APPOINTMENT_DURATION_MS = APPOINTMENT_DURATION_MINUTES * 60_000;
// V1.3.0: Mercadeo pide videollamada de 45 minutos para RCH; PNNC sigue en 30.
export const RCH_APPOINTMENT_DURATION_MINUTES = 45;
// V1.3.1: Mercadeo pide que todas las citas nuevas sean de 1 hora (16/12);
// 30 y 45 quedan solo para reservas anteriores y reintentos.
export const MEETING_DURATION_MINUTES = 60;
export const durationLabel = minutes => minutes === 60 ? '1 hora' : `${minutes} minutos`;
export const APPOINTMENT_PREPARATION_REMINDER = '📄 Ten abierto el último extracto de tu crédito en PDF; el asesor te dirá cómo compartirlo. Conéctate con todos los titulares del crédito.';
