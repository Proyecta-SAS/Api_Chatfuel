import test from 'node:test';
import assert from 'node:assert/strict';
import { synchronizeRejection, REJECTION_STAGE } from '../src/calendar/rejection.js';

function fixture(patch={}) {
  const deal={ID:'777',CATEGORY_ID:'370',STAGE_ID:'C370:NEW',CLOSED:'N',UF_CRM_1584616588730:'+573001234567',UF_CRM_1726241234:'',...patch};
  const writes=[];
  let booking=false,fail=false;
  const profile={clientCode:'CF-TEST',phone:'573001234567',data:{answers:{rch_banco:'BBVA'}}};
  const store={withLock:async(key,fn)=>fn(store),hasActiveAppointment:async()=>booking};
  const bitrix={call:async(method,params)=>{
    if(method==='crm.deal.get')return {...deal};
    assert.equal(method,'crm.deal.update');writes.push(params);
    if(fail)throw new Error('Synthetic outage');
    Object.assign(deal,params.fields);return true;
  }};
  return {profile,deal,writes,run:()=>synchronizeRejection({profile,registered:{id_negociacion:'777'},store,bitrix}),
    set booking(v){booking=v;},set fail(v){fail=v;}};
}

test('Chatfuel moves an excluded bank before completing the other questions, then deduplicates',async()=>{
  const f=fixture();assert.equal((await f.run()).status,'completed');assert.equal(f.deal.STAGE_ID,REJECTION_STAGE);
  assert.deepEqual(f.writes,[{id:'777',fields:{STAGE_ID:REJECTION_STAGE}}]);
  assert.equal((await f.run()).status,'completed');assert.equal(f.writes.length,1);
});

test('partial or ambiguous data never request a rejection',async()=>{
  for(const answers of [{},{rch_banco:'Bancolombia'},{rch_banco:'no es BBVA, es otro'},
    {rch_reportes_negativos:'no se'},{rch_tiempo_pagando:'entre 4 y 6 años'}]){
    const f=fixture();f.profile.data.answers=answers;
    assert.equal((await f.run()).status,'skipped');assert.equal(f.writes.length,0);
  }
});

test('each explicit disqualifier uses the same Chatfuel destination',async()=>{
  for(const answers of [{obligacion_vivienda_activa:'no'}, {rch_reportes_negativos:'si'},
    {rch_puede_aumentar_cuota:'no'},{rch_plazo_inicial:'20 años',rch_tiempo_pagando:'15 años'}]){
    const f=fixture();f.profile.data.answers=answers;
    assert.equal((await f.run()).status,'completed');assert.equal(f.deal.STAGE_ID,REJECTION_STAGE);
  }
});

test('appointments, foreign channels, changed stages and mismatched phone numbers are protected',async()=>{
  for(const patch of [{STAGE_ID:'C370:PREPARATION'},{STAGE_ID:'C370:EXECUTING'},
    {STAGE_ID:'C370:WON'},{CLOSED:'Y'},{UF_CRM_1726241234:'2026-11-10T10:00:00-05:00'},
    {UF_CRM_1584616588730:'573009999999'},{UF_CRM_1584616588730:''}]){
    const f=fixture(patch);assert.equal((await f.run()).status,'skipped');assert.equal(f.writes.length,0);
  }
  const booked=fixture();booked.booking=true;assert.equal((await booked.run()).reason,'BOOKING_EXISTS');
  const wrong=fixture({CATEGORY_ID:'97'});await assert.rejects(wrong.run(),/INVALID_REJECTION_DEAL/);assert.equal(wrong.writes.length,0);
});

test('a failed stage write can be retried without any booking or message operation',async()=>{
  const f=fixture();f.fail=true;await assert.rejects(f.run(),/Synthetic outage/);
  assert.equal(f.deal.STAGE_ID,'C370:NEW');f.fail=false;assert.equal((await f.run()).status,'completed');
});

const corrected={rch_banco:'AV Villas',rch_reportes_negativos:'no',rch_puede_aumentar_cuota:'si',rch_plazo_inicial:'15 años',rch_tiempo_pagando:'20 meses',obligacion_vivienda_activa:'si'};
test('a corrected eligible profile restores only its own automatic rejection',async()=>{
  const f=fixture();f.profile.data.rejectionSync=await f.run();
  f.profile.data.answers=corrected;
  assert.equal((await f.run()).status,'restored');assert.equal(f.deal.STAGE_ID,'C370:NEW');
  assert.equal(f.writes.length,2);
});
test('a profile correction preserves manual rejections, changed stages and appointments',async()=>{
  for(const patch of [{},{STAGE_ID:'C370:EXECUTING'},{UF_CRM_1726241234:'2026-11-20T10:00:00-05:00'}]){
    const f=fixture({STAGE_ID:REJECTION_STAGE,...patch});f.profile.data.answers=corrected;
    f.profile.data.rejectionSync={status:'completed',dealId:'777',stageId:REJECTION_STAGE,
      changedByAutomation:Boolean(Object.keys(patch).length)};
    assert.equal((await f.run()).status,'skipped');assert.equal(f.writes.length,0);
  }
});

test('V1.2.3: CHATFUEL PNNC, Gestión Setter Chatfuel y PROSPECTO REDES SOCIALES RCH pasan a su NO APLICA',async()=>{
  for(const [stage,category,target] of [['C370:UC_BWGFWH','370',REJECTION_STAGE],['C370:UC_31XNVN','370',REJECTION_STAGE],['C8:14','8','C8:23']]){
    const f=fixture({STAGE_ID:stage,CATEGORY_ID:category});
    const result=await f.run();
    assert.equal(result.status,'completed');assert.equal(result.fromStageId,stage);
    assert.equal(f.deal.STAGE_ID,target);assert.deepEqual(f.writes,[{id:'777',fields:{STAGE_ID:target}}]);
    assert.equal((await f.run()).status,'completed');assert.equal(f.writes.length,1);
  }
});

test('V1.2.3: etapas con una persona trabajando o del embudo comercial que no son prospecto no se tocan',async()=>{
  for(const [stage,category] of [['C8:UC_EC3SQ6','8'],['C8:NEW','8'],['C370:UC_5SIYRO','370'],['C370:UC_P93ITE','370']]){
    const f=fixture({STAGE_ID:stage,CATEGORY_ID:category});
    assert.equal((await f.run()).reason,'DEAL_STAGE_CHANGED');assert.equal(f.writes.length,0);
  }
});

test('V1.2.3: una corrección devuelve el lead a la etapa de donde salió',async()=>{
  for(const [stage,category] of [['C370:UC_BWGFWH','370'],['C8:14','8']]){
    const f=fixture({STAGE_ID:stage,CATEGORY_ID:category});
    f.profile.data.rejectionSync=await f.run();
    f.profile.data.answers=corrected;
    const result=await f.run();
    assert.equal(result.status,'restored');assert.equal(f.deal.STAGE_ID,stage);assert.equal(result.stageId,stage);
  }
});
