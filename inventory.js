'use strict';
(() => {
  const $=id=>document.getElementById(id), M=window.WorkshopInventory, S=window.WorkshopSheets;
  const params=new URLSearchParams(location.search);
  let en=false, cfg, data, busy=false, refreshed, failure=false;
  try {en=localStorage.getItem('workshop-language')==='en';}catch{}
  const t=(ar,eng)=>en?eng:ar;
  const h=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const b=v=>'<bdi>'+h(v)+'</bdi>';
  const n=x=>x==null?'—':new Intl.NumberFormat('en-GB',{maximumFractionDigits:6}).format(x);
  const unit=u=>en?u:({NOS:'عدد',SET:'طقم',ROL:'لفة',L:'لتر',M:'متر',KG:'كجم'})[u]||u;
  const date=(v,clock=false)=>v==null?'—':new Date(v).toLocaleString('en-GB',{timeZone:'UTC',day:'2-digit',month:'2-digit',year:'numeric',...(clock?{hour:'2-digit',minute:'2-digit'}:{})});
  const localLink=(page,p,value,title,hash='')=>'<a href="./'+page+'.html?'+new URLSearchParams({[p]:String(value)})+hash+'">'+b(title)+'</a>';
  const purchase=(number,type)=>number?localLink('index','purchase',number,type+' '+number,'#procurement'):'—';
  const equipment=v=>v?'<button class="textlink" data-asset="'+h(v)+'">'+b(v)+'</button>':'—';
  const external=(url,title)=>'<a href="'+h(url)+'" target="_blank" rel="noopener noreferrer">'+h(title)+' ↗</a>';
  const sheet=(id,range='')=>'https://docs.google.com/spreadsheets/d/'+encodeURIComponent(cfg.spreadsheetId)+'/edit#gid='+id+(range?'&range='+range:'');
  const badge=(s,cls='')=>'<span class="tag '+cls+'">'+h(s)+'</span>';
  const ttl=it=>it.name||t('الوصف غير مسجل','Description missing');
  const moneyless=x=>x==null?'<span class="muted">—</span>':b(n(x));
  const stat=(title,amount,comment,style='')=>'<div class="stat '+style+'"><span>'+title+'</span><strong>'+amount+'</strong><small>'+comment+'</small></div>';
  const row=cells=>'<tr>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>';
  const table=(labels,rows)=>'<div class="tablebox" tabindex="0"><table><thead><tr>'+labels.map(s=>'<th scope="col">'+s+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row).join('')+'</tbody></table></div>';
  const section=(title,html,extra='')=>'<section class="part"><div class="parthead"><h4>'+title+'</h4>'+extra+'</div>'+html+'</section>';
  const msg=text=>'<p class="muted">'+text+'</p>';
  const options=['all','pending','issued','orders','sap','priority','missing','count','review'];
  const names=()=>({all:t('كل الأصناف','All items'),pending:t('بانتظار الصرف','Pending issue'),issued:t('صُرف فعلياً','Issued'),orders:t('لها طلب أو أمر','PR or LPO'),sap:t('لها كشف SAP','SAP on file'),priority:t('أولوية استكمال SAP','Priority SAP gaps'),missing:t('ينقصها كشف SAP','Missing SAP'),count:t('رصيد الإدارة غير مؤكد','Unknown department stock'),review:t('تحتاج مراجعة','Review')});
  let mode=params.get('view')==='table'?'table':'detail', filter=options.includes(params.get('filter'))?params.get('filter'):'all';
  if(['missing','priority','review'].includes(filter))mode='table';
  let selected=M.code(params.get('item')), scope={}, page=0, list=[], perPage=25;
  for(const k of ['pr','lpo','asset'])if(params.get(k))scope[k]=params.get(k).trim().slice(0,100);
  $('search').value=(params.get('q')||'').slice(0,100);
  function schema(){
    return {
      sap:[cfg.sapSnapshotSheetId,'A1:L5001','*','كود الصنف','ملاحظات',12],
      moves:[cfg.inventorySheetId,'A6:M10005','*','كود الصنف','معرّف المتابعة',13],
      orders:[cfg.orderSheetId,'A1:G5001','A,B,G','رقم LPO','حالة الأمر',3],
      lines:[cfg.deliverySheetId,'A1:J20001','*','رقم LPO','ملاحظات',10],
      requests:[cfg.requestLineSheetId,'A1:G20001','*','رقم PR','وصف الصنف',7],
      main:[cfg.mainSheetId,'A1:H5001','A,B,D,H','معرّف البند','رقم PR',4],
      cash:[cfg.inventoryCashId,'A5:K5001','A,C,D,E,J,K','رقم الطلب والسنة','رقم المخزن',6],
      catalog:[cfg.inventoryCatalogId,'A1:N10001','A,B,C,D,E,J,N','كود الصنف','كود SAP',7,true],
      stores:[cfg.inventoryStockId,'A1:V10001','A,B,C,F,G,M,N,R,V','معرف سجل المورد','نوع البيانات',9,true],
      assets:[cfg.inventoryEquipmentId,'A1:C5001','*','معرف السجل','نوع المعدة',3,true]
    };
  }
  async function read([gid,range,columns,first,last,width,ready]){
    const response=await S.query(ready?cfg.readinessSpreadsheetId:cfg.spreadsheetId,gid,range,22000,'select '+columns+' where A is not null');
    const cols=response.table?.cols;
    if(response.status!=='ok'||cols?.length!==width||M.txt(cols[0].label)!==first||M.txt(cols[width-1].label)!==last)throw Error('schema');
    return response.table.rows.map(r=>cols.map((_,i)=>r.c?.[i]?.v??null)).filter(r=>M.txt(r[0]));
  }
  function sync(){
    const labels={sap:'SAP',moves:t('حركات المخزون','Movements'),orders:'LPO',lines:t('بنود التوريد','Deliveries'),requests:'PR',main:t('المتابعات','Follow-ups'),cash:t('النثريات','Petty cash'),catalog:t('الدليل','Catalogue'),stores:t('الجرد','Stock counts'),assets:t('المعدات','Equipment')};
    $('reload').disabled=busy;
    $('sync').textContent=busy?t('جارٍ تحديث السجل…','Refreshing…'):!data?t('تعذّرت القراءة','Unable to load'):t('آخر قراءة بتوقيت الإمارات  ','Last read in Dubai  ')+refreshed;
    const issues=data?[...data.failures].map(k=>labels[k]).join(' · '):'';
    $('warning').hidden=!failure&&!issues;
    $('warning').textContent=failure?(data?t('تعذّر التحديث. آخر قراءة محفوظة معروضة.','Refresh failed. Showing the previous reading.'):t('تعذّرت قراءة السجلات. استخدم زر التحديث للمحاولة مجدداً.','Could not read the registers. Try Refresh.')):t('قراءة جزئية. تعذّر تحميل ','Partial data. Unavailable sources · ')+issues;
  }
  async function refresh(){
    if(busy)return;
    busy=true;sync();
    try{
      if(!cfg){
        const res=await fetch('./sheets-config.json?t='+Date.now(),{cache:'no-store'});
        if(!res.ok)throw Error('config');
        cfg=await res.json();
      }
      const input={failed:[]};
      await Promise.all(Object.entries(schema()).map(async ([k,s])=>{
        try{input[k]=await read(s);}catch{input.failed.push(k);}
      }));
      if(input.failed.length===Object.keys(schema()).length)throw Error('unavailable');
      const fresh=M.build(input);
      if(!fresh.list.length||(data && input.failed.some(x=>!data.failures.has(x))))throw Error('incomplete');
      data=fresh;failure=false;
      refreshed=new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Dubai',hour:'2-digit',minute:'2-digit'});
      $('desk').hidden=false;
      $('ledger').href=sheet(cfg.inventorySheetId);$('ledger').hidden=false;
      if(selected&&!data.items.has(selected)&&!$('search').value)$('search').value=selected;
      render();
    }catch(err){failure=true;console.warn('Inventory refresh:',err.message);}
    finally{busy=false;sync();}
  }

  function orderView(it){
    const direct=(lpo,k)=>it.used==null?null:it.moves.filter(m=>m.valid&&m.type===k&&m.lpo===lpo).reduce((n,m)=>n+m.q,0);
    const sections=[];
    const totals=new Set();
    if(it.orders.length){
      const rows=it.orders.map(o=>{
        const first=!totals.has(o.lpo);
        totals.add(o.lpo);
        return ['<strong>'+purchase(o.lpo,'LPO')+'</strong><small>'+purchase(o.pr,'PR')+'</small>',
          b(o.line)+' · '+h(unit(o.unit))+(o.off?badge(t('ملغى','Cancelled')):o.closed?badge(t('مغلق','Closed')):o.provisional?badge(t('مبدئي','Provisional'),'warn'):''),
          n(o.qty),n(o.received)+(o.at?'<small>'+b(date(o.at))+'</small>':''),o.off||o.closed?'—':n(o.due),first?n(direct(o.lpo,'issue')):'↳',first?n(direct(o.lpo,'direct')):'↳'];
      });
      sections.push(table([t('الأمر والطلب','LPO / PR'),t('البند والوحدة','Line / unit'),t('الكمية','Ordered'),t('المستلم','Received'),t('المتبقي','Due'),t('صرف مخزني','From stock'),t('مباشر','Direct')],rows));
      if(it.provisional)sections.push(msg(t('الرصيد المبدئي محسوب مقابل كمية الطلب حتى مطابقة أمر الشراء.','Provisional quantities use the PR until the LPO is verified.')));
      if(it.orders.length>1)sections.push(msg(t('الصرف لكل أمر يُعرض مرة واحدة بجانب أول بند له.','Issues per order appear once, beside its first line.')));
    }
    if(it.prs.length)sections.push('<div class="prrefs">'+it.prs.map(p=>'<span>'+purchase(p.pr,'PR')+' · '+t('البند ','Line ')+b(p.line)+' · '+t('المطلوب ','Requested ')+b(n(p.qty))+' '+h(unit(p.unit))+'</span>').join('')+'</div>');
    if(!sections.length)sections.push(msg(t('لا توجد بنود شراء مرتبطة بالكود في السجل المتاح.','No matching purchase lines in the loaded records.')));
    if(it.cash.length)sections.push('<details><summary>'+t('مراجع النثريات','Petty cash references')+' ('+it.cash.length+')</summary>'+
        msg(t('هذه الكميات مطلوبة. إثبات الصرف من سجل الحركات فقط.','These are requests. Only documented issues in the movement log count.'))+
        table([t('الطلب','Request'),t('الوصف','Description'),t('الجهة أو المعدة','Recipient or equipment'),t('المطلوب','Requested')],it.cash.map(c=>{
          const match=c.ref.match(/SMRF-(\d+)\s*\((\d{4})\)/i);
          const link=match?localLink('index','smrf',match[1]+'-'+match[2],c.ref,'#purchase-orders'):b(c.ref);
          return [link,b(c.name),b(c.asset||'—'),n(c.q)+' '+h(unit(c.unit))];
        }))+'</details>');
    return section(t('طلبات الشراء والتوريد','Purchase requests & deliveries'),sections.join(''),external(sheet(cfg.deliverySheetId),t('بنود التوريد','Delivery lines')));
  }
  function issueView(it){
    const labels={issue:t('صرف مخزني','Warehouse issue'),direct:t('توريد مباشر','Direct issue'),return:t('مرتجع للمخزن','Stock return'),in:t('استلام مخزني','Stock receipt'),count:t('جرد المتاح','Available count')};
    let rows=[...it.moves].sort((a,b)=>(b.at||b.request||0)-(a.at||a.request||0));
    const html=[];
    if(it.equipment.length){
      const groups=it.equipment.map(a=>{
        const asset=data.assets.get(M.key(a.asset));
        const link=asset?'<small>'+localLink('readiness','asset',asset.name,t('بطاقة المعدة','Equipment record'))+'</small>':'';
        return [equipment(a.asset)+link,n(a.pending),n(a.issue),n(a.direct),'<strong>'+n(a.issue+a.direct)+'</strong>',n(a.returned)];
      });
      html.push(table([t('المعدة أو الجهة','Equipment or recipient'),t('معلّق','Pending'),t('مخزني','Stock'),t('مباشر','Direct'),t('إجمالي الصرف','Total issued'),t('المرتجع','Returned')],groups));
    }
    if(rows.length){
      const status=r=>r.pending?badge(t('بانتظار الصرف','Pending issue'),'warn'):r.valid?badge(t('موثّق','Recorded'),'ok'):r.review?badge(t('مراجعة','Review'),'bad'):badge(r.state==='ملغى'?t('ملغى','Cancelled'):t('مطلوب','Requested'));
      html.push('<h5>'+t('سجل الحركات','Movement history')+'</h5>'+table([t('التاريخ','Date'),t('الحركة','Movement'),t('المعدة أو الجهة','Equipment or recipient'),t('الكمية','Qty'),t('الحالة','Status'),t('السند','Voucher'),'LPO'],
        rows.map(r=>[b(date(r.at||r.request))+'<small>'+(r.at?t('تنفيذ','Executed'):t('طلب','Requested'))+'</small>',labels[r.type]||'—',b(r.original||'—'),n(r.q),status(r)+(r.unmatched?'<small>'+t('أمر غير مطابق','Unmatched order')+'</small>':''),b(r.doc||'—'),purchase(r.lpo,'LPO')])));
    } else html.push(msg(data.failures.has('moves')?t('تعذّرت قراءة الحركات.','Movement log unavailable.'):t('لا توجد حركات مسجلة لهذا الصنف.','No movements logged for this item.')));
    return section(t('الصرف حسب المعدة','Issues by equipment'),html.join(''),external(sheet(cfg.inventorySheetId),t('سجل الصرف','Movement log')));
  }
  function detail(it){
    const has=it.plants.length;
    const missing=t('غير مؤكد','Unknown');
    const top='<div class="itemhead"><div><div class="itemcode">'+b(it.code)+' · '+h(unit(it.unit)||'—')+'</div><h3>'+b(ttl(it))+'</h3></div>'+
      (it.local?localLink('resources','item',it.local,t('بطاقة الصنف','Catalogue entry')):'')+'</div>';
    const stats='<div class="stats">'+
      stat(t('رصيد الإدارة المتاح','Department available'),it.balance==null?'<em>'+missing+'</em>':n(it.balance),it.base?t('جرد ','Count ')+b(date(it.base.at))+' · '+n(it.base.q):t('بانتظار جرد المتاح','Verified count needed'),'hero')+
      stat(t('إجمالي المصروف','Total issued'),n(it.used),t('مخزن ','Stock ')+n(it.issued)+' · '+t('مباشر ','Direct ')+n(it.direct))+
      stat(t('بانتظار الصرف','Pending issue'),n(it.pending),t('دون خصم الرصيد','No stock deduction'),it.pending?'attention':'')+
      stat(t('المتبقي للتوريد','LPO outstanding'),n(it.due)+(it.provisional?'*':''),t('مستلم ','Received ')+n(it.received)+t(' من ',' of ')+n(it.ordered))+'</div>';
    const sap=has?it.plants.map(p=>'<div class="plant">'+
      '<div><small>'+t('غير مقيّد','Unrestricted')+'</small><strong>'+n(p.free)+'</strong></div>'+
      '<div><small>'+t('تحت الطلب','On order')+'</small><strong>'+n(p.open)+'</strong></div>'+
      '<div class="bins"><small>'+t('توزيع المخازن','Storage locations')+'</small><strong>'+b(p.distribution||'—')+'</strong></div>'+
      '<div><small>'+t('المصنع ونوع المادة','Plant / type')+'</small>'+b((p.plant||'—')+' · '+(p.type||'—'))+'</div></div>'+
      '<p class="muted">'+b(p.file)+' · '+(p.at?t('تاريخ الكشف ','Snapshot ')+b(date(p.at)):t('تاريخ الكشف غير مذكور','Undated snapshot'))+(p.entered?' · '+t('أُدخل ','Entered ')+b(date(p.entered)):'')+'</p>').join(''):
      msg(data.failures.has('sap')?t('تعذّرت قراءة كشوف SAP.','Could not read SAP snapshots.'):t('ينقصنا كشف SAP لهذا الكود.','SAP snapshot needed for this code.'));
    let alert='';
    if(it.review)alert='<div class="warning">'+(it.conflict?t('وصف البطارية في النثريات يختلف عن أمر التوريد. طابق الكود والموديل في SAP قبل اعتماد الصرف.','Petty cash and purchase order battery models differ. Verify the SAP identity before issuing.'):it.unitReview?t('تختلف الوحدات. راجع البنود كلٌ على حدة.','Units differ. Check individual lines.'):t('راجع تكرار السند أو مطابقة الأمر أو توقيت الجرد والكميات.','Check voucher duplication, order matching, count time and quantities.'))+'</div>';
    return top+stats+alert+
      section(t('SAP على مستوى البلدية','Municipality-wide SAP'),sap,external(sheet(cfg.sapSnapshotSheetId),t('كشوف SAP','SAP snapshots')))+
      issueView(it)+orderView(it)+
      msg(t('المصروف يشمل الصرف المخزني والتوريد المباشر الموثّقين قبل طرح المرتجع. الصفر يعني عدم وجود صرف موثّق في السجل. الشرطة تعني عدم توفر الكمية.','Issued is gross documented warehouse plus direct issues, before returns. Zero means none documented. A dash means unavailable.'));
  }

  function itemButton(it){
    const top=it.pending>0?badge(t('مطلوب ','Pending ')+n(it.pending),'warn'):it.review?badge(t('مراجعة','Review'),'bad'):it.plants.length?badge('SAP','ok'):'';
    return '<button class="pick" data-code="'+h(it.code)+'" aria-pressed="'+(selected===it.code)+'"><span>'+b(it.code)+top+'</span>'+
      '<strong>'+b(ttl(it))+'</strong><small>'+t('المصروف ','Issued ')+n(it.used)+' · '+t('المتاح ','Available ')+n(it.balance)+' · '+t('باقي التوريد ','Due ')+n(it.due)+'</small></button>';
  }
  function grid(items){
    return table([t('الصنف','Item'),t('الوحدة','Unit'),t('رصيد SAP','SAP stock'),t('تحت الطلب SAP','SAP on order'),t('كمية الأمر','Ordered'),t('المستلم','Received'),t('باقي التوريد','Due'),t('المعلّق','Pending'),t('من المخزن','Stock issue'),t('مباشر','Direct'),t('إجمالي الصرف','Total issued'),t('متاح الإدارة','Dept. available'),t('المعدة أو الجهة','Equipment / recipient')],
      items.map(it=>['<button class="item-link" data-code="'+h(it.code)+'">'+b(it.code)+'<small>'+b(ttl(it))+'</small></button>'+(it.review?badge(t('مراجعة','Review'),'bad'):''),
        h(unit(it.unit)||'—'),n(it.sap),n(it.onOrder),n(it.ordered),n(it.received),n(it.due)+(it.provisional?'*':''),n(it.pending),n(it.issued),n(it.direct),'<strong>'+n(it.used)+'</strong>',moneyless(it.balance),
        it.equipment.map(e=>equipment(e.asset)+' ('+n(e.issue+e.direct)+')').join('<br>')||'—']))+
        msg(t('الكميات حسب الوحدة. النجمة تعني رصيداً مبدئياً مقابل الطلب. الصفر في الصرف يعني عدم وجود صرف موثّق هنا. الشرطة تعني أن الكمية غير متاحة.','Quantities use the indicated unit. * Provisional against PR. Zero issued means none documented here. A dash means unavailable.'));
  }
  function pager(){
    const pages=Math.ceil(list.length/perPage);
    return pages<2?'':'<div class="pager"><button class="btn" data-step="-1" '+(!page?'disabled':'')+'>'+t('السابق','Previous')+'</button><bdi>'+(page+1)+' / '+pages+'</bdi><button class="btn" data-step="1" '+(page+1>=pages?'disabled':'')+'>'+t('التالي','Next')+'</button></div>';
  }
  function render(){
    if(!data)return;
    const q=$('search').value;
    list=M.filtered(data,filter,q,scope);
    const pos=list.findIndex(it=>it.code===selected);
    if(pos<0)selected=list[0]?.code||'';
    if(mode==='detail'&&pos>=0)page=Math.floor(pos/perPage);
    if(page*perPage>=list.length)page=0;
    const slice=list.slice(page*perPage,(page+1)*perPage);
    const o=names();
    $('filters').innerHTML=options.map(k=>{
      const count=M.filtered(data,k,q,scope).length;
      const disabled=(data.failures.has('sap')&&['sap','priority','missing'].includes(k))||
        (data.failures.has('moves')&&['issued','pending','count'].includes(k));
      return '<button class="'+(k==='priority'?'priority':'')+'" data-filter="'+k+'" aria-pressed="'+(filter===k)+'" '+(disabled?'disabled':'')+'>'+o[k]+' <bdi>'+(disabled?'—':count)+'</bdi></button>';
    }).join('');
    $('scope').innerHTML=Object.entries(scope).map(([k,v])=>'<button class="scope" data-drop="'+k+'">'+({asset:t('المعدة','Equipment'),lpo:'LPO',pr:'PR'})[k]+' '+b(v)+' ×</button>').join('');
    const gaps=['priority','missing','count'].includes(filter);
    $('gap').hidden=!gaps||!list.length;
    $('gap').innerHTML='<div><strong>'+o[filter]+'</strong><p>'+(filter==='count'?t('نحتاج رصيد الإدارة بعد المحجوز ووقت الجرد ومرجعه، ثم سندات الصرف حسب المعدة.','Provide the department count net of reservations, time, reference and subsequent vouchers by asset.'):t('أرسل كشف SAP لكل كود أو كشفاً مجمّعاً يبيّن غير المقيّد وتحت الطلب والمخازن وتاريخ الكشف.','Provide a combined or per-code SAP report with unrestricted and on-order quantities, locations and snapshot date.'))+'</p></div><button class="btn" id="copy">'+t('نسخ الأكواد','Copy codes')+' ('+list.length+')</button>';
    $('result').innerHTML='<strong>'+n(list.length)+'</strong> '+t('صنف','items')+
      (scope.asset?' · '+b(scope.asset)+' · '+t('الكميات الإجمالية تخص الصنف. راجع صف المعدة لحصتها.','Totals cover the item. See the equipment row for its share.'):'');
    for(const el of document.querySelectorAll('[data-mode]'))el.setAttribute('aria-pressed',String(el.dataset.mode===mode));
    const show=list.length&&mode==='detail';
    $('list').hidden=$('detail').hidden=!show;
    $('grid').hidden=mode!=='table'||!list.length;
    $('empty').hidden=!!list.length;
    $('empty').innerHTML=scope.asset?t('لا توجد حركة مسجّلة لهذه المعدة ضمن الاختيار.','No matching movements for this equipment.'):t('لا توجد أصناف مطابقة. جرّب الكود أو امسح الفلاتر.','No matching items. Try an item code or clear the filters.');
    const oldList=$('list').querySelector('.choices'), top=oldList?.scrollTop||0,left=oldList?.scrollLeft||0;
    $('list').innerHTML=show?'<div class="choices">'+slice.map(itemButton).join('')+'</div>'+pager():'';
    if(show){const choices=$('list').querySelector('.choices');choices.scrollTop=top;choices.scrollLeft=left;}
    $('detail').innerHTML=show?detail(data.items.get(selected)):'';
    $('grid').innerHTML=!$('grid').hidden?grid(slice)+pager():'';
    $('sources').innerHTML=[external(sheet(cfg.inventorySheetId),t('المخزون والصرف','Inventory & issues')),external(sheet(cfg.sapSnapshotSheetId),t('أرصدة SAP','SAP snapshots')),external(sheet(cfg.deliverySheetId),t('بنود التوريد','Delivery lines'))].join(' · ');
  }
  function update(){
    render();
    const state=new URLSearchParams(scope);
    if(filter!=='all')state.set('filter',filter);
    if(mode==='table')state.set('view','table');
    if($('search').value)state.set('q',$('search').value);
    if(mode==='detail'&&selected)state.set('item',selected);
    history.replaceState(null,'',location.pathname+(state.size?'?'+state:''));
  }
  function reset(){
    page=0;selected='';scope={};filter='all';$('search').value='';
  }
  function translate(){
    document.documentElement.lang=en?'en':'ar';document.documentElement.dir=en?'ltr':'rtl';
    document.title=t('المخزون والصرف | شعبة ورشة الديزل','Inventory & issues | Diesel Workshop');
    document.querySelectorAll('[data-en]').forEach(e=>{e.dataset.ar||=e.textContent;e.textContent=en?e.dataset.en:e.dataset.ar;});
    document.querySelectorAll('[data-lang]').forEach(e=>e.setAttribute('aria-pressed',String(e.dataset.lang===document.documentElement.lang)));
    $('search').placeholder=t('ابحث بالكود، الاسم، رقم المعدة، PR أو LPO','Item code, name, equipment, PR or LPO');
    $('search').setAttribute('aria-label',$('search').placeholder);
  }
  $('search').addEventListener('input',()=>{selected='';page=0;update();});
  $('reload').addEventListener('click',refresh);
  document.addEventListener('click',async e=>{
    const btn=e.target.closest('button');if(!btn)return;
    const d=btn.dataset;
    if(d.lang){en=d.lang==='en';try{localStorage.setItem('workshop-language',d.lang);}catch{}translate();sync();render();return;}
    if(!data)return;
    if(btn.id==='copy'){
      const codes=list.map(it=>it.code).join('\n');
      try{await navigator.clipboard.writeText(codes);btn.textContent=t('تم النسخ','Copied');}
      catch{const area=document.createElement('textarea');area.readOnly=true;area.value=codes;$('gap').append(area);area.select();}
      return;
    }
    if(btn.id==='reset')reset();
    else if(d.filter){filter=d.filter;page=0;selected='';if(['priority','missing','count','review'].includes(filter))mode='table';}
    else if(d.code){selected=d.code;mode='detail';}
    else if(d.asset){reset();scope.asset=d.asset;mode='table';}
    else if(d.drop){delete scope[d.drop];selected='';page=0;}
    else if(d.mode)mode=d.mode;
    else if(d.step){page+=Number(d.step);selected=list[page*perPage]?.code||'';}
    else return;
    update();
    if(d.code){$('detail').focus({preventScroll:true});if(matchMedia('(max-width:780px)').matches||$('detail').getBoundingClientRect().top<0)$('detail').scrollIntoView({block:'start'});}
    if(d.asset||d.step)$('result').scrollIntoView({block:'start'});
  });
  translate();refresh();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  setInterval(()=>{if(!document.hidden&&!document.querySelector('#desk details[open]')&&!document.querySelector('#desk :focus'))refresh();},120000);
})();
