'use strict';
(function(root){
  const txt = v => String(v ?? '').trim();
  const code = v => txt(v).replace(/\s+/g,'').toUpperCase();
  const key = v => txt(v).normalize('NFKC').toUpperCase().replace(/GENSET(?=[\s/-]*\d)/g,'GEN').replace(/[\s\-–—./_#،]+/g,'');
  const round = n => +n.toFixed(6);
  const qty = v => txt(v)!=='' && Number.isFinite(+v) && +v>=0 ? +v : null;
  const sum = ns => !ns.length || ns.some(n=>n==null) ? null : round(ns.reduce((a,b)=>a+b,0));
  const unit = v => {
    const u = txt(v).toUpperCase();
    return ({'عدد':'NOS','لفة':'ROL','متر':'M','طقم':'SET','لتر':'L','كجم':'KG',PC:'NOS',PCS:'NOS',EA:'NOS',NO:'NOS',LTR:'L',ROLL:'ROL',MTR:'M'})[u]||u;
  };
  // Dates from GViz are Dubai wall times. Preserve time-of-day for same-day counts.
  function stamp(v) {
    if(typeof v==='number' && v>0)return Math.round((v-25569)*86400000);
    const d=/^Date\((\d+),\s*(\d+),\s*(\d+)(?:,\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*\d+)?)?\)$/.exec(txt(v));
    if(d)return Date.UTC(+d[1],+d[2],+d[3],+d[4]||0,+d[5]||0,+d[6]||0);
    const m=/^(\d\d)\/(\d\d)\/(\d{4})(?: (\d\d):(\d\d)(?::(\d\d))?)?$/.exec(txt(v));
    if(m)return Date.UTC(+m[3],+m[2]-1,+m[1],+m[4]||0,+m[5]||0,+m[6]||0);
    return /^\d{4}-\d{2}-\d{2}$/.test(txt(v)) ? Date.parse(v+'T00:00:00Z') : null;
  }
  const types = new Map([['صرف مخزني','issue'],['توريد مباشر','direct'],['استلام مخزني','in'],['مرتجع للمخزن','return'],['جرد المتاح','count']]);
  const cancelled = v => ['ملغى','cancelled'].includes(txt(v));
  const linesFor = (list,k) => list.filter(x=>x.type===k && x.valid);
  const total = (list,k) => round(linesFor(list,k).reduce((n,a)=>n+a.q,0));
  function reconcile(item,missing){
    const {moves,orders,stores,plants}=item;
    const active=orders.filter(o=>!o.off);
    const unitSet=new Set(active.map(o=>o.unit).filter(Boolean));
    item.mixed=unitSet.size>1;
    item.unitReview=new Set([...unitSet,item.catalogUnit,...plants.map(p=>p.unit),...item.prs.map(p=>p.unit)].filter(Boolean)).size>1;
    item.unit=unit(plants[0]?.unit)||active[0]?.unit||item.catalogUnit||item.prs[0]?.unit||item.cash[0]?.unit||'';
    item.ordered=item.mixed||missing.has('orders')?null:sum(active.map(o=>o.qty));
    item.received=item.mixed||missing.has('orders')?null:sum(active.map(o=>o.received));
    item.due=item.mixed||missing.has('orders')?null:sum(active.map(o=>o.due));
    item.someReceipt=active.some(o=>o.received>0);
    item.provisional=active.some(o=>o.provisional);
    const duplicate=plants.some((p,i)=>plants.some((q,j)=>j<i&&q.plant===p.plant));
    item.sap=duplicate?null:sum(plants.map(p=>p.free));
    item.onOrder=duplicate?null:sum(plants.map(p=>p.open));
    item.review=duplicate||item.mixed||item.unitReview;
    // A differently described battery code in petty cash is a reference, never a receipt.
    const models=s=>txt(s).toUpperCase().match(/\bN[- ]?\d{2,3}\b/g)?.map(code=>key(code))||[];
    const known=orders.map(o=>o.name).join(' ')+' '+item.name;
    item.conflict=item.cash.some(c=>models(c.name).some(n=>!models(known).includes(n)) && /\b(?:N[- ]?\d{2,3}|NP\s*\d)/i.test(known));
    item.review ||= item.conflict;
    const vouchers=new Map();
    for(const r of moves){
      if(r.state==='مؤكد'&&r.doc)vouchers.set(r.doc,(vouchers.get(r.doc)||0)+1);
    }
    for(const r of moves) {
      const supply=['issue','direct'].includes(r.type);
      r.pending=supply&&r.state==='مطلوب'&&r.check==='بانتظار الصرف'&&r.q>0;
      r.valid=r.state==='مؤكد'&&r.doc!==''&&vouchers.get(r.doc)===1&&r.at!=null&&
        !!r.type&&r.q!=null&&(r.type==='count'||r.q>0)&&(!supply||!!r.asset)&&
        (r.type!=='direct'||!!r.lpo)&&r.check===(r.type==='count'?'جرد معتمد':'موثق');
      r.review=r.check.startsWith('راجع')||(!r.valid&&!r.pending&&r.state!=='ملغى'&&r.check!=='قيد الطلب');
      r.unmatched=!!r.lpo&&!active.some(o=>o.lpo===r.lpo);
      item.review ||= r.review||r.unmatched;
    }
    const unavailable=missing.has('moves');
    item.pending=unavailable?null:round(moves.filter(r=>r.pending).reduce((n,r)=>n+r.q,0));
    item.issued=unavailable?null:total(moves,'issue');
    item.direct=unavailable?null:total(moves,'direct');
    item.returned=unavailable?null:total(moves,'return');
    item.used=unavailable?null:round(item.issued+item.direct);
    const map=new Map();
    for(const r of moves.filter(m=>m.asset&&['issue','direct','return'].includes(m.type)&&m.state!=='ملغى')){
      const a=key(r.asset);
      if(!map.has(a))map.set(a,{asset:r.asset,issue:0,direct:0,returned:0,pending:0});
      const eq=map.get(a);
      if(r.pending)eq.pending=round(eq.pending+r.q);
      if(r.valid){const kind=r.type==='return'?'returned':r.type;eq[kind]=round(eq[kind]+r.q);}
    }
    item.equipment=[...map.values()];
    // Opening stock must be a verified count. Do not add cumulative LPO receipts to it.
    const counts=linesFor(moves,'count').sort((a,b)=>b.at-a.at);
    let base=counts[0];
    const validStocks=stores.length && stores.every(s=>s.checked&&s.available!=null&&s.at!=null);
    if(validStocks&&stores.every(s=>s.at===stores[0].at)&&(!base||stores[0].at>base.at)){
      base={at:stores[0].at,q:sum(stores.map(s=>s.available)),physical:true};
    }
    item.base=base;
    item.balance=null;
    item.delta=0;
    const stockMoves=moves.filter(m=>m.valid&&['in','issue','return'].includes(m.type));
    if(base&&!unavailable){
      const ambiguous=counts.filter(c=>c.at===base.at).length>1||stockMoves.some(m=>
        base.physical?Math.floor(m.at/86400000)===Math.floor(base.at/86400000):m.at===base.at);
      item.delta=round(stockMoves.filter(m=>m.at>base.at).reduce((n,m)=>n+(m.type==='issue'?-m.q:m.q),0));
      const result=round(base.q+item.delta);
      if(ambiguous||result<0||moves.some(r=>r.review)||item.unitReview||item.conflict)item.review=true;
      else item.balance=result;
    }
    item.missingSAP=item.sap==null||item.onOrder==null;
    item.priority=item.missingSAP&&(item.someReceipt||item.pending>0||item.used>0);
    item.rank=item.pending>0?0:item.used>0?1:plants.length?2:item.someReceipt?3:item.review?4:active.length?5:item.prs.length?6:7;
  }
  function build(data={}){
    const items=new Map(), assets=new Map(), failures=new Set(data.failed||[]);
    const get=v=>{
      const id=code(v);
      if(!id||!(/^[A-Z0-9_./-]+$/.test(id)))return null;
      if(!items.has(id))items.set(id,{code:id,name:'',spec:'',group:'',moves:[],orders:[],prs:[],plants:[],stores:[],cash:[]});
      return items.get(id);
    };
    const byTask=new Map((data.main||[]).map(r=>[txt(r[0]),{title:txt(r[1]),state:txt(r[2]),pr:txt(r[3])}]));
    const byOrder=new Map((data.orders||[]).map(r=>[txt(r[0]),{task:byTask.get(txt(r[1])),state:txt(r[2])}]));
    for(const [id,asset,type] of data.assets||[]){
      if(!txt(asset))continue;
      const k=key(asset);
      assets.set(k,assets.has(k)?null:{id:txt(id),name:txt(asset),type:txt(type)});
    }
    for(const [local,group,name,spec,pn,measure,sap] of data.catalog||[]){
      if(!code(sap)&&!/^\d+$/.test(code(local)))continue; // templates, temporary references and demand groups
      const it=get(sap||local); if(!it)continue;
      Object.assign(it,{local:txt(local),group:txt(group),name:txt(name),spec:txt(spec),part:txt(pn),catalogUnit:unit(measure)});
    }
    for(const [id,raw,name,measure,place,available,date,status,kind] of data.stores||[]){
      if(!/^\d+$/.test(code(raw))&&!items.has(code(raw)))continue;
      const it=get(raw);if(!it)continue;
      it.name ||=txt(name);
      it.stores.push({id,place:txt(place),available:qty(available),at:stamp(date),checked:status==='مدقق'&&kind==='فعلية'});
    }
    for(const [raw,name,type,u,plant,free,open,distribution,date,entered,file] of data.sap||[]){
      const it=get(raw); if(!it)continue;
      it.name ||=txt(name);
      it.plants.push({type:txt(type),unit:unit(u),plant:txt(plant),free:qty(free),open:qty(open),distribution:txt(distribution),at:stamp(date),entered:stamp(entered),file:txt(file)});
    }
    const seenOrders=new Set();
    for(const [number,line,raw,name,u,ordered,received,,date,note] of data.lines||[]){
      const it=get(raw);if(!it||!txt(number))continue;
      const lpo=txt(number), ref=byOrder.get(lpo), pr=ref?.task?.pr||'';
      const ident=lpo+'/'+txt(line);
      if(seenOrders.has(ident))throw Error('duplicate-line');
      seenOrders.add(ident);
      const count=qty(ordered),got=qty(received);
      const off=cancelled(ref?.state)||cancelled(ref?.task?.state);
      const closed=['مغلق — المتبقي غير مستلم','closed_unreceived'].includes(ref?.state);
      const provisional=/مبدئي|مقابل الطلب|المطلوبة (?:من|بحسب) PR|لحين مطابقة نسخة/.test(txt(note));
      it.name ||=txt(name);
      it.orders.push({lpo,pr,line:txt(line),name:txt(name),unit:unit(u),qty:count,received:got,at:stamp(date),
        due:closed?0:got==null||count==null||got>count?null:round(count-got),off,closed,provisional});
    }
    for(const [pr,line,raw,u,n,,name] of data.requests||[]){
      const it=get(raw);if(!it||!txt(pr))continue;
      it.name ||=txt(name);
      it.prs.push({pr:txt(pr),line:txt(line),unit:unit(u),qty:qty(n)});
    }
    // Petty cash line items provide references only. Never equate payment with use.
    for(const [ref,name,asset,n,u,raw] of data.cash||[]){
      if(!/^\d{8}$/.test(code(raw))||txt(u)==='خدمة')continue;
      const it=get(raw);it.name ||=txt(name);
      it.cash.push({ref:txt(ref),name:txt(name),asset:txt(asset),q:qty(n),unit:unit(u)});
    }
    for(const [raw,lpo,type,n,state,asset,request,execution,doc,check,impact,note,task] of data.moves||[]){
      const it=get(raw);if(!it)continue;
      const match=assets.get(key(asset));
      it.moves.push({type:types.get(txt(type)),lpo:txt(lpo),q:qty(n),state:txt(state),asset:match?.name||txt(asset),
        original:txt(asset),request:stamp(request),at:stamp(execution),doc:txt(doc),check:txt(check),task:txt(task)});
    }
    for(const it of items.values()){
      reconcile(it,failures);
      it.search=[it.code,it.name,it.spec,it.part,it.group,it.local,...it.orders.flatMap(o=>[o.name,o.lpo,o.pr]),
        ...it.prs.map(p=>p.pr),...it.cash.flatMap(c=>[c.ref,c.name,c.asset]),...it.moves.flatMap(m=>[m.asset,m.original,m.lpo,m.doc,m.task]),
        ...it.plants.flatMap(p=>[p.distribution,p.type])].filter(Boolean).map(key);
    }
    const list=[...items.values()].sort((a,b)=>a.rank-b.rank||a.code.localeCompare(b.code));
    return {items,list,assets,failures};
  }
  function filtered(data,filter='',search='',scope={}){
    const q=key(search),asset=key(scope.asset);
    return data.list.filter(it=>{
      if(scope.lpo && !it.orders.some(o=>o.lpo===scope.lpo)&&!it.moves.some(m=>m.lpo===scope.lpo))return false;
      if(scope.pr && !it.prs.some(p=>p.pr===scope.pr)&&!it.orders.some(o=>o.pr===scope.pr))return false;
      if(asset && !it.moves.some(m=>key(m.asset)===asset))return false;
      if(q && !it.search.some(s=>s.includes(q)))return false;
      switch(filter){
        case 'priority':return it.priority;
        case 'missing':return it.missingSAP;
        case 'count':return it.balance==null;
        case 'orders':return it.orders.length||it.prs.length;
        case 'pending':return it.pending>0;
        case 'issued':return it.used>0;
        case 'review':return it.review;
        case 'sap':return it.plants.length;
        default:return true;
      }
    });
  }
  root.WorkshopInventory={build,filtered,key,code,txt,stamp,unit};
})(globalThis);
