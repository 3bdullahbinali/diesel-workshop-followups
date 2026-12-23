'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const M=require('../pump-finder-model');
const row=(width,values)=>Object.assign(new Array(width).fill(''),values);
const fleet=(extra={})=>row(17,{0:'OWN-0001',1:'مملوكة',2:'SY/6-74',3:'6 بوصة',4:'Test make',5:'SER-0001',6:'EQ-0042',8:'متوفرة',9:'SEC-1',10:'Site A',13:'2026-10-26',14:'Historical register',15:'مرجع غير متحقق',...extra});
const field=(extra={})=>row(18,{0:'FIELD-1',1:'SEC-2',2:'OWN-0001',3:'SY 6-74',4:'6 بوصة',5:'مملوكة',6:'بالموقع',7:'متوفرة',8:'Site B',11:'2026-12-10',14:'Field report',...extra});
const job=(extra={})=>row(19,{0:'WORK-1',1:'SY 6-74',2:'مضخة ديزل',3:'SEC-2',4:'Workshop',5:'Reported repair',7:'مكتمل',8:'جاهزة',9:'2026-12-20',11:'غير مؤكد',16:'2026-12-21',17:'Workshop report',...extra});
const build=(units=[fleet()],fields=[],jobs=[])=>M.build({fleet:units,field:fields,workshop:jobs});
const owned=records=>records.find(u=>u.id==='OWN-0001');
const response=(kind,rows,width=M.specs[kind].headers.length)=>({status:'ok',table:{cols:M.specs[kind].headers.slice(0,width).map(label=>({label})),rows:rows.map(values=>({c:values.map(v=>({v}))}))}});

// Punctuation and Arabic digits are formatting differences, not invented aliases.
assert.equal(M.key(' sy / ٦ - ٧٤ '),M.key('SY6-74'));
assert.equal(M.key('SY۶/۷۴'),M.key('SY6-74'));
assert.notEqual(M.key('P6719996327'),M.key('6719996327'));
assert.notEqual(M.key('SMDD 6-74'),M.key('SY6-74'));
assert.notEqual(M.key('ACT12-07#2025'),M.key('ACT12-7'));
assert.equal(M.strong('15'),false);
assert.equal(M.strong('1-----'),false);
assert.equal(M.strong('6719996327'),true);
assert.equal(M.date('Date(2026,11,21)'),'2026-12-21');
assert.equal(M.date('٢١/١٢/٢٠٢٦'),'2026-12-21');
assert.equal(M.date('2026-02-30'),'');
assert.equal(M.date(''),'');

// Existing 13-column ledgers and new optional provenance columns both work.
assert.equal(M.parse('fleet',response('fleet',[fleet().slice(0,13)],13))[0].values[13],'');
assert.equal(M.parse('fleet',response('fleet',[fleet()]))[0].values[13],'2026-10-26');
assert.deepEqual(M.parse('fleet',response('fleet',[fleet(),[],fleet({0:'OWN-0002'})])).map(r=>r.row),[2,4]);
const bad=response('fleet',[fleet()]);bad.table.cols[10].label='Changed location column';
assert.throws(()=>M.parse('fleet',bad));

let records=build(),u=owned(records);
assert.equal(M.search(records,'SY ٦-٧٤')[0].id,u.id);
assert.equal(M.search(records,'6-74')[0].id,u.id);
assert.equal(M.search(records,'SER 0001')[0].id,u.id);
assert.equal(M.search(records,'OWN/0001')[0].id,u.id);
assert.equal(M.search(records,'EQ0042')[0].id,u.id);
assert.equal(u.latest.state,'متوفرة');
assert.equal(u.latest.date,'2026-10-26');
assert.equal(u.latest.verified,'');
assert.equal(u.verified,'');
assert.equal(u.latest.confidence,'مرجع غير متحقق');

// Only an explicit matching reference permits a differently written identity.
records=build([fleet({2:'ACT 12-7'})],[field({2:'OWN-0001',3:'ACT12-07#2025'})]);
assert.equal(records.length,1);
assert.equal(M.search(records,'ACT12-07#2025')[0].id,'OWN-0001');
records=build([fleet({2:'ACT 12-7'})],[field({2:'',3:'ACT12-07#2025'})]);
assert.equal(records.length,2);
records=build([fleet({15:'مطابقة هوية تحتاج تأكيد'})],[field({3:'SMDD 6-74'})]);
assert.ok(owned(records).warnings.includes('identity-unconfirmed'));

// Conflicting strong identifiers remain separate and never overwrite either unit.
records=build([fleet(),fleet({0:'OWN-0002',2:'SY6-75',5:'SER-0002',6:'EQ-0043'})],[field({2:'OWN-0001',3:'SY6-75'})]);
assert.equal(records.length,3);
assert.equal(owned(records).latest.location,'Site A');
assert.ok(records.find(r=>r.origin==='field').warnings.includes('ambiguous-identity'));
records=build([],[field({0:'F1',2:'',3:'15'}),field({0:'F2',2:'',3:'15',1:'SEC-3'})]);
assert.equal(records.length,2);
assert.ok(records.every(r=>r.warnings.includes('incomplete-identity')));
records=build([fleet({0:'RENT-1',1:'إيجار',2:'P6719996327',5:'',6:''}),fleet({0:'RENT-2',1:'إيجار',2:'6719996327',5:'',6:''})]);
assert.equal(records.length,2);
assert.equal(M.search(records,'6719996327')[0].id,'RENT-2');
assert.equal(M.search(records,'P6719996327')[0].id,'RENT-1');

// Plans and undated reports cannot assert a new actual location or readiness.
records=build([fleet()],[field({6:'مخطط',7:'جاهزة',11:'2026-12-22'})]);u=owned(records);
assert.equal(u.latest.location,'Site A');
assert.equal(u.latest.state,'متوفرة');
assert.equal(u.plans.length,1);
assert.ok(u.warnings.includes('planned-move'));
u=build([],[field({2:'',3:'TEST-99',6:'مخطط',11:''})])[0];
assert.equal(u.latest,null);assert.ok(u.warnings.includes('planned-only'));
u=owned(build([fleet()],[field({11:''})]));
assert.equal(u.latest.location,'Site A');assert.ok(u.warnings.includes('undated-observation'));
u=owned(build([fleet({13:''})]));
assert.equal(u.latest.date,'');assert.ok(u.warnings.includes('undated'));
u=owned(build([fleet()],[field()]));
assert.equal(u.latest.location,'Site B');assert.equal(u.latest.date,'2026-12-10');assert.equal(u.latest.verified,'');
u=owned(build([fleet()],[field({11:'2026-09-01'})]));
assert.equal(u.latest.location,'Site A');

// Workshop dates take precedence; completing a repair does not confirm handover.
u=owned(build([fleet()],[field()],[job()]));
assert.equal(u.latest.location,'Workshop');assert.equal(u.latest.date,'2026-12-21');
assert.equal(u.latest.state,'جاهزة');assert.ok(u.warnings.includes('handover-pending'));
assert.equal(u.latest.verified,'');
u=owned(build([fleet()],[field({11:'2026-12-22'})],[job()]));
assert.equal(u.latest.location,'Site B');
u=owned(build([fleet()],[field()],[job({11:'تم التسليم',12:'2026-12-21',13:'Recorded recipient'})]));
assert.equal(u.latest.location,'');assert.ok(u.warnings.includes('destination-pending'));
u=owned(build([fleet()],[field({11:'2026-12-21'})],[job({11:'تم التسليم',12:'2026-12-21',13:'Recorded recipient'})]));
assert.equal(u.latest.location,'Site B');
u=owned(build([fleet()],[],[job({16:'',10:'2026-12-22'})]));
assert.equal(u.latest.date,'2026-12-22');
u=owned(build([fleet()],[],[job({16:'',11:'تم التسليم',12:'2026-12-23',13:'Recorded recipient'})]));
assert.equal(u.latest.date,'2026-12-23');
u=owned(build([fleet()],[field({11:'2026-12-22'})],[job({11:'تم التسليم',12:'2026-12-23',13:'Recorded recipient'})]));
assert.equal(u.latest.location,'');assert.equal(u.latest.date,'2026-12-23');assert.equal(u.latest.reportDate,'2026-12-21');
u=owned(build([fleet({13:'2026-12-21',10:'Workshop'})],[],[job({11:'تم التسليم',12:'2026-12-21',13:'Recorded recipient'})]));
assert.equal(u.latest.location,'');assert.ok(u.warnings.includes('destination-pending'));

// A recorded departure invalidates the old site until a receiving report exists.
u=owned(build([fleet()],[field({6:'منقولة'})]));
assert.equal(u.latest.location,'');assert.ok(u.warnings.includes('departure-pending'));
u=owned(build([fleet()],[field({6:'منقولة'}),field({0:'F2',11:'2026-12-11',8:'Site C'})]));
assert.equal(u.latest.location,'Site C');

// Same-day field conflicts are visible; a later dated workshop report resolves
// that field chronology, while explicit unresolved ledger caveats remain visible.
const conflicting=[field(),field({0:'F2',1:'SEC-3',8:'Site C'})];
u=owned(build([fleet()],conflicting));
assert.ok(u.warnings.includes('location-conflict'));assert.equal(u.alternatives.length,2);
u=owned(build([fleet()],conflicting,[job()]));
assert.equal(u.latest.location,'Workshop');assert.ok(!u.warnings.includes('location-conflict'));
u=owned(build([fleet({15:'تعارض يحتاج تأكيد',16:'Unresolved identity across sources'})],[field()]));
assert.ok(u.warnings.includes('source-conflict'));
assert.equal(u.observations[0].notes,'Unresolved identity across sources');
records=build([],[],[job({1:'WPP-02',2:'مضخة مياه'}),job({0:'GEN-1',1:'GEN-75',2:'مولد'})]);
assert.equal(records.length,1);assert.equal(records[0].size,'');
assert.equal(M.safeUrl('javascript:alert(1)'),'');
assert.equal(M.safeUrl('https://www.google.com/maps?q=1,2'),'https://www.google.com/maps?q=1,2');

// Display only explicit Google Maps point coordinates, retaining source precision.
assert.deepEqual(M.coordinates('https://www.google.com/maps?q=25.306454,55.449928'),{latitude:25.306454,longitude:55.449928,text:'25.306454, 55.449928'});
assert.equal(M.coordinates('https://maps.google.com/?q=25.3200000%2C55.4293333').text,'25.3200000, 55.4293333');
assert.equal(M.coordinates('https://www.google.com/maps/search/?api=1&query=-25.306454%2C%20-55.449928').text,'-25.306454, -55.449928');
assert.equal(M.coordinates('https://www.google.com/maps/dir/?api=1&origin=1,2&destination=25.30,55.40').text,'25.30, 55.40');
assert.equal(M.coordinates('https://www.google.com/maps/place/Point/@1,2,12z/data=!4m6!3m5!8m2!3d25.30!4d55.40!16sX').text,'25.30, 55.40');
assert.equal(M.coordinates('https://www.google.com/maps?data=%213d25.30%214d55.40').text,'25.30, 55.40');
assert.equal(M.coordinates('https://www.google.com/maps?q=90,-180').text,'90, -180');
assert.equal(M.coordinates('https://www.google.com/maps?q=0,0').text,'0, 0');
for(const url of [
  '', '25.306454,55.449928', 'javascript:alert(1)',
  'https://www.google.com/maps?q=91,55', 'https://www.google.com/maps?q=25,-181',
  'https://www.google.com/maps?q=NaN,55', 'https://www.google.com/maps?q=25,Infinity',
  'https://www.google.com/maps?q=2.5e1,55', 'https://www.google.com/maps?q=25,55,12',
  'https://www.google.com/maps?q=Site+25,55', 'https://www.google.com/maps/@25.3,55.4,15z',
  'https://www.google.com/maps?ll=25.3,55.4', 'https://www.google.com/maps?center=25.3,55.4',
  'https://www.google.com/maps/dir/?origin=25.3,55.4',
  'https://maps.app.goo.gl/example', 'https://maps.app.goo.gl/example?q=25.3,55.4',
  'https://example.com/maps?q=25.3,55.4', 'https://www.google.com.evil.example/maps?q=25.3,55.4',
  'https://www.google.com/search?q=25.3,55.4', 'https://user@example.com/maps?q=25.3,55.4',
  'https://www.google.com/maps?q=https://example.com/!3d25.3!4d55.4',
  'https://www.google.com/maps?q=25.3,55.4&q=25.4,55.5',
  'https://www.google.com/maps/place/Point/data=!3d25.3!4d55.4!3d25.4!4d55.5',
  'https://www.google.com/maps?q=25.3,55.4&data=!3d25.4!4d55.5'
])assert.equal(M.coordinates(url),null,url);
assert.equal(M.mapDetails({map:'https://maps.app.goo.gl/example'}).status,'link-only');
assert.equal(M.mapDetails({map:''}).status,'missing');
assert.equal(M.mapDetails({map:'https://www.google.com/maps?q=25.3,55.4'},['location-conflict']).status,'conflict');
assert.equal(M.mapDetails({map:'https://www.google.com/maps?q=25.3,55.4'},['location-conflict']).coordinates,null);
assert.equal(M.mapDetails({map:'https://www.google.com/maps?q=25.3,55.4'},['location-conflict']).url,'');
u=owned(build([fleet({11:'https://www.google.com/maps?q=25.3,55.4'})],[],[job()]));
assert.equal(u.latest.kind,'workshop');
assert.equal(M.mapDetails(u.latest,u.warnings).status,'missing');
assert.equal(M.mapDetails(u.observations.find(o=>o.kind==='fleet')).status,'coordinates');

// The same component is reachable on all three current pages, after its reader.
for(const file of ['index.html','readiness.html','rain.html']){
  const html=fs.readFileSync(path.join(__dirname,'..',file),'utf8');
  assert.equal((html.match(/id="pump-finder"/g)||[]).length,1,file);
  assert.ok(html.indexOf('sheets.js')<html.indexOf('pump-finder-model.js'),file);
  assert.ok(html.indexOf('pump-finder-model.js')<html.indexOf('pump-finder.js'),file);
  assert.ok(html.includes('pump-finder.css'),file);
}
console.log('Pump finder: identifiers, Arabic digits, 13/17-column compatibility, dated provenance, plans, handover, departures, conflicts, explicit coordinates and page integration passed.');
