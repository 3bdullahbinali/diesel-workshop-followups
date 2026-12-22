/* In the production Workload service change only the non-workload delegation
 * in workloadHandle_ from return handle(body); to return cashDispatch_(body);
 * Keep the existing account store, privacy checks, lock and deployment URL.
 * Configure CASH_EDITOR to the existing authorised editor in script properties.
 */
function cashOperator_(user) {
  if (user.role==='admin') return true;
  var operator=PropertiesService.getScriptProperties().getProperty('CASH_EDITOR');
  return user.role==='editor' && !!operator && text(operator)===text(user.username);
}
function cashDispatch_(body) {
  var action=String(body.action||'');
  if (action==='login' || action==='session') {
    var response=handle(body);
    if(response.ok && response.user) {
      response.features=response.features||{};
      response.features.cashVersion=1;
      response.features.cashEditor=cashOperator_(response.user);
    }
    return response;
  }
  if(action==='cash-state' || action==='cash-save') {
    var user=requireUser(body.token);
    cashCheck_(cashOperator_(user),'لا توجد صلاحية لتسجيل النثريات.');
    var ctx=cashRead_(body.id);
    return {ok:true, state:action==='cash-state'?ctx.state:cashSave_(user,ctx,body.entry)};
  }
  if(action==='update'||action==='delete') {
    requireUser(body.token);
    var main=mainSheet(), at=rowById(main,body.id);
    if(at && main.getLastColumn()>=27 && ['النثريات','petty_cash'].indexOf(text(main.getRange(at,27).getValue()))>=0) {
      var items=sheetByName('مواد النثريات');
      if(items && items.getLastRow()>5 && items.getRange(6,17,items.getLastRow()-5,1).getValues().some(function(r){return text(r[0])===text(body.id);}))
        throw new Error('استخدم شاشة النثريات لتسجيل الإجراءات على الطلب المرتبط.');
    }
  }
  return handle(body);
}

/* Petty cash. All calls enter through handle() after requireUser and under the
 * script lock. Only the existing ledger owns money and stock movements.
 * References F:H extend existing evidence; no extra copy of an invoice or SMRF.
 */
var CASH_STEPS_ = ['need','form','store','engineer','head','director'];
var CASH_SIGN_ = ['invStore','invEngineer','invHead','invDirector','stamp'];
var CASH_NAMES_ = {
  need:'تحديد الاحتياج',form:'إعداد نموذج SMRF',store:'موافقة المستودع بالبريد',engineer:'اعتماد المهندس المسؤول',
  head:'اعتماد رئيس القسم',director:'اعتماد مدير الإدارة',advance:'استلام العهدة من مسؤول الصرف',
  receiptEmail:'تأكيد استلام العهدة بالبريد',buy:'دفع أو استلام',use:'استخدام على معدّة',
  invStore:'توقيع المستودع على الفاتورة',invEngineer:'توقيع المهندس على الفاتورة',invHead:'توقيع رئيس القسم على الفاتورة',
  invDirector:'توقيع مدير الإدارة على الفاتورة',stamp:'ختم مسؤول الصرف على الفاتورة',refund:'رد مبلغ لمسؤول الصرف',
  finalEmail:'إرسال بريد التسوية بالمبالغ والفواتير',settled:'تأكيد التسوية'
};
var CASH_REF_HEADERS_ = ['خطوة النثريات','مرجع الفاتورة','المبلغ المُرجع (د.إ)'];
var CASH_LINE_HEADERS_ = ['رقم الطلب والسنة','البند','المادة والمواصفة','المعدّة','المطلوب','المستلم أو المنفّذ','المستخدم','رصيد الورشة','المتبقي للطلب','الوحدة','رقم المخزن','المدفوع للبند (د.إ)','مرحلة الطلب','التوفر عند الطلب','سبب الطلب','تاريخ الطلب','معرّف المتابعة','تدقيق البند'];
var CASH_MOVE_HEADERS_ = ['رقم الطلب والسنة','البند','تاريخ الحركة','المدفوع (د.إ)','استلام مواد','استخدام مواد','مرجع الحركة','المورد','المعدّة أو الجهة','المادة','ملاحظات','تدقيق الحركة','العهدة المستلمة (د.إ)'];

function cashCheck_(ok,msg) { if (!ok) throw new Error(msg); }
function cashKey_(s) { return text(s).normalize('NFKC').replace(/\s+/g,' ').toUpperCase(); }
function cashRef_(s) {
  var match=cashKey_(s).match(/SMRF[\s–—-]*0*(\d+)\s*\((20\d{2})\)/);
  return match ? 'SMRF-'+match[1]+' ('+match[2]+')' : '';
}
function cashText_(s,requiredField,limit) {
  cashCheck_(s==null || typeof s==='string','راجع نص الحقل.');
  var v=text(s);
  cashCheck_(!requiredField || v,'أكمل الحقول المطلوبة والمرجع.');
  cashCheck_(v.length<=(limit||120) && !/^[=+@\-']|[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(v),
    'راجع طول النص وأزل رموز الصيغ وفواصل الأسطر.');
  return v;
}
function cashUnits_(v,scale,requiredField) {
  if (!requiredField && (v==null || v==='')) return 0;
  cashCheck_(typeof v==='number' && isFinite(v) && v>0 && v<=100000000 && Math.abs(v*scale-Math.round(v*scale))<0.00001,
    scale===100?'أدخل مبلغاً موجباً بدقة فلس واحد.':'أدخل كمية موجبة بالوحدة الصحيحة.');
  return Math.round(v*scale);
}
function cashDay_(d) {
  if (d instanceof Date) return Utilities.formatDate(d,CONFIG.timeZone,'yyyy-MM-dd');
  var s=text(d).replace(/\//g,'-');
  return s.replace(/^(\d{2})-(\d{2})-(\d{4})$/,'$3-$2-$1');
}
function cashDate_(day,today) {
  // The ledger validates C <= TODAY(), so even same-day entries must be midnight in Dubai.
  var d=new Date(day+'T00:00:00+04:00');
  cashCheck_(/^\d{4}-\d\d-\d\d$/.test(day) && !isNaN(d.getTime()) && cashDay_(d)===day && day<=today,'راجع تاريخ الحركة الفعلي.');
  return d;
}
function cashHeaders_(sheet,row,col,names) {
  cashCheck_(sheet && sheet.getRange(row,col,1,names.length).getValues()[0].every(function(v,i){return text(v)===names[i];}),
    'راجع أسماء أوراق النثريات وأعمدتها قبل التسجيل.');
}
function cashAdvanceDay_(s) {
  return s.movements.filter(function(m){return m.advance>0;}).map(function(m){return m.date;}).sort()[0] || '';
}
function cashLeft_(s) { return Math.round(s.advance*100)-Math.round(s.spent*100)-Math.round(s.returned*100); }
function cashRead_(id) {
  cashCheck_(typeof id==='string' && /^[a-z0-9_-]+$/i.test(id),'معرّف غير صالح.');
  var main=mainSheet(),sources=sourceSheet(),items=sheetByName('مواد النثريات'),ledger=sheetByName('حركة النثريات');
  cashHeaders_(main,1,27,['نوع المعاملة','مرحلة المعاملة','عدد البنود الموثّق','قيمة المستلم بالدرهم','المصروف بالدرهم','تسوية النثريات']);
  cashHeaders_(sources,1,6,CASH_REF_HEADERS_);
  cashHeaders_(items,5,1,CASH_LINE_HEADERS_);
  cashHeaders_(ledger,5,1,CASH_MOVE_HEADERS_);
  var ids=idColumn(main), row=ids.indexOf(id)+2;
  cashCheck_(row>=2 && ids.lastIndexOf(id)===row-2,'تأكد من وجود متابعة واحدة للطلب.');
  var current=main.getRange(row,1,1,32).getValues()[0];
  cashCheck_(['النثريات','petty_cash'].indexOf(text(current[26]))>=0 && !text(current[20]),'يلزم طلب نثريات مستقل دون أمر توريد.');
  var materialRows=items.getRange(6,1,Math.min(items.getMaxRows()-5,500),18).getValues();
  var linked=materialRows.filter(function(r){return text(r[16])===id;});
  cashCheck_(linked.length,'أكمل ربط بنود النموذج بمعرّف المتابعة في مواد النثريات أولاً.');
  var ref=text(linked[0][0]), key=cashRef_(ref), titleRef=cashRef_(current[1]);
  cashCheck_(key && /^SMRF-\d+ \(20\d{2}\)$/i.test(ref) &&
    (!titleRef || titleRef===key) && linked.every(function(r){return text(r[0])===ref;}) &&
    !materialRows.some(function(r){return cashRef_(r[0])===key && text(r[16])!==id;}),
    'تحقق من تطابق رقم SMRF والسنة ومعرّف المتابعة.');
  var s={id:id,ref:ref,title:text(current[1]),amount:Number(current[8])||0,today:cashDay_(new Date()),
    stage:text(current[27]),settlement:text(current[31]),advance:0,spent:0,returned:0,lines:[],movements:[],events:[],
    next:[],invoices:[],warning:'',closed:false,canTrade:false,canUse:false};
  var lines=Object.create(null), invoices=Object.create(null), paymentKeys=Object.create(null);
  linked.forEach(function(r){
    var n=text(r[1]);
    cashCheck_(/^\d+$/.test(n) && !lines[n] && text(r[2]) && Number(r[4])>0,'تحقق من بيانات وأرقام بنود النثريات.');
    var l={id:n,description:text(r[2]),equipment:text(r[3]),unit:text(r[9]),required:Number(r[4]),received:0,used:0,paid:0};
    if (text(r[17])) s.warning='راجع تدقيق المواد في السجل قبل الإضافة.';
    lines[n]=l; s.lines.push(l);
  });
  var movements=ledger.getRange(6,1,Math.min(1000,ledger.getMaxRows()-5),13).getValues();
  var linkedMoves=movements.filter(function(r){return cashRef_(r[0])===key;});
  linkedMoves.forEach(function(r){
    var n=text(r[1]),l=lines[n], rkey=cashKey_(r[6]), paymentKey=JSON.stringify([rkey,n]);
    if(text(r[0])!==ref || !rkey || text(r[11]).replace(/[\u064b-\u065f]/g,'')!=='موثق' || (n && !l)){
      s.warning='راجع حركات الطلب غير الموثّقة في السجل قبل الإضافة.'; return;
    }
    var m={line:n,date:cashDay_(r[2]),ref:text(r[6]),supplier:text(r[7]),equipment:text(r[8]),note:text(r[10]),
      paid:Number(r[3]||0),received:Number(r[4]||0),used:Number(r[5]||0),advance:Number(r[12]||0)};
    if ([m.paid,m.received,m.used,m.advance].some(function(v){return !isFinite(v)||v<0;}) ||
        (m.paid && paymentKeys[paymentKey]) || (m.advance && paymentKeys['A '+rkey])) {
      s.warning='راجع المبالغ ومراجع الحركات المكررة.'; return;
    }
    if(m.advance) paymentKeys['A '+rkey]=true;
    s.movements.push(m);
    s.advance+=Math.round(m.advance*100); s.spent+=Math.round(m.paid*100);
    if(l) { l.paid+=Math.round(m.paid*100); l.received+=Math.round(m.received*1000); l.used+=Math.round(m.used*1000); }
    if(m.paid){
      paymentKeys[paymentKey]=true;
      if(!invoices[rkey]) {
        invoices[rkey]={ref:m.ref,supplier:m.supplier,next:[],date:m.date};
        s.invoices.push(invoices[rkey]);
      }
      var invoice=invoices[rkey];
      if(cashKey_(invoice.supplier)!==cashKey_(m.supplier)) s.warning='يوجد مرجع دفع مشترك لأكثر من مورّد.';
      if(invoice.date<m.date) invoice.date=m.date;
    }
  });
  s.advance/=100; s.spent/=100;
  s.lines.forEach(function(l){
    l.paid/=100; l.received/=1000; l.used/=1000;
    if(l.used>l.received || l.received>l.required) s.warning='راجع كميات البند قبل الإضافة.';
  });
  var references=sources.getDataRange().getValues().slice(1).filter(function(r){return text(r[0])===id;});
  references.forEach(function(r){
    if(!text(r[5]))return;
    var codes=text(r[5]).split(',');
    codes.forEach(function(step){
      if (!Object.prototype.hasOwnProperty.call(CASH_NAMES_,step) || !text(r[3]) || !cashDay_(r[2])) {
        s.warning='راجع خطوات الموافقة والتسوية في المراجع.'; return;
      }
      var invoice=invoices[cashKey_(r[6])];
      if(CASH_SIGN_.indexOf(step)>=0 && !invoice) s.warning='مرجع توقيع الفاتورة غير مطابق.';
      var amount=step==='refund'?Number(r[7]):0;
      if(step==='refund' && !(amount>0 && isFinite(amount))) s.warning='راجع مبلغ الرد.';
      var imported=codes.length>1 || !text(r[4]).startsWith(CASH_NAMES_[step]);
      s.events.push({step:step,date:cashDay_(r[2]),ref:text(r[3]),invoice:invoice?invoice.ref:'',amount:amount,
        imported:imported,note:imported?'':text(r[4]).slice(CASH_NAMES_[step].length).replace(/^ · /,'')});
      s.returned+=Math.round(amount*100);
    });
  });
  s.returned/=100;
  function done(step,inv){return s.events.some(function(e){return e.step===step && e.invoice===(inv||'');});}
  s.closed=done('settled') || s.settlement==='تمت التسوية';
  var cancelled=[current[3],current[18]].some(function(v){return v==='ملغى'||v==='cancelled';});
  if(cancelled || (!s.closed && (current[3]==='مكتمل'||current[18]==='مكتمل')))s.warning='الطلب مغلق أو ملغى، راجع حالة التسوية.';
  if(cashLeft_(s)<0) s.warning='إجمالي المدفوع والمُرجع يفوق العهدة.';
  if(!s.settlement) s.settlement=s.closed?'تمت التسوية':s.advance?'بانتظار التسوية':'لم تبدأ';
  var ready=s.advance>0 && done('receiptEmail');
  s.canTrade=!s.warning && ready && !done('finalEmail') && !s.closed;
  s.canUse=!s.warning && s.lines.some(function(l){return l.unit!=='خدمة' && l.received>l.used;});
  if(!s.warning && !s.closed) {
    if(!s.advance) s.next=[CASH_STEPS_.find(function(step){return !done(step);}) || 'advance'];
    else if(!ready) s.next=['receiptEmail'];
    else {
      s.invoices.forEach(function(inv){
        var next=CASH_SIGN_.find(function(step){return !done(step,inv.ref);});
        if(next) inv.next=[next];
      });
      if(s.invoices.every(function(i){return !i.next.length;})){
        if(cashLeft_(s)>0) s.next=['refund'];
        else if(!done('finalEmail'))s.next=['finalEmail'];
        else s.next=['settled'];
      }
    }
  }
  if(!s.warning && s.closed && ready && s.spent>0) {
    s.lines.forEach(function(l){l.lateReceipt=l.required>l.received && s.movements.some(function(m){return m.paid>0 && (!m.line||m.line===l.id);});});
    s.canTrade=s.lines.some(function(l){return l.lateReceipt;});
  }
  // A revision of the request only. Unrelated activity must not invalidate an open form.
  s.version=digest(JSON.stringify([current,linked,linkedMoves,references]));
  return {main:main,row:row,current:current,sources:sources,ledger:ledger,movements:movements,state:s};
}

function cashEntry_(s,e) {
  cashCheck_(e && e.version===s.version,'تغيّر الطلب. أعد فتح السجل وراجع الحركات قبل الحفظ.');
  cashCheck_(!s.warning,s.warning);
  var kind=e.kind,step=kind==='step'?e.step:kind;
  cashCheck_(['buy','use','advance','step'].indexOf(kind)>=0 && typeof step==='string','راجع نوع الحركة.');
  var day=text(e.date), when=cashDate_(day,s.today), ref=cashText_(e.ref,true), note=cashText_(e.note,false,240);
  var line=cashText_(e.line,false), supplier=cashText_(e.supplier,kind==='buy'), equipment=cashText_(e.equipment,kind==='use');
  var invoice=cashText_(e.invoice,false), n=cashKey_(ref), approved=CASH_SIGN_.indexOf(step)>=0;
  var keys={buy:['line','supplier','paid','received','equipment'],use:['line','used','equipment'],advance:['recipient','amount'],step:['step']};
  if(approved) keys.step.push('invoice');
  if(step==='refund') keys.step.push('amount');
  var allowed=['date','kind','note','ref','version'].concat(keys[kind]);
  cashCheck_(Object.keys(e).every(function(k){return allowed.indexOf(k)>=0;}),'افصل العهدة والدفع والاستخدام وخطوات التسوية.');
  var item=s.lines.find(function(l){return l.id===line;});
  var money=cashUnits_(e.paid,100,false);
  var qtyScale=item && /^(عدد|خدمة|مفتاح|قطعة|EA|PCS?|NOS?)$/i.test(item.unit)?1:1000;
  var received=cashUnits_(e.received,qtyScale,false)/qtyScale, used=cashUnits_(e.used,qtyScale,kind==='use')/qtyScale;
  var amount=cashUnits_(e.amount,100,kind==='advance'||step==='refund');
  var matches=s.movements.filter(function(m){return cashKey_(m.ref)===n;});
  if (kind==='use' && item && item.unit==='خدمة') throw new Error('تُسجّل الخدمة مرة واحدة عند التنفيذ مع رقم المعدّة.');
  if (kind==='buy' && received && item && item.unit==='خدمة') cashCheck_(equipment,'أدخل رقم المعدّة التي نُفّذت عليها الخدمة.');
  var prior=s.events.filter(function(ev){return CASH_STEPS_.indexOf(ev.step)>=0;});
  var earliest='';
  function after(list){list.forEach(function(m){if(m.date>earliest)earliest=m.date;});}
  if(kind!=='step') {
    cashCheck_(day>='2026-12-21','سجل الحركات الجديدة من 21/12/2026 بتاريخها الفعلي.');
  }
  if(kind==='buy'){
    cashCheck_(s.canTrade && (money || received) && (line?item:!received),'راجع حالة الطلب والبند والمدفوع أو المستلم.');
    cashCheck_(money<=cashLeft_(s) && (!s.closed || !money),'المدفوع يتجاوز العهدة المتاحة.');
    cashCheck_(!received || Math.round((item.received+received)*1000)<=Math.round(item.required*1000),'الاستلام يتجاوز الكمية المطلوبة.');
    cashCheck_(!matches.some(function(m){return m.advance || m.used || (m.supplier && cashKey_(m.supplier)!==cashKey_(supplier));}),
      'المرجع مرتبط بحركة أخرى أو مورد مختلف.');
    cashCheck_(!matches.some(function(m){return money && m.paid && (!line || !m.line || m.line===line);}),
      'دفعة مكررة أو إجمالي مع تفصيل للفاتورة نفسها.');
    cashCheck_(!matches.some(function(m){return received && m.received && m.line===line && m.date===day;}),
      'استلام مكرر. استخدم مرجع استلام مستقل للدفعة التالية.');
    cashCheck_(!money || !s.events.some(function(ev){return cashKey_(ev.invoice)===n;}),'بدأ اعتماد الفاتورة بالفعل.');
    if(s.closed) cashCheck_(matches.some(function(m){return m.paid && (!m.line||m.line===line);}),
      'بعد التسوية سجّل الاستلام بمرجع فاتورة مدفوعة للبند.');
    earliest=cashAdvanceDay_(s);
    after(s.events.filter(function(ev){return ev.step==='receiptEmail';}));
  } else if(kind==='use'){
    cashCheck_(s.canUse && item && !matches.length,'تأكد من توفر المادة واستخدم مرجعاً مستقلاً لكل معدّة.');
    var available=0;
    s.movements.filter(function(m){return m.line===line;}).concat([{date:day,used:used,received:0}])
      .sort(function(a,b){return a.date.localeCompare(b.date)||b.received-a.received;})
      .forEach(function(m){
        available+=Math.round(m.received*1000)-Math.round(m.used*1000);
        cashCheck_(available>=0,'الاستخدام يتجاوز رصيد البند في تاريخ الحركة.');
      });
  } else if(kind==='advance') {
    cashCheck_(s.next.indexOf('advance')>=0 && !s.advance && !matches.length && amount<=Math.round(s.amount*100),
      'تأكد من الاعتمادات والمبلغ المطلوب وعدم تكرار العهدة.');
    after(prior);
    equipment='ورشة الديزل';
    note='مستلم العهدة: '+cashText_(e.recipient,true)+(note?' · '+note:'');
  } else {
    if(approved) {
      var inv=s.invoices.find(function(i){return i.ref===invoice;});
      cashCheck_(inv && inv.next.indexOf(step)>=0,'راجع الفاتورة وتسلسل التوقيعات.');
      earliest=inv.date;
      after(s.events.filter(function(ev){return ev.invoice===invoice;}));
    } else {
      cashCheck_(step!=='advance' && s.next.indexOf(step)>=0,'الخطوة غير متاحة أو موثّقة مسبقاً.');
      if(CASH_STEPS_.indexOf(step)>=0) after(prior);
      else if(step==='receiptEmail') earliest=cashAdvanceDay_(s);
      else {
        earliest=cashAdvanceDay_(s);
        after(s.events);
        after(s.movements.filter(function(m){return m.paid;}));
        if(step==='refund') {
          cashCheck_(amount<=cashLeft_(s) && !s.events.some(function(ev){return ev.step==='refund' && cashKey_(ev.ref)===n;}),
            'راجع مبلغ الرد أو تكرار مرجعه.');
        }
      }
    }
  }
  cashCheck_(day>=earliest,'تاريخ الإجراء يسبق الخطوة المرتبطة به.');
  var title=kind==='buy'?(money&&received?'دفع واستلام':money?'دفع للمورد':'استلام أو تنفيذ خدمة'):CASH_NAMES_[step];
  var detail=[title,line?'بند '+line:'',invoice?'فاتورة '+invoice:'',money?'دفع '+money/100+' د.إ':'',
    received?'استلام '+received:'',used?'استخدام '+used:'',equipment,supplier,amount?amount/100+' د.إ':'',ref].filter(Boolean).join(' · ');
  return {kind:kind,step:step,day:day,when:when,detail:detail,title:title,
    source:[s.id,'مرجع',when,ref,CASH_NAMES_[step]+(note?' · '+note:''),step,invoice,step==='refund'?amount/100:''],
    move:[s.ref,line?Number(line):'',when,money?money/100:'',received||'',used||'',ref,supplier,equipment,'',note,'',kind==='advance'?amount/100:'']};
}

// Write only owned cells. The lock serializes web requests. Recheck empty input
// and the version before committing. On validation failure restore only our values.
function cashWrite_(undo,sheet,row,col,values,expected) {
  var range=sheet.getRange(row,col,1,values.length), before=range.getValues()[0];
  cashCheck_(!range.getFormulas()[0].some(Boolean) && JSON.stringify(before)===JSON.stringify(expected),
    'الخانات تغيّرت أو تحتوي صيغة. حدّث السجل أولاً.');
  undo.push(function(){
    var actual=range.getValues()[0];
    if(JSON.stringify(actual)===JSON.stringify(before)) return;
    if(JSON.stringify(actual)!==JSON.stringify(values))throw new Error('تعديل متزامن');
    range.setValues([before]);
  });
  range.setValues([values]);
}
function cashSave_(user,ctx,entry) {
  var s=ctx.state, e=cashEntry_(s,entry), undo=[], moveRow;
  var set=function(col,v){cashWrite_(undo,ctx.main,ctx.row,col,[v],[ctx.current[col-1]]);};
  var blank=function(sheet,row,col,values){cashWrite_(undo,sheet,row,col,values,values.map(function(){return '';}));};
  try {
    if(e.kind==='step') {
      var pos=ctx.sources.getLastRow()+1;
      cashCheck_(pos<=ctx.sources.getMaxRows(),'لا يوجد صف مراجع متاح.');
      blank(ctx.sources,pos,1,e.source);
    } else {
      var inputs=[0,1,2,3,4,5,6,7,8,10,12];
      var at=ctx.movements.findIndex(function(r){return inputs.every(function(i){return r[i]==='';});});
      cashCheck_(at>=0,'لا يوجد صف حركة متاح ضمن نطاق الصيغ.');
      moveRow=at+6;
      var formulas=ctx.ledger.getRange(moveRow,1,1,13).getFormulas()[0];
      cashCheck_(formulas[9] && formulas[11] && !inputs.some(function(i){return formulas[i];}),'راجع صيغ صف الحركة قبل التسجيل.');
      blank(ctx.ledger,moveRow,1,e.move.slice(0,9));
      if(e.move[10])blank(ctx.ledger,moveRow,11,[e.move[10]]);
      if(e.move[12])blank(ctx.ledger,moveRow,13,[e.move[12]]);
      SpreadsheetApp.flush();
      var result=ctx.ledger.getRange(moveRow,1,1,13).getValues()[0];
      cashCheck_(text(result[11]).replace(/[\u064b-\u065f]/g,'')==='موثق' &&
        inputs.every(function(i){return i===2?cashDay_(result[2])===e.day:text(result[i])===text(e.move[i]);}),
        'لم يجتز صف الحركة التدقيق. راجع المرجع والتاريخ والقيمة.');
    }
    var current=ctx.current;
    cashCheck_(JSON.stringify(ctx.main.getRange(ctx.row,1,1,32).getValues()[0])===JSON.stringify(current),
      'تغيّر الطلب أثناء الحفظ. حدّث السجل.');
    var updated=new Date(Math.floor(Date.now()/1000)*1000);
    set(15,updated);
    var step=e.step, signed=CASH_SIGN_.indexOf(step), approval=CASH_STEPS_.indexOf(step);
    var status='قيد التنفيذ',stage='التنفيذ والصرف',settlement='بانتظار التسوية',owner='ورشة الديزل';
    var next='متابعة الشراء والاستلام وتوثيق الفواتير والمعدّات.';
    if(approval>=0) {
      stage=approval===0?'الإعداد':'الموافقة'; status=approval===0?'قيد الإعداد':'بانتظار الموافقات';
      settlement='لم تبدأ';
      owner=['ورشة الديزل','المستودع','المهندس المسؤول','رئيس القسم','مدير الإدارة','م. منير أو مسؤول الصرف'][approval];
      next=CASH_NAMES_[CASH_STEPS_[approval+1]||'advance'];
      if(step==='director'){status='قيد التنفيذ'; stage='التنفيذ والصرف';}
    } else if(step==='advance') next=CASH_NAMES_.receiptEmail;
    else if(step==='settled'){
      status='مكتمل'; stage='الإغلاق'; settlement='تمت التسوية'; next='اكتملت التسوية. تابع استخدام رصيد المواد حسب الحاجة.';
    } else if(signed>=0 || step==='refund' || step==='finalEmail'){
      stage='التسوية'; settlement='قيد التسوية';
      if(signed>=0 && signed<4) {
        next=CASH_NAMES_[CASH_SIGN_[signed+1]];
        owner=['المهندس المسؤول','رئيس القسم','مدير الإدارة','م. منير أو مسؤول الصرف'][signed];
      } else if(step==='finalEmail') {next='انتظار تأكيد التسوية.'; owner='مسؤول الصرف';}
      else if(s.invoices.some(function(i){return i.next.length && i.ref!==e.source[6];}))next='استكمال اعتماد الفواتير وختمها.';
      else next=cashLeft_(s)>Math.round((e.source[7]||0)*100)?'تسجيل رد الرصيد بعد إعادته فعلياً.':CASH_NAMES_.finalEmail;
    }
    // Stock issues and late receipts never reopen a financially closed request.
    if(step!=='use' && !s.closed && !(step==='buy' && !e.move[3] && s.stage==='التسوية')) {
      if(step==='buy' && e.move[3]) next='توثيق استلام المواد أو تنفيذ الخدمات ومتابعة توقيعات الفواتير.';
      set(4,status); set(5,next); set(12,owner); set(19,status); set(28,stage); set(32,settlement);
      set(25,owner==='ورشة الديزل'?'عند الفريق':'بانتظار جهة أخرى');
      if(approval>=0 || step==='advance') set(26,approval>=0?next:'');
    }
    if(e.day>=cashDay_(current[6])) {
      set(7,e.when);
      set(11,e.detail+(s.closed?' · تمت التسوية المالية.':''));
    }
    SpreadsheetApp.flush();
    var fresh=cashRead_(s.id).state;
    cashCheck_(!fresh.warning && fresh.version!==s.version &&
      Math.round(fresh.spent*100)===Math.round(s.spent*100)+Math.round((e.move[3]||0)*100) &&
      Math.round(fresh.advance*100)===Math.round(s.advance*100)+Math.round((e.move[12]||0)*100) &&
      Math.round(fresh.returned*100)===Math.round(s.returned*100)+Math.round((e.source[7]||0)*100) &&
      (e.kind==='step'?fresh.events.length===s.events.length+1:fresh.movements.length===s.movements.length+1),
      'راجع حالة الحركات والأرصدة بعد التدقيق.');
    audit(user,'نثريات · '+e.title,s.id,s.title,e.day+' · '+e.detail+(current[10]?' · الحالة السابقة: '+text(current[10]):''));
    SpreadsheetApp.flush();
    return fresh;
  } catch(err) {
    var failed=false;
    undo.reverse().forEach(function(restore){try{restore();}catch(ignore){failed=true;}});
    SpreadsheetApp.flush();
    if(failed)throw new Error('تعذر تأكيد التراجع، راجع السجل قبل أي إعادة.');
    throw err;
  }
}
