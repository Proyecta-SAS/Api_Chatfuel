import test from 'node:test';
import assert from 'node:assert/strict';
import { amountMillions, countOf, evaluatePnncEligibility } from '../src/calendar/pnncEligibility.js';
import { evaluateEligibility } from '../src/calendar/eligibility.js';

test('montos en millones con jerga y formatos comunes', () => {
  for (const [text, value] of [['50', 50], ['50 millones', 50], ['50 palos', 50], ['$52.000.000', 52], ['52,000,000', 52],
    ['entre 35 y 60', 35], ['más de 60', 60], ['800 mil', 0.8]]) assert.equal(amountMillions(text), value, text);
  assert.ok(amountMillions('menos de 35') < 35);
  for (const text of ['', 'no sé', '20 y 30 y 40']) assert.equal(amountMillions(text), null, text);
});
test('conteos en número o palabra', () => {
  for (const [text, value] of [['2', 2], ['dos', 2], ['3 deudas', 3], ['ninguna', 0], ['una sola', 1]]) assert.equal(countOf(text), value, text);
  assert.equal(countOf('varias'), null);
});
const ok = { linea_interes: 'PNNC', pnnc_monto_entidades: '50', pnnc_deudas_mora: '2', pnnc_monto_mora: '30', pnnc_acreedores: '2' };
test('filtro de insolvencia', () => {
  assert.equal(evaluatePnncEligibility(ok).status, 'APLICA');
  assert.equal(evaluatePnncEligibility({ ...ok, pnnc_monto_entidades: '34' }).reason, 'PNNC_AMOUNT_BELOW_MINIMUM');
  assert.equal(evaluatePnncEligibility({ ...ok, pnnc_deudas_mora: '0' }).status, 'SEGUIMIENTO');
  assert.equal(evaluatePnncEligibility({ ...ok, pnnc_deudas_mora: '0' }).reason, 'PNNC_ARREARS_UNDER_90_DAYS');
  assert.equal(evaluatePnncEligibility({ ...ok, pnnc_deudas_mora: '0 al dia' }).status, 'NO_APLICA');
  assert.equal(evaluatePnncEligibility({ ...ok, pnnc_deudas_mora: '0 al dia' }).reason, 'PNNC_NO_ARREARS');
  assert.equal(evaluatePnncEligibility({ ...ok, pnnc_deudas_mora: '1' }).reason, 'PNNC_SINGLE_OBLIGATION_IN_ARREARS');
  assert.equal(evaluatePnncEligibility({ ...ok, pnnc_acreedores: '1' }).reason, 'PNNC_SINGLE_CREDITOR');
  assert.equal(evaluatePnncEligibility({ ...ok, pnnc_monto_mora: '20' }).reason, 'PNNC_ARREARS_BELOW_HALF');
  assert.deepEqual(evaluatePnncEligibility({ ...ok, pnnc_monto_entidades: '' }).missing, ['pnnc_monto_entidades']);
  assert.deepEqual(evaluatePnncEligibility({ ...ok, pnnc_monto_mora: '' }).missing, ['pnnc_monto_mora']);
});
test('sin linea_interes=PNNC se usa el filtro RCH de siempre', () => {
  assert.match(evaluateEligibility({ ...ok, linea_interes: '' }).policyVersion, /^rch-/);
  assert.match(evaluateEligibility({ ...ok, linea_interes: 'RCH' }).policyVersion, /^rch-/);
  assert.match(evaluateEligibility(ok).policyVersion, /^pnnc-/);
});
test('V1.2.12: insolvencia aplica desde 40 millones', () => {
  const base = { pnnc_deudas_mora: '3', pnnc_monto_mora: '30 millones', pnnc_acreedores: '3' };
  assert.equal(evaluatePnncEligibility({ ...base, pnnc_monto_entidades: '38 millones' }).reason, 'PNNC_AMOUNT_BELOW_MINIMUM');
  assert.notEqual(evaluatePnncEligibility({ ...base, pnnc_monto_entidades: '40 millones' }).reason, 'PNNC_AMOUNT_BELOW_MINIMUM');
});
