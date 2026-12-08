'use strict';
/** اختبارات قارئ الشيت: node tools/test-reader.js */
const fs = require('fs');
const path = require('path');
const sandbox = {};
new Function('globalThis', fs.readFileSync(path.join(__dirname, '..', 'sheets.js'), 'utf8'))(sandbox);
const S = sandbox.WorkshopSheets;
new Function('globalThis', fs.readFileSync(path.join(__dirname, '..', 'purchase-orders.js'), 'utf8'))(sandbox);
const O = sandbox.WorkshopOrders;
let failures = 0;
const check = (label, ok, detail = '') => {
  console.log((ok ? '✓ ' : '✗ ') + label + (ok ? '' : ' — ' + detail));
  if (!ok) failures++;
};
const snap = {schemaVersion:1, items:[], groups:[{id:'all',label:'جميع المتابعات'},{id:'coordination',label:'التنسيق والجاهزية'}],
  latestInformationDate:'2026-09-01', updatedAt:'2026-09-01T00:00:00.000Z', sync:{lastReviewAt:'2026-09-01T00:00:00.000Z'}};
const row = (over = {}) => {
  const r = new Array(26).fill('');
  r[0]='x1'; r[1]='بند'; r[2]='عالية'; r[3]='بانتظار المتابعة'; r[4]='إجراء'; r[5]='مسؤول';
  r[6]='2026-09-16'; r[12]='التنسيق والجاهزية'; r[14]='16/09/2026 10:00:00';
  return Object.assign(r, over);
};
const read = over => S.merge(snap, [row(over)], []).items[0];

// الأعمدة التشغيلية ليست أعمدة شراء — هذا ما حوّل كل بند إلى طلب شراء.
check('بند بأعمدة تشغيلية فقط ليس طلب شراء',
  !read({23:'الصيانة والفحص والدعم الفني', 24:'عند الفريق', 25:'عائق'}).procurement);
check('حقوله التشغيلية تُقرأ', (r => r.area==='maintenance' && r.actionAt==='team' && r.blocker==='عائق')
  (read({23:'الصيانة والفحص والدعم الفني', 24:'عند الفريق', 25:'عائق'})));
check('رقم PR يجعله طلب شراء', Boolean(read({7:'PR10012345'}).procurement));
check('نوع الطلب وحده يجعله طلب شراء', Boolean(read({17:'طلب شراء'}).procurement));
check('نوع فارغ مع رقم PR يُستنتج طلب شراء', read({7:'PR1'}).procurement.kind === 'pr');
check('نوع فارغ مع رقم LPO يُستنتج أمر توريد', read({20:'LPO-9'}).procurement.kind === 'lpo');
check('نوع فارغ بلا أرقام يُستنتج غير مرقم', read({8:'1200'}).procurement.kind === 'unregistered');
check('مرحلة شراء فارغة ترجع لحالة البند', read({7:'PR1'}).procurement.stage === 'coordination');
try { read({17:'نوع غريب'}); check('قيمة مجهولة تُرفض', false, 'لم تُرفض'); }
catch (error) { check('قيمة مجهولة تُرفض وتذكر البند', error.message.includes('في بند x1'), error.message); }
check('سطر محذوف لا يُعدّ مرجعاً', (() => {
  const result = S.merge({...snap, items:[{id:'gone', sources:[], history:[], procurement:null}]},
    [row()], [['gone','محذوف','2026-09-16','أحد','حُذف']]);
  return result.items.length === 1;
})());

// ورقة الأعمال: تُقرأ بالاسم، وقيمها العربية تتحول إلى مفاتيح.
const jobRow = (over = {}) => Object.assign(
  ['job-1','تصليح مضخة','نقدّمه لجهة','قسم الشبكات','الأعمال المطلوب إنجازها','قيد التنفيذ','م. سالم','2026-09-10','2026-09-20','x1','ملاحظة','16/09/2026 10:00:00'], over);
check('قراءة عمل كاملة', (j => j.id==='job-1' && j.party==='outbound' && j.kind==='pending' && j.state==='in_progress'
  && j.startDate==='2026-09-10' && j.taskId==='x1')(S.jobEntries([jobRow()])[0]));
check('خلايا اختيارية فارغة مقبولة',
  S.jobEntries([jobRow({3:'',6:'',7:'',8:'',9:'',10:''})])[0].taskId === null);
check('التسمية القديمة «بيندنق جوب» تبقى مقروءة', S.jobEntries([jobRow({4:'بيندنق جوب'})])[0].kind === 'pending');
check('التسمية الوسيطة تبقى مقروءة', S.jobEntries([jobRow({4:'عمل قيد الانتظار'})])[0].kind === 'pending');
try { S.jobEntries([jobRow({2:'طرف غريب'})]); check('طرف مجهول يُرفض', false, 'لم يُرفض'); }
catch (error) { check('طرف مجهول يُرفض ويذكر العمل', error.message.includes('job-1'), error.message); }
try { S.jobEntries([jobRow(), jobRow()]); check('معرّف مكرر يُرفض', false, 'لم يُرفض'); }
catch (error) { check('معرّف مكرر يُرفض', true); }
try { S.jobEntries([jobRow({1:''})]); check('موضوع مفقود يُرفض', false, 'لم يُرفض'); }
catch (error) { check('موضوع مفقود يُرفض', error.message.includes('job-1'), error.message); }

// حالة متابعة أمر تاريخي لا تعني تأكيد استلامه ولا تمنع قراءة بقية السجل.
const orderData = {...snap, items:[read({7:'PR1'}), read({0:'x2',7:'PR2',3:'تحت التقييم'})]};
const orderRow = ['LPO-1','x1','مورد','','','','بانتظار المتابعة',false,'','','متابعة الفواتير'];
for (const label of ['بانتظار المتابعة','coordination']) {
  const result = O.attach(orderData, [Object.assign([...orderRow], {6:label})], []);
  const order = result.items[0].procurement.orders[0];
  check('أمر بانتظار المتابعة يبقى مفتوحاً: '+label,
    order.state==='coordination' && order.receiptState==='coordination' && !order.linesComplete);
  check('تستمر قراءة الطلبات الأخرى دون تغيير حالتها',
    result.items.length===2 && result.items[1].stage==='evaluation' && result.items[1].procurement.stage==='evaluation');
}
check('حالة المتابعة لا تلغي كميات الاستلام الجزئي',
  O.attach(orderData, [orderRow], [['LPO-1','1','','صنف','قطعة',5,2]])
    .items[0].procurement.orders[0].receiptState==='partial_delivery');
try { O.attach(orderData, [Object.assign([...orderRow], {6:'حالة خاطئة'})], []); check('حالة أمر مجهولة تُرفض', false); }
catch (error) { check('حالة أمر مجهولة تُرفض مع السبب', error.message.includes('حالة أمر شراء غير معروفة: حالة خاطئة')); }

// Match PR material/unit within the linked orders; LPO line numbering starts afresh.
const requestRows = [['PR1',10,'A','ROL',5,2],['PR1',20,'B','ROL',10]];
const pending = {...snap,items:[read({7:'PR1',3:'بانتظار LPO'})]};
const orders = ['L1','L2','L3','L4'].map(n => [n,'x1','','','','','delivery',true]);
const lines = [['L1',1,'A','A','rol',5,0],['L2',1,'B','B','ROL',6,0]];
const extra = ['L3',1,'B','B','ROL',4,0];
const covered = (ls, os=orders, rs=requestRows) => O.attach(pending,os,ls,rs).items[0];
check('جزء من الكمية لا يكمل الطلب',covered(lines).procurement.stage==='lpo_pending');
check('تراكم أوامر مختلفة يغطي السطر الأخير',covered([...lines,extra]).stage==='delivery');
check('إعادة القراءة لا تضاعف الكميات',covered([...lines,extra]).procurement.coverage[1].ordered===10);
check('كمية إضافية لصنف آخر لا تعوض النقص',covered([...lines,[...extra.slice(0,2),'A','A','ROL',20,0]]).stage==='lpo_pending');
check('اختلاف الوحدة لا يغطي البند',covered([...lines,Object.assign([...extra],{4:'M'})]).stage==='lpo_pending');
check('الأمر الملغى لا يغطي البند',covered([...lines,extra],orders.map((o,i)=>i===2?Object.assign([...o],{6:'cancelled'}):o)).stage==='lpo_pending');
check('الاستلام الجزئي يحفظ مرحلته',covered([...lines,Object.assign([...extra],{6:1})]).stage==='partial_delivery');
check('تأكيد الاستلام الكامل ينتظر الإغلاق',covered([...lines,extra].map(l=>Object.assign([...l],{6:l[5]}))).stage==='closure');
check('القائمة الناقصة تترك الطلب يدوياً',!covered(lines,orders,requestRows.slice(0,1)).procurement.coverage);
check('الأصناف المتكررة دون ربط صريح تبقى يدوية',!covered(lines,orders,[requestRows[0],['PR1',20,'A','ROL',10]]).procurement.coverage);

const splitReceipts = [
  ['L1',1,'B','Rope','ROL',6,6],
  ['L2',1,'B','Rope','ROL',4,2]
];
const request = [['PR1',20,'B','ROL',10,1]];
const receiptItem = lines => covered(lines, orders.slice(0,2), request);
const split = receiptItem(splitReceipts).procurement.coverage[0];
check('استلام الصنف من أمرين يحسب مرة واحدة',split.received === 8 && O.outstanding(split.required, split.received) === 2);
const amended = receiptItem([splitReceipts[0], [...splitReceipts[1].slice(0,6),4]]);
check('تعديل الإجمالي التراكمي يحسب الدفعة مرة واحدة',amended.procurement.coverage[0].received === 10 && amended.stage === 'closure');
const blank = receiptItem([splitReceipts[0], splitReceipts[1].slice(0,6)]).procurement.coverage[0];
check('الكمية غير المسجلة تظل غير مؤكدة',blank.receiptUnconfirmed && blank.received === 6);
check('تأكيد استلام أمر كامل يغطي الكمية المسجلة للبند',O.receivedQuantity({receiptState:'received'},{ordered:4,received:null}) === 4);
check('رصيد الكسور يحافظ على دقة وحدة البند',O.outstanding(1.2,1.1) === 0.1);

console.log(failures ? `\nفشل ${failures} اختباراً.` : `\nنجحت جميع اختبارات القارئ.`);
process.exit(failures ? 1 : 0);
