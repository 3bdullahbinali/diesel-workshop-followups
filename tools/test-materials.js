'use strict';
// Run with node tools/test-materials.js. All records are synthetic and local.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const site = {WorkshopI18n:{locale:'en-GB', t:String}};
for (const name of ['procurement-model','purchase-orders','procurement-materials','procurement-table']) {
  const source = fs.readFileSync(path.join(__dirname,'..',name+'.js'),'utf8');
  new Function('globalThis','window',source)(site,site);
}
const M = site.WorkshopMaterials, T = site.WorkshopPurchaseTable;
const row = cells => Object.assign([],cells);
const metrics = m => [m.count,m.value,m.received,m.spent];
const render = (items,...args) => T.render(items.map(item=>({item,meta:item.procurement})),...args);
const ref = 'SMRF-901 (2099)';
const lines = [12,35].map((qty,i)=>row({0:ref,1:i+1,2:'Valve <demo> & seal',4:qty,9:'EA',16:'cash'}));
const advance = row({0:ref,6:'TEST-A',11:'موثّق',12:80});
const payment = row({0:ref,1:1,3:12.35,6:'TEST-B',7:'Test & Co',11:'موثق'});
function cash(movements, materials=lines) {
  const item = {id:'cash',title:ref,procurement:{transactionType:'petty_cash',
    stage:'in_progress',amountAed:120,lpoNumber:'INVALID-ORDER'}};
  M.attach({items:[item]},[],[],materials,movements);
  return item;
}

test('Cash uses line counts and keeps requested, received and spent amounts separate',()=>{
  assert.deepEqual(metrics(M.summary(cash([advance]))),[2,120,80,0]);
  const second = row({...payment,1:2,3:0.15});
  const old = row({...payment,0:'SMRF-901 (2098)',3:99});
  const item = cash([advance,payment,second,old]);
  assert.deepEqual(metrics(M.summary(item)),[2,120,80,12.5]);
  assert.equal(M.summary(item).settlement,'بانتظار التسوية');
  assert.ok(M.search(item).includes('Valve <demo> & seal'));
});

test('Missing tabs leave amounts unknown. Duplicate and unaudited movements require review',()=>{
  for (const item of [cash(null),cash([advance],null)]) {
    const m = M.summary(item);
    assert.ok(m.unavailable);
    assert.equal(m.received,null);
    assert.equal(m.spent,null);
    assert.match(render([item]),/تعذرت قراءة سجل النثريات/);
  }
  const bad = row({...payment,3:500,6:'TEST-C',11:''});
  const m = M.summary(cash([advance,payment,payment,bad]));
  assert.deepEqual(metrics(m),[2,120,80,12.35]);
  assert.ok(m.review);
});

test('One request line split over two orders counts once. Partial receipts are not priced by quantity',()=>{
  const order = (amountAed,ordered,received)=>({amountAed,linesComplete:true,
    receiptState:received===ordered?'received':'partial_delivery',
    lines:[{itemCode:'TEST',unit:'EA',ordered,received}]});
  const orders = [order(30,5,5),order(45,7,2),{...order(999,20,20),state:'cancelled'}];
  const item = {id:'pr',procurement:{kind:'pr',prNumber:'TEST-PR',orders}};
  const refresh = (main=[])=>{
    M.attach({items:[item]},main,[['TEST-PR',10,'TEST','EA',12,1]],[],[]);
    return M.summary(item);
  };
  assert.deepEqual(metrics(refresh()),[1,75,null,null]);
  assert.equal(refresh().lines[0].received,7);
  assert.deepEqual(metrics(refresh([row({0:'pr',29:36,30:21})])),[1,75,36,21]);
  orders[1] = order(45,7,7);
  assert.deepEqual(metrics(refresh()),[1,75,75,null]);
});

test('Cash displays settlement and escaped material text without LPO or balance fields',()=>{
  const item = cash([advance,payment]);
  for (const html of [render([item]),T.details(item)]) {
    assert.match(html,/حالة التسوية/);
    assert.match(html,/Valve &lt;demo&gt; &amp; seal/);
    assert.doesNotMatch(html,/<demo>|LPO|INVALID-ORDER|المتبقي|الرصيد|balance/i);
  }
  assert.match(render([item]),/Test &amp; Co/);
});

test('Mixed list sorts amounts numerically, keeps unknowns last and totals documented values',()=>{
  const purchase = {id:'direct',title:'Demo',procurement:{transactionType:'direct',amountAed:9}};
  const unknown = {id:'contract',title:'Demo',procurement:{transactionType:'contract'}};
  M.attach({items:[purchase,unknown]},[row({0:'direct',28:3,29:6,30:1})],[],[],[]);
  const items = [unknown,cash([advance,payment]),purchase];
  const ids = (key,desc)=>Array.from(render(items,key,desc).matchAll(/data-pr-open="([^"]+)"/g),m=>m[1]);
  assert.deepEqual(ids('count',false),['cash','direct','contract']);
  for (const key of ['value','received','spent']) {
    assert.deepEqual(ids(key,false),['direct','cash','contract']);
    assert.deepEqual(ids(key,true),['cash','direct','contract']);
  }
  const html = render(items);
  assert.doesNotMatch(html,/المتبقي|الرصيد|balance|INVALID-ORDER/i);
  const totals = html.split('<table')[0];
  assert.deepEqual(Array.from(totals.matchAll(/<bdi[^>]*>([\d.]+)<\/bdi>/g),m=>Number(m[1])),[5,129,6,80,13.35]);
  assert.match(totals,/العهدة المستلمة/);
  assert.match(totals,/قيمة المواد المستلمة/);
  assert.match(totals,/جزئي/);
});

test('Entry requires an authorised session, a linked record and the new ledger endpoint',()=>{
  const item=cash([advance,payment]);
  assert.doesNotMatch(render([item]),/data-petty-open/);
  assert.match(render([item]),/pc-signin/);
  site.WorkshopAdmin={canEdit:()=>true,canCash:()=>false,cashReady:()=>false};
  assert.match(render([item]),/pc-wait/);
  site.WorkshopAdmin.cashReady=()=>true;
  assert.doesNotMatch(render([item]),/data-petty-open/);
  assert.match(T.details(item),/غير متاح لهذا الحساب/);
  site.WorkshopAdmin.canCash=()=>true;
  assert.match(render([item]),/data-petty-open="cash"/);
  assert.match(T.details(item),/data-petty-open="cash"/);
  assert.doesNotMatch(render([cash([],[])]),/data-petty-open/);
  delete site.WorkshopAdmin;
});

test('Translate the whole SMRF title before removing the reference from the subject',()=>{
  const item=cash([advance],[row({...lines[0],4:2,9:'مفتاح'})]);
  item.title=ref+' — مفاتيح';
  const old=site.WorkshopI18n.t;
  try {
    site.WorkshopI18n.language='en';
    site.WorkshopI18n.t=v=>v===item.title ? ref+' — Keys & spares' : v==='مفتاح' ? 'key' : v;
    const html=render([item]);
    assert.match(html,/>Keys &amp; spares<\/span>/);
    assert.match(html,/>2 keys<\/bdi>/);
    assert.equal(item.title,ref+' — مفاتيح');
  } finally {
    delete site.WorkshopI18n.language;
    site.WorkshopI18n.t=old;
  }
});
