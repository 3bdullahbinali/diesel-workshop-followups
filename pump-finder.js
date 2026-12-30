/* Shared lookup: the current ledger, sector observations and workshop reports. */
(()=>{
  'use strict';
  const host=document.getElementById('pump-finder'),M=window.WorkshopPumpFinderModel;
  if(!host||!M||document.documentElement.classList.contains('archive-mode'))return;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let language=window.WorkshopI18n?.language||'ar',config=null,busy=false,records=[],problems=[],lastRead='',query=new URLSearchParams(location.search).get('pump')||'',limit=8;
  const requestedScope=new URLSearchParams(location.search).get('ownership');
  let scope=['owned','rental','pending','reports'].includes(requestedScope)?requestedScope:'all',browsing=scope!=='all';
  const snapshots={fleet:[],field:[],workshop:[]};
  const t=(ar,en)=>language==='en'?en:ar;
  const tr=value=>language!=='en'?value:({'قطع غيار غير متوفرة':'Spare parts unavailable','جاهزة':'Ready','تعمل':'Operating','تحت الإصلاح':'Under repair','تحتاج صيانة':'Maintenance required','غير جاهزة':'Not ready','غير مؤكدة':'Unconfirmed','متوفرة':'Available','بانتظار الفحص':'Awaiting inspection','مرشحة للشطب':'Proposed for disposal','مملوكة':'Owned','إيجار':'Rental','مرجع غير متحقق':'Historical report — not field verified','إفادة موقع':'Site report','إفادة ميدانية':'Field report','إفادة ورشة':'Workshop report','مرجع استلام':'Receipt record','بيانات ناقصة':'Incomplete data','تعارض يحتاج تأكيد':'Conflict to confirm','مطابقة هوية تحتاج تأكيد':'Identity match needs confirmation','تخصيص يحتاج تأكيد':'Planned allocation — confirmation pending','تحقق مسجل':'Recorded verification'}[value]||(/^SEC-[1-5]$/.test(value)?'Sector '+value.slice(4):value));
  const warning=code=>({
    'ambiguous-identity':t('توجد هويات متشابهة؛ الربط يحتاج تأكيداً.','Similar identifiers need confirmation before linking.'),
    'incomplete-identity':t('رقم المضخة غير مكتمل في الإفادة.','The reported pump identifier is incomplete.'),
    'identity-unconfirmed':t('مطابقة رقم الإفادة مع هذه المضخة تحتاج تأكيداً.','The reported identifier has not been confirmed as this pump.'),
    'undated':t('لم يرد تاريخ لهذه الإفادة.','This report has no date.'),
    'undated-observation':t('توجد إفادة أخرى بلا تاريخ؛ لم تُقدّم على الإفادة المؤرخة.','Another report is undated; it does not replace the dated report.'),
    'departure-pending':t('ورد نقل المضخة أو إعادتها؛ الموقع التالي لم يؤكد.','A transfer or return is reported; the next location is unconfirmed.'),
    'destination-pending':t('التسليم مسجل، لكن موقع الاستلام لم يرد في آخر إفادة.','Handover is recorded; the receiving location is not stated.'),
    'handover-pending':t('الإصلاح مكتمل؛ إعادة المضخة أو تسليمها لم تؤكد.','Repair is complete; return or handover is not confirmed.'),
    'source-conflict':t('تعارض وارد في المصدر؛ يلزم تأكيد الموقع.','The source reports a conflict; confirm the location.'),
    'location-conflict':t('ورد أكثر من موقع في التاريخ نفسه؛ لا يوجد موقع محسوم.','Different locations are reported on the same date; location is unresolved.'),
    'planned-move':t('يوجد تخصيص أو نقل مقترح أحدث يحتاج تأكيد التنفيذ.','A later planned allocation or move still needs confirmation.'),
    'planned-only':t('المتوفر تخصيص مخطط فقط؛ الوجود بالموقع غير مؤكد.','Only a planned allocation is available; presence is unconfirmed.'),
    'missing-location':t('لم يرد موقع في آخر إفادة متاحة.','No location is stated in the latest available report.')
  }[code]||code);
  function editUrl(o){
    if(!config||!o?.row)return '';
    const s=M.specs[o.kind];return s?'https://docs.google.com/spreadsheets/d/'+encodeURIComponent(config.readinessSpreadsheetId)+'/edit#gid='+s.gid+'&range=A'+o.row+':'+(o.kind==='fleet'?'Q':o.kind==='field'?'R':'S')+o.row:'';
  }
  function fact(label,value){return '<div><dt>'+esc(label)+'</dt><dd>'+esc(value||t('لم يرد','Not reported'))+'</dd></div>';}
  function sourceLine(o){return '<div class="pf-source"><strong>'+esc(o.reportDate||o.date||t('تاريخ غير وارد','Date not reported'))+'</strong><span>'+esc(tr(o.confidence||''))+'</span><span>'+esc(o.source||t('السجل المرتبط بالموقع','Connected register'))+'</span></div>';}
  function coordinateBlock(o,warnings=[],compact=false){
    const point=M.mapDetails(o,warnings),label=t('الإحداثيات','Coordinates');
    const missing=point.status==='conflict'?t('غير محسومة بسبب تعارض المواقع.','Unresolved because reported locations conflict.'):point.status==='link-only'?t('رابط خريطة متوفر؛ الإحداثيات الرقمية غير متاحة هنا.','A map link is available; numeric coordinates are not available here.'):t('لم ترد إحداثيات أو رابط خريطة في هذه الإفادة.','This report has no coordinates or map link.');
    if(!point.coordinates)return '<div class="pf-coordinates pf-coordinate-missing"><span>'+label+'</span><p>'+missing+'</p>'+(compact&&point.url?'<a href="'+esc(point.url)+'" target="_blank" rel="noopener noreferrer">'+t('فتح خريطة الإفادة ↗','Open report map ↗')+'</a>':'')+'</div>';
    const pair=point.coordinates.text;
    return '<div class="pf-coordinates"><span>'+label+' <small>'+t('(خط العرض، خط الطول)','(latitude, longitude)')+'</small></span><div><bdi dir="ltr" class="pf-coordinate-value">'+esc(pair)+'</bdi>'+(!compact&&navigator.clipboard?.writeText?'<button type="button" data-pf-copy-coordinates="'+esc(pair)+'" aria-label="'+t('نسخ الإحداثيات','Copy coordinates')+'">'+t('نسخ','Copy')+'</button>':'')+'</div>'+(compact&&point.url?'<a href="'+esc(point.url)+'" target="_blank" rel="noopener noreferrer">'+t('فتح خريطة الإفادة ↗','Open report map ↗')+'</a>':'')+'</div>';
  }
  // Reports have their own owner fields, but are not additional registered pumps.
  function groupOf(u){
    if(u.origin!=='fleet')return 'reports';
    if(/^(مملوكة|owned)$/i.test(u.owner))return 'owned';
    if(/^(إيجار|ايجار|rental|rented)$/i.test(u.owner))return 'rental';
    return 'pending';
  }
  function scopeNames(){
    return {all:t('الكل','All'),owned:t('مضخات الورشة المملوكة','Workshop-owned pumps'),rental:t('مضخات الإيجار','Rental pumps'),pending:t('سجلات تحتاج تأكيداً','Records to verify'),reports:t('إفادات غير مرتبطة','Unlinked reports')};
  }
  function filters(){
    return '<div class="pf-ownership" role="group" aria-label="'+t('تصفية حسب الملكية','Filter by ownership')+'">'+Object.entries(scopeNames()).map(([key,label])=>'<button type="button" data-pf-scope="'+key+'" aria-pressed="'+(key===scope)+'">'+label+'<span></span></button>').join('')+'</div>';
  }
  function card(u){
    const o=u.latest,location=u.warnings.includes('location-conflict')?t('موقع غير محسوم','Location unresolved'):o?.location||t('لم يرد موقع مؤكد','No confirmed location reported');
    const url=M.mapDetails(o,u.warnings).url,edit=editUrl(o||u.plans[0]),deep='./readiness.html?pump='+encodeURIComponent(u.asset||u.id)+'#pump-finder';
    const group=groupOf(u),tag=group==='pending'||group==='reports'?'<span class="pf-subtype">'+scopeNames()[group]+'</span>':'';
    let html='<article class="pf-card">'+tag+'<div class="pf-card-heading"><div><h3 dir="auto">'+esc(u.asset||u.id)+'</h3><p>'+esc([u.make,u.size,tr(u.owner)].filter(Boolean).join(' · '))+'</p></div><span class="pf-id" dir="ltr">'+esc(u.id)+'</span></div>';
    html+='<p class="pf-location"><span>'+t('آخر موقع وارد','Last reported location')+'</span><strong>'+esc(location)+'</strong></p>';
    html+=coordinateBlock(o,u.warnings);
    html+='<dl class="pf-facts">'+fact(t('الحالة حسب الإفادة','Reported condition'),tr(o?.state||''))+fact(t('الجهة / القطاع','Assignment / sector'),tr(o?.assignment||''))+fact(t('تاريخ الإفادة','Report date'),o?.reportDate||o?.date)+fact(t('الرقم التسلسلي','Serial number'),u.serial)+(o?.handedOver?fact(t('تاريخ التسليم المسجل','Recorded handover date'),o.handoverDate):'')+'</dl>';
    if(u.warnings.length)html+='<ul class="pf-warnings">'+u.warnings.map(w=>'<li>'+esc(warning(w))+'</li>').join('')+'</ul>';
    if(u.alternatives.length)html+='<p class="pf-notes">'+esc(u.alternatives.join(' / '))+'</p>';
    if(o){html+=sourceLine(o);if(o.notes)html+='<p class="pf-notes">'+esc(o.notes)+'</p>';}
    if(u.plans.length){const p=u.plans[0];html+='<details class="pf-history"><summary>'+t('التخصيص الوارد — يحتاج تأكيداً','Reported allocation — confirmation pending')+'</summary><p>'+esc([p.location,tr(p.assignment)].filter(Boolean).join(' · '))+'</p>'+sourceLine(p)+coordinateBlock(p,[],true)+(p.notes?'<p>'+esc(p.notes)+'</p>':'')+'</details>';}
    if(u.observations.length>1)html+='<details class="pf-history"><summary>'+t('الإفادات المرتبطة','Related reports')+' ('+u.observations.length+')</summary>'+u.observations.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(p=>'<div>'+sourceLine(p)+'<p>'+esc([p.location,tr(p.state),tr(p.assignment)].filter(Boolean).join(' · '))+'</p>'+coordinateBlock(p,[],true)+(p.notes?'<p>'+esc(p.notes)+'</p>':'')+'</div>').join('')+'</details>';
    const inventory=u.asset&&!u.warnings.some(w=>['ambiguous-identity','incomplete-identity','identity-unconfirmed'].includes(w))
      ? '<a href="./inventory.html?'+new URLSearchParams({asset:u.asset})+'">'+t('طلبات وصرف المعدة','Requests and issues for this asset')+'</a>' : '';
    html+='<div class="pf-links">'+inventory+(url?'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+t('فتح الخريطة ↗','Open map ↗')+'</a>':'')+(edit?'<a href="'+esc(edit)+'" target="_blank" rel="noopener noreferrer">'+t('فتح صف المصدر ↗','Open source row ↗')+'</a>':'')+'<a href="'+esc(deep)+'">'+t('رابط المضخة','Pump link')+'</a></div></article>';
    return html;
  }
  function renderResults(){
    const status=host.querySelector('.pf-status'),results=host.querySelector('.pf-results');
    if(!status||!results)return;
    const pool=query?M.search(records,query):records;
    const counts={owned:0,rental:0,pending:0,reports:0};
    const found=pool.filter(u=>{const g=groupOf(u);counts[g]++;return scope==='all'||scope===g;});
    for(const btn of host.querySelectorAll('[data-pf-scope]')){
      const key=btn.dataset.pfScope;
      btn.hidden=['pending','reports'].includes(key)&&!counts[key]&&scope!==key;
      btn.setAttribute('aria-pressed',String(scope===key));
      btn.querySelector('span').textContent=key==='all'||!lastRead?'':' '+counts[key];
    }
    const total=counts.owned+counts.rental;
    const caption=(query?t('المضخات المطابقة','Matching pumps'):t('سجلات المضخات حسب الملكية','Pump records by ownership'))+' · '+total;
    status.textContent=busy?t('جارٍ قراءة بيانات المضخات…','Reading pump records…'):!lastRead?'':scope!=='all'?scopeNames()[scope]+' · '+found.length:caption+
      (counts.pending||counts.reports?t(' (دون السجلات المعلقة والإفادات غير المرتبطة)',' (excluding unverified records and unlinked reports)'):'')+
      (query||browsing?' · '+t('جميع النتائج','All results')+' '+found.length:'');
    host.querySelector('.pf-load-note').textContent=problems.length?t('تعذر تحديث بعض المصادر؛ النتائج قد تكون غير مكتملة. أعد التحديث.','Some sources could not be refreshed. Results may be incomplete; refresh again.'):lastRead?t('تاريخ الإفادة بجانب كل مضخة؛ تحديث الشاشة لا يغيّره.','Each pump shows its report date; refreshing does not change it.'):'';
    if(!query&&!browsing){results.innerHTML='';return;}
    results.innerHTML=found.slice(0,limit).map(card).join('')+(found.length>limit?'<button type="button" class="pf-more" data-pf-more>'+t('عرض المزيد','Show more')+'</button>':'')+(!found.length&&!busy?'<p class="pf-empty">'+(problems.length?t('تعذر إكمال البحث في كل المصادر. أعد التحديث.','The search could not read every source. Refresh again.'):t('لم أجد رقماً مطابقاً. جرّب جزءاً من الرقم أو الرقم التسلسلي.','No matching pump. Try part of its number or its serial number.'))+'</p>':'');
  }
  function render(){
    const input=host.querySelector('input'),focused=input===document.activeElement,start=input?.selectionStart;
    host.dir=language==='en'?'ltr':'rtl';
    host.lang=language;host.setAttribute('aria-label',t('البحث عن مضخة','Find a pump'));
    host.innerHTML='<div class="pf-heading"><div><h2>'+t('ابحث عن مضخة','Find a pump')+'</h2><p>'+t('الموقع والحالة وآخر إفادة برقم المضخة','Location, condition and the latest report by pump number')+'</p></div>'+(!window.WorkshopI18n?'<div class="pf-language"><button type="button" data-pf-language="ar" aria-pressed="'+(language==='ar')+'">العربية</button><button type="button" data-pf-language="en" aria-pressed="'+(language==='en')+'">English</button></div>':'')+'</div><form class="pf-form"><label for="pump-finder-query">'+t('رقم المضخة أو الرقم التسلسلي','Pump number or serial number')+'</label><div><input id="pump-finder-query" type="search" autocomplete="off" enterkeyhint="search" dir="auto" value="'+esc(query)+'" placeholder="'+t('مثال: SY 6-74 أو 6-74','Example: SY 6-74 or 6-74')+'"><button type="submit">'+t('بحث','Search')+'</button><button type="button" class="pf-refresh" data-pf-refresh>'+t('تحديث','Refresh')+'</button></div></form>'+filters()+'<p class="pf-status" role="status" aria-live="polite"></p><p class="pf-load-note"></p><div class="pf-results"></div>';
    renderResults();
    if(focused){const newInput=host.querySelector('input');newInput.focus({preventScroll:true});if(start!=null)try{newInput.setSelectionRange(start,start);}catch{}}
  }
  async function load(){
    if(busy)return;busy=true;renderResults();
    try{
      if(!config){const response=await fetch('./sheets-config.json',{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!response.ok)throw new Error('config');config=await response.json();}
      if(!config.readinessSpreadsheetId)throw new Error('register');
      const kinds=Object.keys(M.specs),read=await Promise.allSettled(kinds.map(kind=>{const s=M.specs[kind];return window.WorkshopSheets.query(config.readinessSpreadsheetId,String(s.gid),s.range,15000).then(r=>M.parse(kind,r));}));
      problems=[];read.forEach((r,i)=>{if(r.status==='fulfilled')snapshots[kinds[i]]=r.value;else problems.push(kinds[i]);});
      records=M.build(snapshots);lastRead=new Date().toISOString();
      window.dispatchEvent(new CustomEvent('workshop-pump-locations',{detail:{records,partial:!!problems.length}}));
    }catch{problems=['connection'];}finally{busy=false;renderResults();}
  }
  function setQuery(value){scope='all';browsing=false;query=String(value||'');limit=8;render();if(!lastRead)load();}
  window.WorkshopPumpFinder={refresh:load,lookup:id=>records.find(u=>u.id===id)||null,getRecords:()=>records,setQuery,translate:tr,warning};
  host.addEventListener('input',e=>{if(e.target.id==='pump-finder-query'){query=e.target.value.trim();limit=8;renderResults();}});
  host.addEventListener('submit',e=>{e.preventDefault();query=host.querySelector('input').value.trim();const url=new URL(location.href);if(query)url.searchParams.set('pump',query);else url.searchParams.delete('pump');history.replaceState(null,'',url.pathname+url.search+url.hash);renderResults();if(!lastRead)load();});
  host.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.pfScope){scope=b.dataset.pfScope;browsing=true;limit=8;
    const here=new URL(location.href);
    if(scope==='all')here.searchParams.delete('ownership');else here.searchParams.set('ownership',scope);
    history.replaceState(null,'',here);
    renderResults();return;}if(b.hasAttribute('data-pf-copy-coordinates')){try{await navigator.clipboard.writeText(b.dataset.pfCopyCoordinates);b.textContent=t('تم النسخ','Copied');b.setAttribute('aria-label',t('تم نسخ الإحداثيات','Coordinates copied'));}catch{b.textContent=t('حدد الأرقام لنسخها','Select the numbers to copy');}}else if(b.hasAttribute('data-pf-refresh'))load();else if(b.hasAttribute('data-pf-more')){limit+=8;renderResults();}else if(b.dataset.pfLanguage){language=b.dataset.pfLanguage;render();}});
  window.addEventListener('workshop-language',()=>{language=window.WorkshopI18n?.language||'ar';render();});
  document.getElementById('rd-refresh')?.addEventListener('click',load);
  document.getElementById('refresh')?.addEventListener('click',load);
  render();load();
  setInterval(()=>{if(!document.hidden&&(query||browsing))load();},30000);
})();
