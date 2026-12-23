/* Pump identity and dated observations. A report date is never a new field check. */
(function(root){
  'use strict';
  const text=v=>String(v??'').trim();
  const digits=v=>text(v).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  const key=v=>digits(v).toUpperCase().replace(/[\s\-\/\\_.–—‑#]+/g,'');
  const searchText=v=>key(v).replace(/[أإآ]/g,'ا').replace(/[\u064b-\u065f\u0670]/g,'');
  const strong=v=>{const s=digits(v);return /[A-Za-z].*\d|\d.*[A-Za-z]|^20\d{2}\s*#\s*\d+$/.test(s)||(/^\d[\d\s-]*$/.test(s)&&s.replace(/\D/g,'').length>=6);};
  const unique=a=>[...new Set(a.filter(Boolean))];
  const specs={
    fleet:{gid:65027001,range:'A1:Q1200',required:13,headers:['معرف السجل','الملكية','رقم المضخة','المقاس','الشركة أو الطراز','الرقم التسلسلي','معرف السجل السابق','تاريخ استلام الإيجار','حالة المضخة','جهة التشغيل أو القطاع','الموقع الحالي','رابط الخريطة','تاريخ التحقق','تاريخ آخر إفادة','مرجع آخر إفادة','درجة التأكيد','ملاحظات آخر إفادة']},
    field:{gid:65027004,range:'A1:R500',required:18,headers:['معرف الرصد','القطاع','مرجع سجل المضخة','رقم المضخة','المقاس','الملكية','التوزيع','الحالة التشغيلية','الموقع','رابط الخريطة','الخلوص سم','تاريخ التحقق','المحدث حسب المصدر','ملاحظات','مرجع المصدر','رقم اللوحة','الرقم التسلسلي','المتابعة عند']},
    workshop:{gid:65027006,range:'A1:S500',required:19,headers:['معرف العمل','رقم المعدة','نوع المعدة','القطاع','الجهة أو الموقع','وصف العمل','الفريق حسب المصدر','حالة العمل','حالة المعدة','تاريخ التكليف','تاريخ الإنجاز','حالة التسليم','تاريخ التسليم','المستلم','رقم بلاغ SAP','ملاحظات','تاريخ آخر إفادة','مرجع المصدر','معرف متابعة الموقع']}
  };
  function date(v){
    if(v==null||v==='')return '';
    if(typeof v==='number')return Number.isFinite(v)?new Date(Date.UTC(1899,11,30)+v*86400000).toISOString().slice(0,10):'';
    const raw=digits(v),gv=raw.match(/^Date\((\d+),(\d+),(\d+)/),ymd=raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/),dmy=raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const parts=gv?[+gv[1],+gv[2]+1,+gv[3]]:ymd?[+ymd[1],+ymd[2],+ymd[3]]:dmy?[+dmy[3],+dmy[2],+dmy[1]]:null;
    if(!parts)return '';
    const d=new Date(Date.UTC(parts[0],parts[1]-1,parts[2]));
    return d.getUTCFullYear()===parts[0]&&d.getUTCMonth()===parts[1]-1&&d.getUTCDate()===parts[2]?d.toISOString().slice(0,10):'';
  }
  function parse(kind,response){
    const s=specs[kind],table=response?.table;
    if(response?.status!=='ok'||!table?.rows||table.cols.length<s.required)throw new Error('تعذر قراءة سجل '+kind);
    for(let i=0;i<Math.min(table.cols.length,s.headers.length);i++){
      // Optional provenance columns may not exist on an older workbook yet.
      if(i>=s.required&&!text(table.cols[i]?.label))continue;
      if(text(table.cols[i]?.label)!==s.headers[i])throw new Error('تغير عنوان عمود في سجل '+kind+': '+s.headers[i]);
    }
    return table.rows.map((r,i)=>({values:s.headers.map((_,j)=>r.c?.[j]?.v??''),row:i+2})).filter(r=>r.values.some(v=>v!==''));
  }
  function fleetEntry(entry){
    const r=Array.isArray(entry)?entry:entry.values;
    return {id:text(r[0]),owner:text(r[1]),asset:text(r[2]),size:text(r[3]),make:text(r[4]),serial:text(r[5]),legacy:text(r[6]),received:date(r[7]),state:text(r[8]),assignment:text(r[9]),location:text(r[10]),map:text(r[11]),verified:date(r[12]),reportDate:date(r[13]),source:text(r[14]),confidence:text(r[15]),notes:text(r[16]),row:entry.row||0};
  }
  function observation(kind,entry){
    const r=Array.isArray(entry)?entry:entry.values,row=entry.row||0;
    if(kind==='field'){
      const deployment=text(r[6]),active=!['منقولة','معادة','Returned','Transferred'].includes(deployment);
      const onsite=['بالموقع','On site','On Site'].includes(deployment);
      return {kind,row,id:text(r[0]),reference:text(r[2]),asset:text(r[3]),serial:text(r[16]),plate:text(r[15]),size:text(r[4]),owner:text(r[5]),date:date(r[11]),location:active?text(r[8]):'',map:active?text(r[9]):'',state:text(r[7]),assignment:active?text(r[1]):'',source:text(r[14]),notes:text(r[13]),confidence:onsite||!active?'إفادة ميدانية':'تخصيص يحتاج تأكيد',planned:active&&!onsite,active,departed:!active,deployment,verified:'',rank:2};
    }
    const cancelled=['ملغى','Cancelled'].includes(text(r[7]));
    const handedOver=text(r[11])==='تم التسليم'&&!!date(r[12])&&!!text(r[13]);
    const completed=['مكتمل','Completed'].includes(text(r[7]));
    const reportDate=date(r[16]),handoverDate=date(r[12]),d=reportDate||date(r[10])||date(r[9]);
    // Confirmed handover is an event in its own right; retain the report date
    // separately so a newer event never becomes a fabricated source report date.
    const effectiveDate=handedOver&&handoverDate>d?handoverDate:d;
    return {kind,row,id:text(r[0]),asset:text(r[1]),type:text(r[2]),date:effectiveDate,reportDate,location:handedOver?'':text(r[4]),map:'',state:text(r[8])||text(r[7]),assignment:text(r[3]),source:text(r[17]),notes:unique([text(r[5]),text(r[15])]).join(' · '),confidence:'إفادة ورشة',planned:false,active:!cancelled,verified:'',rank:handedOver?1.5:3,handedOver,handoverDate,handoverPending:!handedOver&&completed,sap:text(r[14])};
  }
  function build(data){
    const records=[],aliases=new Map();
    function register(record,values){
      record.aliases=unique([...(record.aliases||[]),...values.map(text)]);
      for(const value of values){const k=key(value);if(!k)continue;const set=aliases.get(k)||new Set();set.add(record);aliases.set(k,set);}
    }
    for(const entry of data.fleet||[]){
      const u=fleetEntry(entry);if(!u.id)continue;
      const base={...u,origin:'fleet',observations:[],warnings:[]};
      if(u.location||u.state||u.assignment||u.reportDate||u.source)base.observations.push({kind:'fleet',row:u.row,id:u.id,date:u.reportDate||u.verified,location:u.location,map:u.map,state:u.state,assignment:u.assignment,source:u.source,confidence:u.confidence||(u.verified?'تحقق مسجل':'مرجع غير متحقق'),notes:u.notes,verified:u.verified,planned:/تخصيص/.test(u.confidence),active:true,rank:1});
      records.push(base);register(base,[u.id,u.asset,u.serial,u.legacy]);
    }
    function attach(o){
      if(!o.active&&!o.departed)return;
      const identityValues=unique([o.reference,o.asset,o.serial].filter(Boolean));
      const candidates=new Set();for(const value of identityValues)for(const u of aliases.get(key(value))||[])candidates.add(u);
      let u=candidates.size===1?[...candidates][0]:null;
      if(!u){
        // Do not merge short bare numbers or guessed brand prefixes across sectors.
        const reusable=candidates.size===0&&strong(o.asset)?aliases.get(key(o.asset)):null;
        u=reusable?.size===1?[...reusable][0]:null;
        if(!u){u={id:o.kind+':'+o.id,asset:o.asset||o.id,serial:o.serial||'',owner:o.owner||'',size:o.size||'',make:'',legacy:'',origin:o.kind,observations:[],warnings:[],aliases:[]};records.push(u);register(u,[u.id,...(candidates.size?[]:[o.asset,o.serial].filter(strong))]);}
        if(candidates.size>1)u.warnings.push('ambiguous-identity');
        if(!strong(o.asset)&&!o.reference&&!o.serial)u.warnings.push('incomplete-identity');
      }
      u.observations.push(o);
      // An explicit unique reference grounds this alias; size or site never does.
      if(candidates.size===1)register(u,[o.asset,o.serial,o.plate].filter(Boolean));
    }
    for(const entry of data.field||[])attach(observation('field',entry));
    for(const entry of data.workshop||[]){const o=observation('workshop',entry);if(/مضخة|pump/i.test(o.type)||aliases.has(key(o.asset)))attach(o);}
    for(const u of records){
      const live=u.observations.filter(o=>(o.active||o.departed)&&!o.planned);
      const dated=live.filter(o=>o.date).sort((a,b)=>b.date.localeCompare(a.date)||b.rank-a.rank);
      u.latest=dated[0]||live.slice().sort((a,b)=>b.rank-a.rank)[0]||null;
      u.plans=u.observations.filter(o=>o.planned).sort((a,b)=>b.date.localeCompare(a.date));
      u.alternatives=[];
      if(/مطابقة هوية تحتاج تأكيد|needs_id_confirmation|alias_not_established/i.test([u.confidence,u.notes].join(' ')))u.warnings.push('identity-unconfirmed');
      if(u.latest){
        const latest=u.latest;
        if(!latest.date)u.warnings.push('undated');
        if(latest.departed)u.warnings.push('departure-pending');
        if(latest.handedOver)u.warnings.push('destination-pending');
        if(latest.handoverPending)u.warnings.push('handover-pending');
        if(/تعارض|غير محسوم|conflict/i.test([latest.confidence,latest.notes,u.confidence,u.notes].join(' ')))u.warnings.push('source-conflict');
        if(live.some(o=>o!==latest&&o.kind!=='fleet'&&!o.date))u.warnings.push('undated-observation');
        const sameDay=dated.filter(o=>o.date===latest.date&&o.location);
        const fieldConflicts=sameDay.filter(o=>o.kind==='field'&&latest.kind==='field'&&(key(o.location)!==key(latest.location)||o.assignment!==latest.assignment));
        if(fieldConflicts.length){u.warnings.push('location-conflict');u.alternatives=unique([latest,...fieldConflicts].map(o=>[o.location,o.assignment].filter(Boolean).join(' · ')));}
        if(u.plans.some(o=>o.location&&(o.date||'9999')>=latest.date&&key(o.location)!==key(latest.location)))u.warnings.push('planned-move');
      }else if(u.plans.length)u.warnings.push('planned-only');
      else u.warnings.push('missing-location');
      if(u.latest&&!u.latest.location&&!u.latest.handedOver)u.warnings.push('missing-location');
      u.warnings=unique(u.warnings);
      u.search=unique([...u.aliases,u.asset,u.serial,u.size,u.make,u.owner,...u.observations.flatMap(o=>[o.location,o.assignment,o.id,o.sap])]).join(' ');
    }
    return records;
  }
  function search(records,query){
    const q=searchText(query);if(!q)return [];
    return records.filter(u=>searchText(u.search).includes(q)||u.aliases.some(a=>searchText(a).includes(q))).map(u=>({u,score:u.aliases.some(a=>searchText(a)===q)?0:searchText(u.asset).startsWith(q)?1:2})).sort((a,b)=>a.score-b.score||a.u.asset.localeCompare(b.u.asset,'en',{numeric:true})).map(x=>x.u);
  }
  const safeUrl=v=>{try{const u=new URL(text(v));return ['http:','https:'].includes(u.protocol)?u.href:'';}catch{return '';}};
  function coordinates(value){
    let url;try{url=new URL(text(value));}catch{return null;}
    if(!['https:','http:'].includes(url.protocol)||url.username||url.password)return null;
    // Only map URLs with an explicit point qualify. A camera centre (@, ll,
    // center) or the coordinates of a route origin do not identify the pump.
    const host=url.hostname.toLowerCase();
    if(!(host==='maps.google.com'||(['google.com','www.google.com'].includes(host)&&/^\/maps(?:\/|$)/.test(url.pathname))))return null;
    const number='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)',pair=new RegExp('^\\s*('+number+')\\s*,\\s*('+number+')\\s*$');
    const points=[];let invalid=false;
    function add(a,b){
      const latitude=Number(a),longitude=Number(b);
      if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180){invalid=true;return;}
      points.push({latitude,longitude,text:a+', '+b});
    }
    for(const param of ['q','query','destination'])for(const raw of url.searchParams.getAll(param)){
      const m=raw.match(pair);if(m)add(m[1],m[2]);
    }
    const data=[...url.pathname.matchAll(/(?:^|\/)data=([^/]+)/g)].map(m=>m[1]).concat(url.searchParams.getAll('data'));
    let decoded;try{decoded=data.map(s=>decodeURIComponent(s)).join('!');}catch{return null;}
    const pins=new RegExp('!3d('+number+')!4d('+number+')(?=!|[/?&#]|$)','g');
    for(const m of decoded.matchAll(pins))add(m[1],m[2]);
    const distinct=new Map(points.map(p=>[p.latitude+','+p.longitude,p]));
    return !invalid&&distinct.size===1?[...distinct.values()][0]:null;
  }
  function mapDetails(observation,warnings=[]){
    if(warnings.includes('location-conflict'))return {status:'conflict',url:'',coordinates:null};
    const url=safeUrl(observation?.map),point=url?coordinates(url):null;
    return {status:point?'coordinates':url?'link-only':'missing',url,coordinates:point};
  }
  const api={specs,key,searchText,strong,date,parse,fleetEntry,observation,build,search,safeUrl,coordinates,mapDetails};
  root.WorkshopPumpFinderModel=api;
  if(typeof module!=='undefined')module.exports=api;
})(globalThis);
