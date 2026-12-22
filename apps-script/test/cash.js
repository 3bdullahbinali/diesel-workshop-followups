'use strict';
// Local integration tests. Synthetic records only. Run with node apps-script/test/cash.js.
process.env.TZ = 'Asia/Dubai';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {book, Sheet, api} = require('./harness.js');
require('../../procurement-materials.js');
const {cashHeaders, movementHeaders, inputHeaders} = globalThis.WorkshopMaterials;
const post = body => JSON.parse(api.doPost({postData:{contents:JSON.stringify(body)}}).getContent());
const date = '2026-12-22';
const at = d => new Date(d + 'T08:00:00Z');
const id = 'petty-smrf-2026-901', ref = 'SMRF-901 (2026)';
const buy = {kind:'buy', line:'4', ref:'TEST-001', supplier:'Demo Shop', paid:150.25, received:10};
const use = {kind:'use', line:'4', ref:'JOB-1', equipment:'DEMO-01', used:3};
const step = (name, extra={}) => ({kind:'step', step:name, ref:'DOC-'+name, ...extra});
const advance = {kind:'advance', ref:'TEST-CASH', recipient:'موظف الورشة', amount:1000};

// Model formula results only. Writes to these cells fail immediately.
class Ledger extends Sheet {
  constructor() {
    super('حركة النثريات',916202620);
    this.getRange(5,1,1,13).setValues([movementHeaders]);
  }
  getLastRow() { return 40; }
  getMaxRows() { return 40; }
  formula(r,c) {
    if (r<6) return '';
    if (c===10) return '=IF(A'+r+'="","","Demo item")';
    if (c===12) return '=IF(A'+r+'="","","موثّق")';
    return '';
  }
  set(r,c,v) {
    assert.ok(r<6 || (c!==10 && c!==12), 'Never overwrite movement formula at row '+r+', column '+c);
    super.set(r,c,v);
  }
  cell(r,c) {
    if (r>=6 && super.cell(r,1)) {
      if (c===10) return super.cell(r,2) ? 'Demo item' : 'استلام عهدة';
      if (c===12) return 'موثّق';
    }
    return super.cell(r,c);
  }
}
function fixture(t,{historical=true,pendingHead=false}={}) {
  t.mock.timers.enable({apis:['Date'],now:at(date).valueOf()});
  book.sheets = [];
  const main = new Sheet('المتابعات',api.CONFIG.mainSheetId);
  const refs = new Sheet('المراجع والسجل',api.CONFIG.sourceSheetId);
  const materials = new Sheet('مواد النثريات',916202619);
  const moves = new Ledger();
  const stage = historical ? 'قيد التنفيذ' : pendingHead ? 'بانتظار الموافقات' : 'قيد الإعداد';
  main.appendRow([...api.HEADERS,'المجال','الإجراء عند','العائق','نوع المعاملة','مرحلة المعاملة',...inputHeaders]);
  main.appendRow([id,ref+' — قطع تجريبية','متوسطة',stage,'متابعة','ورشة الديزل',at('2026-12-01'),'',
    1000,'','حالة سابقة','ورشة الديزل','طلبات تحتاج إجراء','','01/12/2026 12:00:00',
    'TEST','احتفظ بهذه الملاحظة','unregistered',stage,'','','مسجلة','','المشتريات والموازنة','عند الفريق','',
    'النثريات',historical?'التنفيذ والصرف':pendingHead?'الموافقة':'الإعداد','','','','']);
  main.appendRow(['other','Ordinary procurement']);
  refs.appendRow([...api.SOURCE_HEADERS,'خطوة النثريات','مرجع الفاتورة','المبلغ المُرجع (د.إ)']);
  materials.getRange(5,1,1,18).setValues([cashHeaders]);
  for (const n of [1,4]) materials.appendRow([ref,n,'Test part '+n,'Test pumps',10,
    '','','',10,'عدد','','',main.cell(2,28),'غير متوفر','',at('2026-11-26'),id,'']);
  if (historical) {
    refs.appendRow([id,'مرجع',at('2026-12-01'),'FW: Petty cash approval, required '+ref+' AUTO',
      'أكد موظف الورشة استلام 1,000 درهم نقداً في اليوم نفسه مقابل SMRF-901.','receiptEmail']);
    moves.getRange(6,1,1,9).setValues([[ref,'',at('2026-12-01'),'','','','TEST-HISTORY','','ورشة الديزل']]);
    moves.set(6,11,'أكد موظف الورشة استلام العهدة نقداً.');
    moves.set(6,13,1000);
  } else if (pendingHead) {
    refs.appendRow([id,'مرجع',at('2026-12-21'),'RE: Petty cash approval, required '+ref+' AUTO',
      'تم توقيع المهندس ورفع الطلب إلى رئيس القسم.','need,form,store,engineer']);
  }
  book.sheets.push(main, refs, materials, moves);
  api.setup();
  const username='test_editor', password=Utilities.getUuid();
  api.addUser(username,'Test User','editor',password);
  const {token} = post({action:'login',username,password});
  assert.ok(token);
  const audit = book.getSheetByName(api.CONFIG.auditSheet);
  const snapshot = () => JSON.stringify([main,refs,materials,moves,audit].map(s=>s.getDataRange().getValues()));
  const read = () => post({action:'cash-state',token,id});
  const get = () => {
    const result=read();
    assert.equal(result.ok,true,result.error);
    return result.state;
  };
  let state = get();
  function run(entry,overrides={}) {
    return post({action:'cash-save',token,id,entry:{version:state.version,date,...entry},...overrides});
  }
  function save(entry) {
    const before = state.version;
    const result = run(entry);
    assert.equal(result.ok,true,result.error);
    state=result.state;
    assert.ok(state.version);
    assert.notEqual(state.version,before);
    return state;
  }
  function reject(entry,overrides) {
    const original = snapshot();
    const response = run(entry,overrides);
    assert.equal(response.ok,false,'Should reject '+JSON.stringify(entry));
    assert.ok(response.error);
    assert.equal(snapshot(),original,'Invalid entry must not change the business record');
  }
  return {token,get,save,reject,reload(){state=get();},main,refs,moves,materials,audit,snapshot};
}

test('Only an authenticated editor can record a movement against a cash request', t=>{
  const {token,reject}=fixture(t);
  assert.equal(post({action:'cash-state',id}).ok,false);
  assert.equal(post({action:'cash-state',id:'other',token}).ok,false);
  reject(buy,{id:'other'});
  reject(buy,{token:''});
  post({action:'logout',token});
  reject(buy);
});

test('Historical advance is read once. New movements keep unrelated rows and formulas intact', t=>{
  const {get,save,reject,moves,main,materials,refs,audit}=fixture(t);
  const start=get();
  assert.equal(start.ref,ref);
  assert.equal(start.amount,1000);
  assert.equal(start.advance,1000);
  assert.equal(start.spent,0);
  assert.ok(start.canTrade);
  const original=JSON.stringify([moves.rows[5],materials.rows,main.rows[2],refs.rows[1]]);
  moves.set(7,11,'ملاحظة يدوية');
  reject(advance);
  const next=save(buy);
  assert.equal(next.spent,150.25);
  assert.equal(next.advance,1000);
  assert.equal(moves.cell(7,11),'ملاحظة يدوية');
  assert.equal(moves.cell(8,1),ref);
  assert.equal(String(moves.cell(8,2)),'4');
  assert.equal(moves.cell(8,4),150.25);
  assert.equal(moves.cell(8,5),10);
  assert.equal(moves.cell(8,7),buy.ref);
  assert.equal(moves.cell(8,8),buy.supplier);
  assert.equal(moves.cell(8,13),'');
  assert.equal(JSON.stringify([moves.rows[5],materials.rows,main.rows[2],refs.rows[1]]),original);
  assert.equal(main.getLastRow(),3);
  assert.equal(main.cell(2,9),1000);
  assert.equal(main.cell(2,21),'');
  assert.equal(main.cell(2,27),'النثريات');
  assert.equal(audit.getLastRow(),2);
  assert.ok(audit.rows[1][1].includes('test_editor'));
  assert.equal(audit.rows[1][3],id);
});

test('Payment only once, split consumption across two equipment numbers, no negative inventory', t=>{
  const {save,get,reject,moves}=fixture(t);
  reject(use);
  const s=save(buy);
  reject(buy);
  reject({...use,version:'obsolete'});
  reject({...use,equipment:''});
  reject({...use,used:11});
  save(use);
  reject({...use,version:s.version,ref:'JOB-2'});
  reject(use);
  save({...use,ref:'JOB-2',equipment:'DEMO-02',used:2});
  const end=get(), line=end.lines.find(l=>l.id==='4');
  assert.deepEqual([line.paid,line.received,line.used],[150.25,10,5]);
  assert.equal(end.spent,150.25);
  assert.equal(end.advance,1000);
  assert.deepEqual(moves.getRange(8,4,2,3).getValues(),[['','',3],['','',2]]);
  assert.deepEqual(moves.getRange(8,9,2,1).getValues(),[['DEMO-01'],['DEMO-02']]);
  reject({...use,ref:'JOB-3',used:6});
});

test('Validation rejects invalid dates, formulas, unknown lines, overpayment and missing evidence', t=>{
  const {reject}=fixture(t);
  for (const patch of [
    {date:'2026-12-20'},{date:'2026-12-23'},{date:'2026-02-30'},{line:'99'},
    {ref:''},{supplier:''},{paid:1000.01},{paid:-1},{received:-1},{paid:0,received:0},
    {line:'',received:1},{ref:'=1+1'},{ref:'X'.repeat(121)},{note:'Y'.repeat(241)}
  ]) reject({...buy,...patch});
  reject(step('finalEmail'));
  reject(step('settled'));
  reject(step('invStore',{invoice:buy.ref}));
});

test('Unallocated total and subsequent quantity only do not count a payment twice', t=>{
  const {save,reject,get}=fixture(t);
  save({...buy,line:'',received:undefined});
  reject(buy);
  save({...buy,paid:undefined});
  const s=get();
  assert.equal(s.spent,150.25);
  assert.equal(s.lines.find(l=>l.id==='4').received,10);
  assert.equal(Number(s.lines.find(l=>l.id==='4').paid),0);
});

test('One invoice with two priced lines is signed only once, with no extra total', t=>{
  const {save,reject,get}=fixture(t);
  save(buy);
  save({...buy,line:'1',paid:5.1,received:1});
  reject({...buy,line:'',received:undefined,paid:155.35});
  const s=get();
  assert.equal(s.invoices.length,1);
  assert.equal(s.spent,155.35);
  assert.equal(s.lines.find(l=>l.id==='1').paid,5.1);
});

test('Ordered approvals, single cash receipt and confirmation email before shopping', t=>{
  const {get,save,reject,moves}=fixture(t,{historical:false});
  assert.equal(get().advance,0);
  reject(advance);
  reject(step('director'));
  reject(buy);
  for (const name of ['need','form','store','engineer','head','director']) {
    assert.ok(get().next.includes(name),name);
    save(step(name));
    reject(step(name));
  }
  save(advance);
  reject(advance);
  assert.equal(moves.cell(6,13),1000);
  for (const c of [2,4,5,6]) assert.equal(moves.cell(6,c),'');
  assert.ok(moves.cell(6,11).includes(advance.recipient));
  reject(buy);
  save(step('receiptEmail'));
  assert.equal(save(buy).spent,150.25);
});

test('Closing needs supplier signatures, stamp, balanced returns, email and independent confirmation', t=>{
  const {save,reject,get}=fixture(t);
  save(buy);
  const invoice=buy.ref;
  reject(step('stamp',{invoice}));
  for (const name of ['invStore','invEngineer','invHead','invDirector','stamp']) {
    assert.ok(get().invoices[0].next.includes(name),name);
    save(step(name,{invoice}));
    reject(step(name,{invoice}));
  }
  reject(step('finalEmail'));
  reject(step('refund',{amount:849.76}));
  const refunded=save(step('refund',{amount:849.75}));
  assert.equal(refunded.returned,849.75);
  assert.equal(refunded.spent,150.25);
  reject(step('settled'));
  save(step('finalEmail'));
  const done=save(step('settled'));
  assert.ok(done.closed);
  assert.ok(done.canUse);
  reject(step('settled'));
  reject({...buy,ref:'NEW-DOC',line:'1'});
  save(use);
  const s=get();
  assert.ok(s.closed);
  assert.equal(s.spent,150.25);
  assert.equal(s.returned,849.75);
  assert.equal(s.lines.find(l=>l.id==='4').used,3);
});

test('Same SMRF number in a different year is isolated and manual edits invalidate the open form', t=>{
  const {get,reject,moves}=fixture(t);
  moves.getRange(9,1,1,9).setValues([['SMRF-901 (2025)',4,at(date),500,3,'','OTHER-YEAR','Test shop','']]);
  assert.equal(get().spent,0);
  moves.getRange(10,1,1,9).setValues([[ref,4,at(date),11.5,1,'','MANUAL','Test shop','']]);
  assert.equal(get().spent,11.5);
  reject({...buy,received:1,paid:2});
  assert.equal(get().spent,11.5);
});

test('A rejected sheet write rolls back this action only', t=>{
  const {get,reject,audit}=fixture(t);
  const fail=()=>{throw new Error('Simulated audit failure');};
  audit.appendRow=fail;
  audit.set=fail;
  reject(buy);
  assert.equal(get().spent,0);
  assert.equal(get().advance,1000);
});

test('Existing combined approval evidence resumes at head without copying or skipping decisions', t=>{
  const {get,save,reject,refs}=fixture(t,{historical:false,pendingHead:true});
  assert.deepEqual(get().next,['head']);
  const evidence=refs.rows[1].slice();
  for (const name of ['need','form','store','engineer','director']) reject(step(name));
  reject(advance);
  assert.deepEqual(save(step('head')).next,['director']);
  reject(step('head'));
  assert.deepEqual(save(step('director')).next,['advance']);
  assert.deepEqual(refs.rows[1],evidence);
  assert.equal(refs.getLastRow(),4);
});

test('Generic update and delete cannot bypass the cash ledger, even as an administrator', t=>{
  const {snapshot}=fixture(t);
  const username='test_admin', password=Utilities.getUuid();
  api.addUser(username,'Test administrator','admin',password);
  const {token}=post({action:'login',username,password});
  assert.ok(token);
  const before=snapshot();
  const item={title:'Edited title',priority:'medium',stage:'completed',group:'purchase-action',
    action:'New action',owner:'Test user',informationDate:date};
  assert.equal(post({action:'update',id,token,item,expectedUpdatedAt:null}).ok,false);
  assert.equal(post({action:'delete',id,token,expectedUpdatedAt:null}).ok,false);
  assert.equal(snapshot(),before);
});

test('The permissions come from the server, not a user-selected account or role', t=>{
  const {get}=fixture(t);
  const u='other_editor', pw=Utilities.getUuid();
  api.addUser(u,'Other Editor','editor',pw);
  const login=post({action:'login',username:u,password:pw});
  assert.equal(login.features.cashEditor,false);
  assert.equal(post({action:'cash-state',token:login.token,id}).ok,false);
  assert.equal(post({action:'cash-save',token:login.token,id,role:'admin',entry:{...buy,version:get().version,date}}).ok,false);
  assert.equal(get().spent,0);
});

test('Current-day entries satisfy TODAY(), service completion requires an asset, usage cannot predate stock', t=>{
  const {moves,materials,save,reject,reload}=fixture(t);
  materials.set(6,10,'خدمة');
  reload();
  const service={...buy,line:'1',ref:'S-1',received:1};
  reject(service);
  save({...service,equipment:'DEMO-02'});
  reject({...use,line:'1',used:1});
  save(buy);
  assert.equal(moves.cell(7,3).toISOString(),'2026-12-21T20:00:00.000Z');
  reject({...use,date:'2026-12-21'});
});
