import { durationMonths, numberWords } from './rchEligibility.js';
import { amountMillions, countOf } from './pnncEligibility.js';
const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();

// Operational closure only: do not infer a customer's financial attributes
// from the assistant's text. A later profiling question reopens this state.
export function conversationScopeClosed(messages=[]){
  for(const m of messages){
    if(m.__typename!=='WhatsAppOutTextMessage')continue;
    if(m.sender?.__typename!=='AutomationMessageSender')continue;
    const text=normalize(m.text);
    if(/\b(?:tu caso no corresponde a credito de vivienda|este canal no puede (?:continuar ese perfilamiento|perfilar ese caso)|en ese caso,? no corresponde a este canal)\b/.test(text))return true;
    if(questionField(m.text||'') || /\b(?:felicitaciones.*aplicas|tu cita.*quedo agendada|confirmas.*reserv)/.test(text))return false;
  }
  return false;
}

function questionField(text){
  if(!/[?¿]/.test(text))return null;
  // An acknowledgement can mention the original term before asking time paid.
  // Only the question itself identifies the field answered by the customer.
  const t=normalize(text.slice(text.lastIndexOf('¿')+1));
  // V1.2.9: insolvencia. La IA de Chatfuel no siempre guarda estos datos
  // (caso ***3005), así que el conector los lee de la respuesta a cada pregunta.
  if(/cuantas de esas deudas.*(?:3|tres) meses/.test(t))return 'pnnc_mora';
  // V1.2.11 (caso Liz ***9695): «¿Ese valor incluye todas tus deudas…?» confirma
  // el monto; mientras no la responda, un monto bajo no es un descarte.
  if(/incluyen? todas (?:tus|sus|las) deudas/.test(t))return 'pnnc_monto_confirmacion';
  if(/cuanto suman.*tus deudas/.test(t))return 'pnnc_monto_entidades';
  if(/(?:bancos|entidades).*(?:personas|particulares)/.test(t))return 'pnnc_tipo_acreedor';
  if(/cuantas entidades/.test(t))return 'pnnc_acreedores';
  if(/(?:con que|cual).*banco|(?:banco|entidad).*credito/.test(t))return 'rch_banco';
  if(/reportes? negativos?/.test(t))return 'rch_reportes_negativos';
  if(/aument(?:ar|ando).*cuota/.test(t))return 'rch_puede_aumentar_cuota';
  // «…validar si puedes aumentar tu cuota mensual. ¿Te es posible?»: la
  // pregunta corta se refiere a la frase anterior (caso Carlos Vargas).
  if(/^(?:te es posible|es posible|puedes|podrias)\b/.test(t) && /aument(?:ar|ando).*cuota/.test(normalize(text)))return 'rch_puede_aumentar_cuota';
  // Plazo y tiempo pagando en la misma pregunta (flujo 30/11).
  if(/anos.*(?:sacaste|tomaste|adquiriste|originalmente)/.test(t) && /pagando/.test(t))return 'rch_terminos';
  if(/(?:plazo\s+(?:original|inicial)|anos.*(?:sacaste|tomaste|adquiriste|originalmente)|(?:credito|prestamo).*fue (?:tomado|adquirido) a \d+ anos?)/.test(t))return 'rch_plazo_inicial';
  if(/(?:cuanto tiempo|hace cuanto|cuantos anos).*pagando|\bllevas\b.*\bpagando\b/.test(t))return 'rch_tiempo_pagando';
  return null;
}
// «3 y suman más de 40 millones», «dos, suman como 30», «ninguna, estoy al día».
function pnncArrears(text){
  const t=normalize(text).replace(/[.!]+$/,'');
  const [head,...tail]=t.split(/\s*(?:,|;|\by\b(?=\s*(?:suman|son|como|unos|mas|cerca|aprox|\$?\d)))\s*/);
  const none=/^(?:ninguna|ninguno|cero|0)\b|\b(?:estoy al dia|todas? (?:estan )?al dia)\b/.test(t);
  const count=none?0:countOf(head);
  if(count===null)return {};
  const out={pnnc_deudas_mora:count===0&&/\b(?:al dia|no debo)\b/.test(t)?'0 al dia':String(count)};
  const rest=tail.join(' ').replace(/\b(?:suman|son|como|unos|mas de|cerca de|aproximadamente|mas o menos|de)\b/g,' ');
  const amount=count>0&&rest.trim()?amountMillions(rest):null;
  if(amount!==null)out.pnnc_monto_mora=`${amount} millones`;
  return out;
}
function pnncAnswer(text,field){
  if(/[?¿]/.test(text))return {};
  const t=normalize(text).replace(/[.!]+$/,'');
  if(field==='pnnc_mora')return pnncArrears(text);
  if(field==='pnnc_monto_entidades'){
    const amount=amountMillions(t.replace(/\b(?:o mas|mas o menos|aproximadamente|como|unos|cerca de)\b/g,' '));
    return amount===null?{}:{pnnc_monto_entidades:`${amount} millones`};
  }
  if(field==='pnnc_tipo_acreedor'){
    const people=/\b(?:personas?|particulares?|familiares?|amigos?|conocidos?|prestamistas?|gota a gota)\b/.test(t);
    const entities=/\b(?:bancos?|entidades?|financieras?|cooperativas?|tarjetas?|almacen(?:es)?|libranzas?)\b/.test(t);
    return people&&!entities&&/\b(?:solo|solamente|unicamente|todas?)\b/.test(t)?{pnnc_monto_entidades:'0'}:{};
  }
  if(field==='pnnc_acreedores'){const n=countOf(t);return n===null?{}:{pnnc_acreedores:String(n)};}
  if(field==='pnnc_monto_confirmacion'){
    // «No, también debo…»: hay más deudas; el total sigue por confirmar.
    if(/\b(?:tambien|ademas|aparte|otras? deudas?|mas deudas)\b/.test(t))return {pnnc_confirmacion_monto:'pendiente'};
    // Un total nuevo («son 40 millones», «No, en total 50») reemplaza al anterior.
    const plain=/^(?:(?:no|bueno|en total|el total es|son|serian|seria|como|unos|mas o menos|aproximadamente)[,\s]+)*\$?\s*\d/.test(t);
    const amount=plain?amountMillions(t.replace(/\b(?:no|bueno|en total|el total es|son|serian|seria|o mas|mas o menos|aproximadamente|como|unos|cerca de)\b/g,' ')):null;
    if(amount===null&&/^no\b.*\d/.test(t))return {pnnc_confirmacion_monto:'pendiente'};
    return {...(amount!==null?{pnnc_monto_entidades:`${amount} millones`}:{}),pnnc_confirmacion_monto:'si'};
  }
  return {};
}
function answer(text,field){
  if(/[?¿]/.test(text)){
    // «Dos meses, si puedo reunirme… ¿se puede hoy?»: el dato va antes de la
    // pregunta del cliente (caso Sandra). Solo se toma si es un tiempo exacto.
    const first=String(text).split(/[,;]/)[0];
    return ['rch_plazo_inicial','rch_tiempo_pagando'].includes(field) && first!==text && !/[?¿]/.test(first)
      && durationMonths(normalize(first).replace(/[.!]+$/,''),{bareYears:field==='rch_plazo_inicial'})!==null ? answer(first,field) : null;
  }
  if(field==='rch_banco'){
    const bank=String(text).trim();
    if(!bank||bank.length>180||/\b(?:agend|reserv|asesor|empez|reinici)/.test(normalize(bank)))return null;
    // A consecutive product clarification is not a correction of the bank
    // the customer just named (for example FNA, then "Crédito hipotecario").
    if(/^(?:(?:es|tengo) (?:un |el )?)?(?:credito (?:hipotecario|de vivienda|de consumo|de libre inversion)|leasing habitacional|prestamo de libranza)[.!]*$/.test(normalize(bank)))return null;
    if(/^(?:si+|no+|claro|gracias|ok|dale+|listo|genial)[.!]*$/.test(normalize(bank)))return null;
    return /^(?:no se|no recuerdo|no sabe)$/.test(normalize(bank))?'desconocido':bank;
  }
  if(['rch_reportes_negativos','rch_puede_aumentar_cuota'].includes(field)){
    // V1.2.5: un emoji no impide leer la respuesta («Sii 🫠», caso Hogarata).
    const t=normalize(text).replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();
    if(/^(?:si+|si+ claro|claro|claro que si|si por supuesto|si tengo|si los tengo|si puedo|puedo)$/.test(t))return 'si';
    if(field==='rch_puede_aumentar_cuota' && /^(?:si+\s+)?(?:podria|podemos|puedo)(?:\s+(?:hacerlo|aumentar(?:la)?|un poco|claro|sin problema))?$/.test(t))return 'si';
    if(field==='rch_puede_aumentar_cuota' && /^(?:si+\s+)?(?:dale|de una|obvio|por supuesto|claro(?: que si)?|senor|senora|senorita|(?:si+\s+)?puedo aumentar(?: la)?(?: cuota)?)$/.test(t))return 'si';
    if(/^(?:no+|no+ limpio|no tengo|no los tengo|no puedo|no me es posible)$/.test(t))return 'no';
    if(field==='rch_reportes_negativos'&&/^(?:tengo reportes negativos|si tengo reportes negativos|estoy reportado|estoy reportada)$/.test(t))return 'si';
    if(field==='rch_reportes_negativos'&&/^(?:no tengo reportes negativos|estoy limpio|estoy limpia)$/.test(t))return 'no';
    return /^(?:no se|no recuerdo|no estoy segur[oa]|desconocido|estoy en mora|estoy en datacredito)$/.test(t)?'desconocido':null;
  }
  let t=normalize(text).replace(/[.!]+$/,'').trim();
  for(let i=0;i<3;i++)t=t.replace(/^(?:ya\s+)?te\s+(?:dije|habia dicho)\s+que\s+/,'')
    .replace(/^(?:como te dije|para aclarar)\s*[,;:]?\s*/,'')
    .replace(/^(?:a|de|son|fue|es|llevo pagando|llevo|el plazo original es de|el plazo es de|lo tome a)\s+/,'');
  t=t.replace(/\s+(?:ya\s+)?te lo (?:habia dicho|dije|he dicho)$/,'').replace(/[.!]+$/,'').trim();
  const months=durationMonths(t,{bareYears:field==='rch_plazo_inicial'});
  if(months!==null)return months%12===0?`${months/12} años`:`${months} meses`;
  if(/\b(?:aproximadamente|creo|no se|no recuerdo|entre|unos|tal vez)\b/.test(t))return t;
  return null;
}

// «20 años y he pagado dos cuotas», «20 años y llevo 5»: los dos tiempos en
// una sola respuesta a la pregunta combinada. Sin los dos, no se guarda nada.
function terms(text){
  if(/[?¿]/.test(text))return {};
  const base=numberWords(normalize(text).replace(/[.!]+$/,'').replace(/\s+/g,' ').trim());
  // V1.2.11 (caso Lilian ***1734): un plazo aproximado con números claros
  // («No recuerdo… creo que a 20 llevo 3 años») se toma; el asesor lo valida.
  const hedged=base.match(/\b(?:creo que|calculo que|pienso que|mas o menos|aproximadamente|aprox|como)\s+(.*)$/)?.[1]
    ?.replace(/\s+(?:mas o menos|aproximadamente|creo)$/,'');
  let m=null;
  for(const t of [base,hedged].filter(Boolean)){
    m=t.match(/^(?:lo (?:saque|tome) a |a |de )?(\d+) anos?\s*(?:,|y)?\s*(?:ya\s+)?(?:llevo|he pagado|pague|tengo|voy en|voy)?\s*(?:pagando\s+)?(\d+)(?:\s*(anos?|mes(?:es)?|cuotas?))?(?:\s+pagad[oa]s|\s+pagando)?$/)
      // Sin «años» tras el plazo, el verbo («llevo», «he pagado») separa los dos tiempos.
      || t.match(/^(?:lo (?:saque|tome) a |a |de )?(\d+)\s*(?:,|y)?\s*(?:ya\s+)?(?:llevo|he pagado|pague|voy en)\s+(?:pagando\s+)?(\d+)(?:\s*(anos?|mes(?:es)?|cuotas?))?(?:\s+pagad[oa]s|\s+pagando)?$/);
    if(m)break;
  }
  if(!m)return {};
  const original=Number(m[1])*12;
  const paid=durationMonths(`${m[2]} ${m[3]||'anos'}`);
  if(!original||original>600||paid===null||paid>original)return {};
  const fmt=months=>months%12===0?`${months/12} años`:`${months} meses`;
  return {rch_plazo_inicial:fmt(original),rch_tiempo_pagando:fmt(paid)};
}

function explicitProduct(text) {
  const t=normalize(text).replace(/[.!]+$/,'')
    .replace(/^(?:ah[.! ,]*|perdon[.! ,]*|disculpa[.! ,]*)/,'').trim()
    .replace(/^(?:no senorita[.,]?\s*)?mi caso es que\s+/,'');
  if (/[?¿]/.test(t)) return null;
  // Do not reject somebody who has both a housing loan and another product,
  // mentions a past loan, or merely asks about a product.
  if (/\b(?:antes|anterior|tenia|tuve|tambien|ademas|otro|otra)\b/.test(t)) return null;
  if (/^(?:no\s+)?(?:disculpa\s+)?no es (?:un credito )?hipotecario$/.test(t)) return 'no hipotecario';
  // V1.2.5: «No tengo ningún crédito hipotecario» (caso Carlos Ararat).
  if (/^(?:no\s*,?\s+)?no tengo (?:ningun |un |el )?(?:credito|prestamo) (?:hipotecario|de vivienda)(?: ni (?:leasing|tampoco)[a-z ]*)?$/.test(t)) return 'no hipotecario';
  if (/hipotec|vivienda|leasing/.test(t)) return null;
  const product=t.match(/^(?:es\s+(?:un\s+(?:credito|prestamo)\s+)?de\s+|(?:yo\s+)?(?:solo\s+|solamente\s+)?(?:lo\s+|le\s+)?tengo\s+(?:(?:un\s+)?(?:credito|prestamo)\s+(?:de\s+)?|una?\s+|de\s+)|mi credito es\s+(?:de\s+)?)(libranza|libre inversion|consumo|tarjeta de credito|vehiculo)\b/);
  if(/\b(?:no (?:tengo|he (?:hecho|tenido)|e (?:hecho|tenido)) (?:ningun |un )?(?:credito|prestamo)(?: con (?:un |el )?banco)?(?: nunca)?$|no tengo (?:un )?credito (?:de vivienda|hipotecario))\b/.test(t))return 'no hipotecario';
  if(/^(?:yo\s+)?(?:quier[oe]|quisiera|necesito|busco|pretendo)\s+(?:es\s+)?(?:realizar|solicitar|obtener|un)\s+(?:un\s+)?(?:nuevo\s+)?(?:credito|prestamo)(?:\s+nuevo)?\b/.test(t))return 'solicitud de credito nuevo';
  return product?.[1] || (/^(?:libranza|libre inversion|consumo|tarjeta de credito)$/.test(t)?t:null);
}

// Only explicit customer answers to the actual preceding question can replace
// captured values. The latest correction wins; bot examples are never facts.
export function reconcileQuestionnaireTimes(fields,messages=[]){
  const updates={};let question=null,awaitingConfirmation=false;
  for(const message of [...messages].reverse()){
    if(message.__typename==='WhatsAppOutTextMessage'){
      question=questionField(message.text||'');
      if(question==='pnnc_monto_confirmacion')awaitingConfirmation=true;
      continue;
    }
    if(message.__typename!=='WhatsAppInTextMessage')continue;
    if(question==='pnnc_monto_confirmacion')awaitingConfirmation=false;
    const text=message.text||'',normalized=normalize(text);
    const originalCorrection=normalized.match(/^lo (?:saque|tome|adquiri) a (\d+(?:[.,]\d+)? anos?)\b(?:\s+y\s+(?:llevo|he pagado)\b.*)?[.!]*$/);
    if(originalCorrection && !/[?¿]/.test(text)) updates.rch_plazo_inicial=originalCorrection[1];
    if(/\b(?:quiero empezar de cero|empecemos de cero|reiniciar el perfilamiento)\b/.test(normalized)
      && !/\bno quiero\b/.test(normalized)){
      for(const field of Object.keys(updates))delete updates[field];question=null;continue;
    }
    const product=explicitProduct(text);
    if(product){
      updates.tipo_obligacion=product;
      // Requesting a new loan does not establish whether another housing loan exists.
      if(product!=='solicitud de credito nuevo')updates.obligacion_vivienda_activa='no';
    }
    else if(question==='rch_terminos'){Object.assign(updates,terms(text));}
    else if(question?.startsWith('pnnc_')){Object.assign(updates,pnncAnswer(text,question));}
    else if(question){const value=answer(text,question);if(value!==null){updates[question]=value;if(question==='rch_banco')updates.banco_entidad=value;}}
    // Campaign greetings can be template nodes without readable question text.
    // Only an unambiguous standalone entity is recovered in that situation.
    if(!question && /^(?:(?:(?:es |tengo )?(?:un |el |mi )?(?:credito hipotecario|credito de vivienda|leasing habitacional|hipotecario)\s+)?con (?:el )?(?:banco )?)?(?:bbva(?: colombia)?|bancolombia|davivienda|banco de bogota|banco bogota|banco de occidente|banco caja social|banco popular|banco agrario|av villas|fna|fondo nacional del ahorro|itau|credifamilia)[.!]*$/.test(normalized)){
      updates.rch_banco=text.trim();updates.banco_entidad=text.trim();
    }
    // A customer can correct a typo in a second consecutive message before the
    // assistant replies (for example "Ni", then "No"). Keep that question.
  }
  if(awaitingConfirmation)updates.pnnc_confirmacion_monto='pendiente';
  return Object.fromEntries(Object.entries(updates).filter(([field,value])=>String(fields[field]??'')!==value));
}
