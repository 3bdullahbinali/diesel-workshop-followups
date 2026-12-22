'use strict';
(function(root){
  const sheetId='1AyCyurAtB3wRBxGBsWqwwhR_xQOy_8v1PDKNhZX82Dc';
  const specs={
    field:{gid:65027004,columns:['id','sector','reference','asset','size','ownership','deployment','condition','location','map','clearance','date','reporter','notes','source','plate','serial','owner'],headers:['معرف الرصد','القطاع','مرجع سجل المضخة','رقم المضخة','المقاس','الملكية','التوزيع','الحالة التشغيلية','الموقع','رابط الخريطة','الخلوص سم','تاريخ التحقق','المحدث حسب المصدر','ملاحظات','مرجع المصدر','رقم اللوحة','الرقم التسلسلي','المتابعة عند'],range:'A1:R5000'},
    requirements:{gid:65027005,columns:['sector','n3','n4','n6','n8','n10','n12','sad','state','date','notes','source'],headers:['القطاع','3 بوصة','4 بوصة','6 بوصة','8 بوصة','10 بوصة','12 بوصة','السد','حالة الاحتياج','تاريخ الإفادة','ملاحظات','مرجع المصدر'],range:'A1:L5000'},
    workshop:{gid:65027006,columns:['id','asset','type','sector','location','description','team','state','condition','start','finish','handover','delivery','recipient','sap','notes','date','source','followup'],headers:['معرف العمل','رقم المعدة','نوع المعدة','القطاع','الجهة أو الموقع','وصف العمل','الفريق حسب المصدر','حالة العمل','حالة المعدة','تاريخ التكليف','تاريخ الإنجاز','حالة التسليم','تاريخ التسليم','المستلم','رقم بلاغ SAP','ملاحظات','تاريخ آخر إفادة','مرجع المصدر','معرف متابعة الموقع'],range:'A1:S5000'}
  };
  const sectors=['SEC-1','SEC-2','SEC-3','SEC-4','SEC-5'];
  const sizes=['3 بوصة','4 بوصة','6 بوصة','8 بوصة','10 بوصة','12 بوصة','السد'];
  const needKeys=['n3','n4','n6','n8','n10','n12','sad'];
  const text=v=>String(v??'').trim();
  const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dubai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  function normalize(value){
    let s=text(value).toUpperCase().replace(/^SMDD[.\s-]*/,'');
    if(s.startsWith('ACT'))s=s.replace(/#20\d\d$/,'');
    return s.replace(/\d+/g,n=>String(Number(n))).replace(/[^A-Z0-9]/g,'');
  }
  function identity(value){
    const raw=text(value).toUpperCase().replace(/^SMDD[.\s-]*/,'');
    if(/^20\d{2}\s*#\s*\d+$/.test(raw))return 'YEAR:'+raw.replace(/\s/g,'').replace(/#0+(?=\d)/,'#');
    if(/^[\d\s-]+$/.test(raw)&&raw.replace(/\D/g,'').length>=6)return raw.replace(/\D/g,'');
    const n=normalize(value);return /[A-Z]/.test(n)&&n.length>=4?n:'';
  }
  function matches(record,query){
    if(!query)return true;
    // Linked pumps/jobs intentionally contain back-references. Search only scalar fields.
    return Object.values(record).filter(v=>typeof v==='string'||typeof v==='number').join(' ').toLowerCase().includes(query.toLowerCase());
  }
  function date(value){
    if(value==null||value==='')return '';
    if(typeof value==='number')return new Date(Date.UTC(1899,11,30)+value*86400000).toISOString().slice(0,10);
    const m=text(value).match(/^Date\((\d+),(\d+),(\d+)/);
    if(m)return new Date(Date.UTC(+m[1],+m[2],+m[3])).toISOString().slice(0,10);
    if(/^\d{4}-\d{2}-\d{2}/.test(text(value)))return text(value).slice(0,10);
    throw new Error('صيغة تاريخ غير صالحة: '+text(value));
  }
  function rows(kind,values){
    const s=specs[kind],seen=new Set();
    return values.map((r,i)=>{
      const o=Object.fromEntries(s.columns.map((k,j)=>[k,r[j]??'']));o.row=i+2;o.kind=kind;
      for(const k of ['date','start','finish','delivery'])if(k in o)o[k]=date(o[k]);
      for(const k of Object.keys(o))if(typeof o[k]==='string')o[k]=o[k].trim();
      const id=kind==='requirements'?o.sector:o.id;
      if(!id||seen.has(id))throw new Error('معرف مفقود أو مكرر في '+s.headers[0]+'، الصف '+o.row);seen.add(id);
      if(o.sector&&!sectors.includes(o.sector))throw new Error('قطاع غير معروف في الصف '+o.row);
      if(kind==='requirements')for(const k of needKeys){o[k]=o[k]===''?null:Number(o[k]);if(o[k]!==null&&(!Number.isInteger(o[k])||o[k]<0))throw new Error('الاحتياج يجب أن يكون عدداً صحيحاً أو خلية فارغة.');}
      return o;
    });
  }
  function parse(kind,response){
    const s=specs[kind];
    if(response?.status!=='ok'||!response.table?.rows)throw new Error('تعذر قراءة '+kind);
    if(s.headers.some((h,i)=>text(response.table.cols[i]?.label)!==h))throw new Error('تغيرت عناوين أعمدة سجل '+kind+'. راجع الشيت.');
    // Keep physical row numbers, including blank rows, for direct edit links.
    const all=response.table.rows.map((r,i)=>({r:s.columns.map((_,j)=>r.c?.[j]?.v??''),row:i+2})).filter(x=>x.r.some(v=>v!==''));
    const result=rows(kind,all.map(x=>x.r));result.forEach((r,i)=>r.row=all[i].row);return result;
  }
  const editUrl=(kind,row=1)=>'https://docs.google.com/spreadsheets/d/'+sheetId+'/edit#gid='+specs[kind].gid+'&range=A'+row+':'+(kind==='field'?'R':kind==='workshop'?'S':'L')+row;
  const age=(d,today)=>d?Math.floor((Date.parse(today)-Date.parse(d))/86400000):null;
  const active=p=>!['معادة','منقولة'].includes(p.deployment);
  const ready=c=>['جاهزة','تعمل'].includes(c);
  function build(data,today=day()){
    const field=data.field.map(p=>({...p,key:identity(p.asset),issues:[]}));
    const jobs=data.workshop.map(j=>({...j,key:identity(j.asset)}));
    const groups=new Map();
    for(const p of field)if(p.key&&active(p)){const list=groups.get(p.key)||[];list.push(p);groups.set(p.key,list);}
    const jobsByKey=new Map();
    for(const j of jobs)if(j.key&&j.state!=='ملغى'){const list=jobsByKey.get(j.key)||[];list.push(j);jobsByKey.set(j.key,list);}
    for(const p of field){
      p.conflicts=(groups.get(p.key)||[]).filter(q=>q.id!==p.id);
      p.jobs=(jobsByKey.get(p.key)||[]).sort((a,b)=>(b.date||b.start).localeCompare(a.date||a.start));
      const j=p.jobs[0];p.latestJob=j;
      // A newer workshop record invalidates an older site claim until a dated handover or later field check.
      p.workshopBlocks=!!(j&&(!p.date||(j.date||j.start)>=p.date)&&!(j.handover==='تم التسليم'&&j.delivery&&(!j.start||j.delivery>=j.start)));
      p.onsite=active(p)&&p.deployment==='بالموقع'&&!!p.date&&!!p.key&&!p.conflicts.length&&!p.workshopBlocks;
      p.ready=p.onsite&&ready(p.condition)&&!(j&&(j.date||j.start)>=p.date&&!ready(j.condition));
      if(!active(p))continue;
      if(!p.key)p.issues.push('استكمال رقم المضخة');
      if(p.conflicts.length)p.issues.push('حسم تكرار المضخة وموقعها');
      if(p.workshopBlocks)p.issues.push(j.state==='مكتمل'?'تأكيد إعادة المضخة من الورشة':'متابعة إصلاح المضخة');
      if(p.deployment!=='بالموقع'&&!p.workshopBlocks)p.issues.push('تأكيد الوجود بالموقع');
      if(!ready(p.condition))p.issues.push(['تحت الإصلاح','غير جاهزة'].includes(p.condition)?'معالجة عدم الجاهزية':'تأكيد الجاهزية التشغيلية');
      if(!p.location)p.issues.push('استكمال اسم الموقع');
      if(!p.date)p.issues.push('إدخال تاريخ التحقق');
      else if(age(p.date,today)>7)p.issues.push('تجديد الإفادة الميدانية');
    }
    for(const j of jobs){
      j.pumps=field.filter(p=>j.key&&p.key===j.key&&active(p));
      j.sectors=[...new Set([j.sector,...j.pumps.map(p=>p.sector)].filter(Boolean))];j.issues=[];
      if(j.state==='ملغى')continue;
      if(j.state!=='مكتمل')j.issues.push('استكمال العمل');
      if(j.state==='مكتمل'&&!j.finish)j.issues.push('تسجيل تاريخ الإنجاز');
      if(j.state==='مكتمل'&&j.handover!=='تم التسليم')j.issues.push('تأكيد التسليم أو الإغلاق');
      if(j.handover==='تم التسليم'&&(!j.delivery||!j.recipient))j.issues.push('استكمال تاريخ التسليم والمستلم');
      if(j.state!=='مكتمل'&&ready(j.condition))j.issues.push('مراجعة تعارض حالة العمل والجاهزية');
      if(!j.key&&/مضخة/.test(j.type))j.issues.push('استكمال رقم المعدة للربط');
    }
    const summary=sectors.map(id=>{
      const pumps=field.filter(p=>p.sector===id&&active(p));const req=data.requirements.find(r=>r.sector===id);
      const bySize=sizes.map((size,i)=>{
        const list=pumps.filter(p=>p.size===size),n=req?.[needKeys[i]]??null,onsite=list.filter(p=>p.onsite).length;
        return {size,need:n,listed:list.length,onsite,ready:list.filter(p=>p.ready).length,gap:n===null?null:Math.max(0,n-onsite),surplus:n===null?null:Math.max(0,onsite-n)};
      });
      const complete=bySize.every(s=>s.need!==null);
      return {id,pumps,req,bySize,complete,need:complete?bySize.reduce((n,s)=>n+s.need,0):null,onsite:pumps.filter(p=>p.onsite).length,ready:pumps.filter(p=>p.ready).length,reported:pumps.filter(p=>p.deployment==='بالموقع').length,gap:complete?bySize.reduce((n,s)=>n+s.gap,0):null,surplus:complete?bySize.reduce((n,s)=>n+s.surplus,0):null,workshop:pumps.filter(p=>p.workshopBlocks).length,date:pumps.map(p=>p.date).filter(Boolean).sort().at(-1)||'',issues:pumps.filter(p=>p.issues.length).length};
    });
    const actions=[];
    for(const s of summary)if(!s.complete||s.req?.notes)actions.push({id:'need-'+s.id,kind:'requirements',row:s.req?.row||1,sector:s.id,title:'احتياج '+s.id,owner:'منسق القطاع',reason:[!s.complete?'استكمال احتياج الموسم حسب المقاس':'مراجعة الاحتياج',s.req?.notes].filter(Boolean).join(' · '),priority:1,date:s.req?.date||''});
    for(const p of field)if(p.issues.length)actions.push({id:p.id,kind:'field',row:p.row,sector:p.sector,title:p.asset||'مضخة بلا رقم',owner:p.owner||'لم يحدد',reason:p.issues.join(' · '),priority:p.conflicts.length||p.workshopBlocks||['تحت الإصلاح','غير جاهزة'].includes(p.condition)?0:2,date:p.date});
    for(const j of jobs)if(j.issues.length)actions.push({id:j.id,kind:'workshop',row:j.row,sector:j.sectors.join('، '),title:j.asset||j.type,owner:j.team||'لم يحدد',reason:j.issues.join(' · '),priority:j.state!=='مكتمل'?0:1,date:j.date});
    actions.sort((a,b)=>a.priority-b.priority||a.date.localeCompare(b.date));
    return {field,jobs,summary,actions,today};
  }
  root.RainModel={sheetId,specs,sectors,sizes,needKeys,normalize,identity,matches,date,day,rows,parse,editUrl,age,build};
  if(typeof module!=='undefined')module.exports=root.RainModel;
})(globalThis);
