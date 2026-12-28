'use strict';
const assert = require('node:assert/strict');
require('../inventory-model.js');
const M=globalThis.WorkshopInventory;
const code='12345678',order='4500000001',pr='10000001';
const sample={
  catalog:[[code,'قطع غيار','Example','Example','','عدد',code]],
  sap:[[code,'Example','ZSP','nos','1000',13,47,'A (10), B (3)',null,46123,'test']],
  orders:[[order,'test','استلام جزئي']],main:[['test','Example','استلام جزئي',pr]],
  lines:[[order,'1',code,'Example','NOS',12,5,7,46122,'']],
  assets:[['example','GEN-99','مولد']]
};
const move=(kind,q,time,doc,asset='',check='موثق')=>[code,order,kind,q,'مؤكد',asset,46120,time,doc,check];
const pending=[code,order,'صرف مخزني',1,'مطلوب','GENSET 99',46123,null,null,'بانتظار الصرف'];
const stock=move('جرد المتاح',8,46122,'C1','','جرد معتمد');
const out=move('صرف مخزني',3,46123,'S1','GENSET 99');
const direct=move('توريد مباشر',2,46124,'L1','GEN-99');
const receipt=move('استلام مخزني',4,46125,'W1');
const returned=move('مرتجع للمخزن',1,46126,'R1','GEN-99');
const item=(moves,more={})=>M.build({...sample,moves,...more}).items.get(code);
let s=item([pending]);
assert.deepEqual([s.sap,s.onOrder,s.ordered,s.received,s.due,s.pending,s.used,s.balance],[13,47,12,5,7,1,0,null]);
s=item([pending,stock,out,direct,receipt,returned]);
assert.deepEqual([s.balance,s.used,s.returned,s.due,s.equipment.length,s.equipment[0].asset,s.pending],[10,5,1,7,1,'GEN-99',1]);
assert.equal(item([out]).balance,null);
assert.equal(item([stock,out,out]).used,0);
assert.equal(item([stock,out,out]).balance,null);
assert.equal(item([stock,move('صرف مخزني',12,46123,'S2','GEN-99')]).balance,null);
assert.equal(item([stock,move('صرف مخزني',1,46120,'S3','GEN-99')]).balance,8);
assert.equal(item([stock,move('جرد المتاح',0,46128,'C2','','جرد معتمد')]).balance,0);
assert.equal(item([stock,direct]).balance,8);
assert.equal(item([stock],{failed:['moves']}).balance,null);
assert.equal(item([],{lines:[[order,1,code,'Example','NOS',12,'']]}).due,null);
assert.equal(item([],{orders:[[order,'test','ملغى']]}).due,null);
assert.equal(item([],{sap:[...sample.sap,...sample.sap]}).sap,null);
assert.equal(item([],{lines:[...sample.lines,[order,'2',code,'Example','L',4,0]]}).ordered,null);
const d=M.build({...sample,moves:[pending]});
for(const q of [order,pr,code,'GEN-99','GENSET 99'])assert.equal(M.filtered(d,'all',q).length,1);
assert.equal(M.filtered(d,'all','',{asset:'GEN-9'}).length,0);
assert.equal(M.filtered(d,'all','',{asset:'GEN-99'}).length,1);
assert.equal(M.filtered(d,'all','',{pr}).length,1);
assert.equal(M.filtered(d,'all','',{lpo:order}).length,1);
console.log('Inventory tests passed.');
