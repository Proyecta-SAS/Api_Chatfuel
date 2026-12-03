import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileQuestionnaireTimes} from '../src/calendar/confirmedAnswers.js';
import {evaluateEligibility} from '../src/calendar/eligibility.js';
const out=text=>({__typename:'WhatsAppOutTextMessage',text});
const incoming=text=>({__typename:'WhatsAppInTextMessage',text});
const original=()=>out('¿A cuántos años tomaste originalmente tu crédito? Por ejemplo: 15, 20 o 30 años.');
const paid=()=>out('Gracias por aclararlo 😊 Entonces tomo como plazo original 30 años. Ahora sí, ¿cuánto tiempo llevas pagando tu crédito?');
const proposal=()=>out('¿Te gustaría reducir el tiempo de pago de tu crédito hipotecario y los intereses que te cobra el banco, aumentando mínimamente tu cuota mensual?');

test('una corrección compuesta reemplaza el plazo antiguo sin inventar la unidad de las cuotas',()=>{
  assert.deepEqual(reconcileQuestionnaireTimes({rch_plazo_inicial:'5 años',rch_tiempo_pagando:'20 meses'},[
    incoming('Lo saqué a 15 años y llevo 20’xuotas'),paid(),
  ]),{rch_plazo_inicial:'15 anos'});
  for(const text of ['¿Lo saqué a 15 años?','No lo saqué a 15 años','Mi mamá lo tomó a 15 años']) {
    assert.deepEqual(reconcileQuestionnaireTimes({},[incoming(text)]),{});
  }
});

test('la propuesta nueva conserva el sí y el no en capacidad, sin guardarlos como banco',()=>{
  for(const [text,value] of [['Sí','si'],['Si podría','si'],['No','no'],['No puedo','no']]){
    assert.deepEqual(reconcileQuestionnaireTimes({},[incoming(text),proposal()]),{rch_puede_aumentar_cuota:value});
  }
  for(const text of ['¿Cuánto subiría?','Depende del monto','Me gustaría pero no sé si podría']){
    assert.deepEqual(reconcileQuestionnaireTimes({},[incoming(text),proposal()]),{});
  }
});
test('la última corrección reemplaza los tiempos antiguos sin repetir el perfil',()=>{
  const chronological=[original(),incoming('20 años'),original(),incoming('a 30 años'),paid(),incoming('10 años'),
    original(),incoming('Ya te dije que 30 años'),paid(),incoming('10 años ya te lo habia dicho'),
    out('¿Te gustaría agendar una llamada con un asesor?'),incoming('Que siiiiiii')];
  assert.deepEqual(reconcileQuestionnaireTimes({rch_plazo_inicial:'aproximadamente 28 años',rch_tiempo_pagando:'aproximadamente 6 años'},chronological.reverse()),
    {rch_plazo_inicial:'30 años',rch_tiempo_pagando:'10 años'});
});
test('no convierte ejemplos, respuestas a otra pregunta ni aproximaciones en cifras exactas',()=>{
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('sí'),original()]),{});
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('aproximadamente 6 años'),paid()]),{rch_tiempo_pagando:'aproximadamente 6 anos'});
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('10'),paid()]),{});
});
test('acepta meses y no reutiliza respuestas anteriores a un reinicio explícito',()=>{
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('18 meses'),paid()]),{rch_tiempo_pagando:'18 meses'});
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('quiero empezar de cero'),incoming('30 años'),original()]),{});
});

test('la respuesta real de BBVA reemplaza el banco anterior y los ejemplos no se guardan',()=>{
  const q=out('¿Con qué banco tienes actualmente tu crédito hipotecario o leasing habitacional?');
  assert.deepEqual(reconcileQuestionnaireTimes({rch_banco:'Bancolombia'},[incoming('BBVA'),q]),{rch_banco:'BBVA',banco_entidad:'BBVA'});
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('¿Puede ser BBVA?'),q]),{});
});
test('los filtros binarios usan la pregunta real y no equiparan mora con reporte negativo',()=>{
  const reports=out('¿Actualmente tienes reportes negativos en centrales de riesgo?');
  assert.deepEqual(reconcileQuestionnaireTimes({rch_reportes_negativos:'no'},[incoming('Sí'),reports]),{rch_reportes_negativos:'si'});
  assert.deepEqual(reconcileQuestionnaireTimes({rch_reportes_negativos:'no'},[incoming('Estoy en mora'),reports]),{rch_reportes_negativos:'desconocido'});
  assert.deepEqual(reconcileQuestionnaireTimes({rch_puede_aumentar_cuota:'si'},[incoming('No'),out('¿Tendrías la posibilidad de aumentar un poco el valor de tu cuota mensual?')]),{rch_puede_aumentar_cuota:'no'});
});

test('recupera descartes explícitos aun cuando la campaña no expone la pregunta del banco',()=>{
  for(const [text,expected] of [
    ['BBVA',{rch_banco:'BBVA',banco_entidad:'BBVA'}],
    ['No disculpa no es hipotecario',{tipo_obligacion:'no hipotecario',obligacion_vivienda_activa:'no'}],
    ['Es de libranza',{tipo_obligacion:'libranza',obligacion_vivienda_activa:'no'}],
    ['No señorita. Mi caso es que tengo una libranza con SUDAMERIS y pago mensualmente 1.250.000.',{tipo_obligacion:'libranza',obligacion_vivienda_activa:'no'}],
  ]) assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('Gracias'),out('Con gusto'),incoming(text)]),expected);
});

test('no descarta por preguntas, productos adicionales, menciones del bot ni préstamos anteriores',()=>{
  for(const text of ['¿La libranza aplica?','Tengo una libranza y un crédito hipotecario',
    'También tengo una libranza','Antes tenía una libranza','Mi crédito no es de libranza',
    'Es de leasing habitacional','Mi caso es diferente','Más o menos','¿BBVA aplica?']){
    assert.deepEqual(reconcileQuestionnaireTimes({},[incoming(text)]),{},text);
  }
  assert.deepEqual(reconcileQuestionnaireTimes({},[out('Tu libranza no aplica')]),{});
});

test('conserva el sí podría confirmado y no lo reemplaza por una cortesía',()=>{
  const question=out('¿Tendrías la posibilidad de aumentar un poco el valor de tu cuota mensual?');
  assert.deepEqual(reconcileQuestionnaireTimes({rch_puede_aumentar_cuota:'desconocido'},[
    incoming('Genial'),out('¡Con gusto! Revisemos los horarios para tu cita'),
    incoming('Si podría'),question,
  ]),{rch_puede_aumentar_cuota:'si'});
  assert.deepEqual(reconcileQuestionnaireTimes({rch_puede_aumentar_cuota:'si'},[
    incoming('Genial'),question,
  ]),{});
});

test('recupera una corrección enviada en dos mensajes consecutivos',()=>{
  assert.deepEqual(reconcileQuestionnaireTimes({rch_reportes_negativos:'desconocido'},[
    incoming('No'),incoming('Ni'),out('¿Actualmente tienes reportes negativos en centrales de riesgo?'),
  ]),{rch_reportes_negativos:'no'});
});

test('el banco actual de campaña reemplaza uno antiguo aunque la plantilla no sea legible',()=>{
  assert.deepEqual(reconcileQuestionnaireTimes({rch_banco:'BBVA'},[
    incoming('Bancolombia'),{__typename:'WhatsAppOutTemplateMessage'},incoming('BBVA'),
  ]),{rch_banco:'Bancolombia',banco_entidad:'Bancolombia'});
});

test('V1.2.2: el «¿Te es posible?» de la cuota recibe el sí (caso Carlos Vargas)',()=>{
  const cuota=()=>out('El paso a seguir es validar si puedes aumentar mínimamente tu cuota mensual. ¿Te es posible? 🤝');
  for(const text of ['Si dale','Si','Sí, claro','Dale','Si puedo aumentar la cuota']){
    assert.deepEqual(reconcileQuestionnaireTimes({},[incoming(text),cuota()]),{rch_puede_aumentar_cuota:'si'});
  }
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('No puedo'),cuota()]),{rch_puede_aumentar_cuota:'no'});
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('¿Cuánto más?'),cuota()]),{});
});

test('V1.2.2: tiempos en palabras, en cuotas y con una pregunta del cliente (caso Sandra)',()=>{
  const combined=()=>out('Genial 😊 ¿a cuántos años sacaste el crédito y cuánto tiempo llevas pagando? Por ejemplo: 20 años y llevo 5 pagando.');
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('20 años y he pagado dos cuotas'),combined()]),
    {rch_plazo_inicial:'20 años',rch_tiempo_pagando:'2 meses'});
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('20 años y llevo 5'),combined()]),
    {rch_plazo_inicial:'20 años',rch_tiempo_pagando:'5 años'});
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('20 años'),combined()]),{});
  const paidQuestion=()=>out('¿Cuánto tiempo llevas pagando tu crédito? Puedes indicarlo en años o meses.');
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('Dos meses, si puedo reunirme por videollamada, se puede hoy a eso de las 4:00 pm?'),paidQuestion()]),
    {rch_tiempo_pagando:'2 meses'});
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('24 cuotas'),paidQuestion()]),{rch_tiempo_pagando:'2 años'});
  assert.deepEqual(reconcileQuestionnaireTimes({},[incoming('Unos meses, ¿por qué?'),paidQuestion()]),{});
});

test('V1.2.5: descartes reales que el bot hizo y el conector no leía (02/12)',()=>{
  const B=text=>({__typename:'WhatsAppOutTextMessage',text}),C=text=>({__typename:'WhatsAppInTextMessage',text});
  for(const messages of [[C('No tengo ningún crédito hipotecario')],[C('solo tengo crédito libre inversión')],
    [C('Disculpa, necesito es un crédito, para pagar, deudas, gracias')],[C('credito hipotecario con Credifamilia')],
    [C('Sii 🫠'),B('¿tienes reportes negativos en centrales de riesgo?')]]){
    assert.equal(evaluateEligibility(reconcileQuestionnaireTimes({},messages)).status,'NO_APLICA',messages[0].text);
  }
  // Tener hipotecario y otro producto, o un hipotecario con un banco admitido, no descarta.
  for(const messages of [[C('tengo crédito hipotecario y también libre inversión')],[C('credito hipotecario con Bancolombia')],
    [C('No 🙂'),B('¿tienes reportes negativos en centrales de riesgo?')]]){
    assert.notEqual(evaluateEligibility(reconcileQuestionnaireTimes({},messages)).status,'NO_APLICA',messages[0].text);
  }
});

test('V1.2.9: insolvencia se lee del chat aunque la IA no guarde los atributos (caso ***3005)',()=>{
  const Q1='Cuéntame 😊 ¿cuánto suman aproximadamente todas tus deudas, sin contar intereses? Por ejemplo: bancos, cooperativas, tarjetas, libranzas o almacenes.';
  const Q2='Entiendo 🙏 ¿Esas deudas son con bancos o entidades, o también con personas particulares?';
  const Q3='¿Cuántas de esas deudas llevan más de 3 meses sin pagarse, y cuánto suman más o menos? 📝';
  const Q4='¿Con cuántas entidades distintas tienes deudas?';
  const read=pairs=>({linea_interes:'PNNC',...reconcileQuestionnaireTimes({linea_interes:'PNNC'},pairs.flatMap(([q,a])=>[out(q),incoming(a)]).reverse())});
  const real=read([[Q1,'50 millones o mas'],[Q2,'solo bancos'],[Q3,'3 y suman mas de 40 millones'],[Q4,'con 3 entidades']]);
  assert.deepEqual(real,{linea_interes:'PNNC',pnnc_monto_entidades:'50 millones',pnnc_deudas_mora:'3',pnnc_monto_mora:'40 millones',pnnc_acreedores:'3'});
  assert.equal(evaluateEligibility(real).status,'APLICA');
  for(const pairs of [[[Q1,'20 millones']],[[Q1,'como 20 palos']],[[Q1,'40 millones'],[Q2,'solo con personas particulares']],
    [[Q1,'50 millones'],[Q2,'bancos'],[Q3,'Ninguna, estoy al día']]]) assert.equal(evaluateEligibility(read(pairs)).status,'NO_APLICA');
  // V1.2.10: atraso de menos de 3 meses queda en seguimiento, sin descartar.
  assert.equal(evaluateEligibility(read([[Q1,'50 millones'],[Q2,'bancos'],[Q3,'ninguna, apenas me atrasé este mes']])).status,'SEGUIMIENTO');
  for(const text of ['jajaja que','¿cuánto cobran?']) assert.equal(evaluateEligibility(read([[Q1,text]])).status,'PENDIENTE');
  assert.equal(evaluateEligibility(read([[Q1,'60 millones'],[Q2,'bancos'],[Q3,'una, de 50 millones'],[Q4,'2']])).status,'POR_EVALUAR');
});

// V1.2.11: casos reales del 02 y 03/12/2026.
test('V1.2.11: «¿Ese valor incluye todas tus deudas?» sin responder no descarta; la respuesta sí (casos Liz, Stupiñan, Karen)',()=>{
  const Q1='¿Cúanto suman aproximadamente todas tus deudas, sin contar intereses? Por ejemplo: bancos, cooperativas, tarjetas, libranzas o almacenes 😊';
  const QC='¿Ese valor incluye todas tus deudas: tarjetas, libranzas, créditos de almacén y codeudas? 🤔';
  const msgs=list=>list.map(([kind,text])=>kind==='out'?{__typename:'WhatsAppOutTextMessage',text}:{__typename:'WhatsAppInTextMessage',text}).reverse();
  const read=list=>({linea_interes:'PNNC',...reconcileQuestionnaireTimes({linea_interes:'PNNC'},msgs(list))});
  // Liz: dijo 30 millones y el bot espera la confirmación.
  const liz=read([['out',Q1],['in','30mlls'],['out',QC]]);
  assert.equal(liz.pnnc_monto_entidades,'30 millones');assert.equal(liz.pnnc_confirmacion_monto,'pendiente');
  const pending=evaluateEligibility(liz);
  assert.equal(pending.status,'PENDIENTE');assert.equal(pending.reason,'PNNC_AMOUNT_TO_CONFIRM');
  // Al confirmar, el monto bajo sí descarta.
  for(const answer of ['Si','Sí, son todas','Con ninguna de las anteriores','Le debo eso solo a una entidad'])
    assert.equal(evaluateEligibility(read([['out',Q1],['in','30mlls'],['out',QC],['in',answer]])).status,'NO_APLICA',answer);
  // Un total nuevo reemplaza al anterior; «también debo…» deja el total por confirmar.
  const more=read([['out',Q1],['in','30 millones'],['out',QC],['in','No, en total son 60 millones']]);
  assert.equal(more.pnnc_monto_entidades,'60 millones');assert.notEqual(evaluateEligibility(more).status,'NO_APLICA');
  const also=read([['out',Q1],['in','30 millones'],['out',QC],['in','No, también tengo deudas con tarjetas']]);
  assert.equal(evaluateEligibility(also).status,'PENDIENTE');
  // Sin la pregunta de confirmación, el monto bajo descarta como antes.
  assert.equal(evaluateEligibility(read([['out',Q1],['in','20 millones']])).status,'NO_APLICA');
  // Plural («¿Esos 5 millones incluyen todas tus deudas…?», caso Karen).
  const karen=read([['out',Q1],['in','5 millones'],['out','Gracias por aclararlo 🙏 ¿Esos 5 millones incluyen todas tus deudas: tarjetas, libranzas, créditos de almacén y codeudas?']]);
  assert.equal(karen.pnnc_confirmacion_monto,'pendiente');
});
test('V1.2.11: plazo aproximado con números claros se toma (caso Lilian)',()=>{
  const Q='¡Genial! 💪 ¿A cuántos años sacaste el crédito y cuántos años llevas pagando? Por ejemplo: 20 años y llevo 5 pagando.';
  const read=answer=>reconcileQuestionnaireTimes({},[{__typename:'WhatsAppInTextMessage',text:answer},{__typename:'WhatsAppOutTextMessage',text:Q}]);
  assert.deepEqual(read('No recuerdo me toca revisar mañana creo que a 20 llevo 3 años'),{rch_plazo_inicial:'20 años',rch_tiempo_pagando:'3 años'});
  assert.deepEqual(read('como a 15 y llevo 2 años más o menos'),{rch_plazo_inicial:'15 años',rch_tiempo_pagando:'2 años'});
  assert.deepEqual(read('20 años y llevo 5 pagando'),{rch_plazo_inicial:'20 años',rch_tiempo_pagando:'5 años'});
  // Sin números claros no se inventa nada.
  assert.deepEqual(read('No recuerdo, me toca revisar'),{});
});
test('V1.2.11: «No sé» a los reportes queda como desconocido y no bloquea la agenda (caso Cathe)',()=>{
  const fields={rch_banco:'Davivienda',rch_plazo_inicial:'20 años',rch_tiempo_pagando:'9 años',rch_puede_aumentar_cuota:'si',obligacion_vivienda_activa:'si'};
  const updates=reconcileQuestionnaireTimes(fields,[{__typename:'WhatsAppInTextMessage',text:'No se'},
    {__typename:'WhatsAppOutTextMessage',text:'Te cuento que tenemos convenio con Davivienda 🤩 ¿tienes reportes negativos en centrales de riesgo?'}]);
  assert.equal(updates.rch_reportes_negativos,'desconocido');
  assert.equal(evaluateEligibility({...fields,...updates}).status,'APLICA');
});
