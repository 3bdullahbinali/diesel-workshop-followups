'use strict';
(function(){
  const M=window.RainModel,$=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const sectorName=id=>({'SEC-1':'القطاع الأول','SEC-2':'القطاع الثاني','SEC-3':'القطاع الثالث','SEC-4':'القطاع الرابع','SEC-5':'القطاع الخامس'}[id]||id||'غير محدد');
  const num=v=>v==null?'<span class="subtle">غير مكتمل</span>':esc(v);
  const badge=(value,type='')=>'<span class="badge '+type+'">'+esc(value)+'</span>';
  const edit=(kind,row=1,label='تحديث في الشيت ↗')=>'<a class="button" target="_blank" rel="noopener noreferrer" href="'+M.editUrl(kind,row)+'">'+esc(label)+'</a>';
  const detailButton=(kind,id,label)=>'<button class="row-button" data-kind="'+kind+'" data-detail="'+esc(id)+'">'+esc(label)+'</button>';
  const table=(headers,rows)=>'<div class="table-wrap" tabindex="0" role="region" aria-label="جدول '+esc(headers[0])+'"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
  const cell=(v,cl='')=>'<td class="'+cl+'">'+v+'</td>';
  const matches=M.matches;
  let model=null,tab='sectors',busy=false,lastRead='',selectedDetail=null;
  function metric(value,title,note,attention=false){return '<div class="metric'+(attention?' attention':'')+'"><span>'+esc(title)+'</span><strong>'+esc(value)+'</strong><small>'+esc(note)+'</small></div>';}
  function render(){
    if(!model)return;
    const complete=model.summary.filter(s=>s.complete);
    $('metrics').innerHTML=metric(complete.reduce((n,s)=>n+s.need,0),'احتياج مسجل','لـ '+complete.length+' من 5 قطاعات فقط')+metric(model.field.filter(p=>p.onsite).length,'مضخات بالموقع','ذات هوية واضحة ودون تعارض بالورشة')+metric(model.field.filter(p=>p.ready).length,'جاهزة بالموقع','حسب آخر إفادات، وليست فحصاً آنياً')+metric(model.actions.length,'سجلات تحتاج إجراء','تشمل تأكيد البيانات ومتابعة الأعمال',true);
    $('work-count').textContent=model.jobs.length;$('action-count').textContent=model.actions.length;
    for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',String(b.dataset.tab===tab));
    const currentFilter=$('filter').value,options=tab==='sectors'?[['','كل السجلات'],['action','يحتاج إجراء'],['ready','جاهزة بالموقع'],['workshop','مرتبطة بالورشة']]:tab==='workshop'?[['','كل الأعمال'],['action','يحتاج إجراء'],['open','قيد العمل'],['done','مكتمل']]:[['','كل الأولويات'],['urgent','صيانة أو تعارض'],['complete','استكمال بيانات']];
    $('filter').innerHTML=options.map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join('');$('filter').value=options.some(([v])=>v===currentFilter)?currentFilter:'';
    $('filter-label').firstChild.textContent=tab==='actions'?'أولوية المتابعة':'حالة السجل';
    const sector=$('sector').value,q=$('search').value.trim().toLowerCase(),filter=$('filter').value;
    if(tab==='sectors')renderSectors(sector,q,filter);else if(tab==='workshop')renderWorkshop(sector,q,filter);else renderActions(sector,q,filter);
  }
  function renderSectors(sector,q,filter){
    const summaries=model.summary.filter(s=>!sector||s.id===sector);
    let html='<div class="section-head"><div><h2>تغطية القطاعات</h2><p class="hint">الجدول ملخص كامل لكل قطاع. البحث وحالة السجل يصفّيان قائمة المضخات أدناه.</p></div>'+edit('requirements',1,'تحديث احتياج القطاعات ↗')+'</div>';
    html+=table(['القطاع','الاحتياج','بالموقع¹','جاهزة بالموقع','متبقي التغطية²','الزيادة²','مرتبط بالورشة','آخر إفادة','المتابعة'],summaries.map(s=>'<tr>'+cell('<button class="row-button" data-sector="'+s.id+'">'+sectorName(s.id)+'</button><small>'+s.pumps.length+' سجلاً</small>')+cell(num(s.need),'number')+cell(s.onsite+'<small>'+s.reported+' وارد في الإفادات</small>','number')+cell(s.ready,'number')+cell(num(s.gap),'number')+cell(num(s.surplus),'number')+cell(s.workshop,'number')+cell(s.date?esc(s.date):'لم ترد')+cell(badge(s.issues+' سجلاً للمراجعة','warn'))+'</tr>'));
    html+='<p class="hint">¹ تُستبعد الهوية الناقصة والتكرار وتعارض الورشة من العدد المحتسب. ² متبقي التغطية يجمع النقص وما ينتظر تأكيد الموقع؛ ليس طلب شراء تلقائياً. الزيادة تحسب لكل مقاس على حدة. الإفادات القديمة تحتاج تأكيداً.</p>';
    if(sector){const s=summaries[0];html+='<div class="section-head"><div><h3>الاحتياج والتوزيع حسب المقاس — '+sectorName(sector)+'</h3><p class="hint">'+esc(s.req?.notes||'الخانة غير المكتملة لا تعني صفراً.')+'</p></div>'+edit('requirements',s.req?.row||1)+'</div>'+table(['المقاس','الاحتياج','سجلات التوزيع','بالموقع','جاهزة بالموقع','متبقي التغطية','الزيادة'],s.bySize.map(r=>'<tr>'+[esc(r.size),num(r.need),r.listed,r.onsite,r.ready,num(r.gap),num(r.surplus)].map(v=>cell(v,'number')).join('')+'</tr>'));}
    const pumps=model.field.filter(p=>(!sector||p.sector===sector)&&matches(p,q)&&(!filter||filter==='action'&&p.issues.length||filter==='ready'&&p.ready||filter==='workshop'&&p.jobs.length));
    html+='<div class="section-head"><div><h3>سجل المضخات</h3><p class="hint">'+pumps.length+' سجلاً في العرض · اضغط رقم المضخة للتفاصيل وأعمال الورشة المرتبطة.</p></div>'+edit('field',1,'فتح سجل المضخات ↗')+'</div>';
    html+=pumps.length?table(['المضخة / القطاع','المقاس','الموقع','التوزيع والجاهزية','ربط الورشة','آخر تحقق','الإجراء التالي'],pumps.map(p=>'<tr>'+cell(detailButton('field',p.id,p.asset||'بلا رقم')+'<small>'+sectorName(p.sector)+' · '+esc(p.ownership)+'</small>')+cell(esc(p.size))+cell(esc(p.location||'لم يسجل'),'wrap')+cell(badge(p.deployment)+'<br>'+badge(p.condition,p.ready?'ok':'warn'))+cell(p.latestJob?detailButton('workshop',p.latestJob.id,p.latestJob.state)+'<small>'+esc(p.latestJob.date)+'</small>':'—')+cell(esc(p.date||'لم يسجل'))+cell(p.issues.length?badge(p.issues[0],p.conflicts.length?'danger':'warn')+'<small>'+esc(p.owner||'لم يحدد')+'</small>':badge('مكتمل حسب الإفادة','ok'),'wrap')+'</tr>')):'<div class="empty">لا توجد مضخات مطابقة للتصفية.</div>';
    $('board').innerHTML=html;
  }
  function renderWorkshop(sector,q,filter){
    const jobs=model.jobs.filter(j=>(!sector||j.sectors.includes(sector))&&matches(j,q)&&(!filter||filter==='action'&&j.issues.length||filter==='open'&&!['مكتمل','ملغى'].includes(j.state)||filter==='done'&&j.state==='مكتمل'));
    $('board').innerHTML='<div class="section-head"><div><h2>متابعة صيانة المعدات</h2><p class="hint">'+jobs.length+' عملاً · يربط رقم المعدة العمل بالقطاع تلقائياً. يشمل السجل معدات ومركبات أخرى.</p></div>'+edit('workshop',1,'تحديث سجل الورشة ↗')+'</div>'+(jobs.length?table(['المعدة','القطاع / الجهة','العمل المطلوب','حالة العمل','حالة المعدة','التسليم','الفريق','آخر إفادة'],jobs.map(j=>'<tr>'+cell(detailButton('workshop',j.id,j.asset||j.type)+'<small>'+esc(j.type)+' · SAP '+esc(j.sap||'—')+'</small>')+cell(j.sectors.map(sectorName).join('، ')+'<small>'+esc(j.location)+'</small>','wrap')+cell(esc(j.description),'wrap')+cell(badge(j.state,j.state==='مكتمل'?'ok':'warn'))+cell(badge(j.condition,j.condition==='جاهزة'?'ok':'warn'))+cell(esc(j.handover)+'<small>'+esc(j.delivery||'تاريخ التسليم غير مسجل')+'</small>')+cell(esc(j.team),'wrap')+cell(esc(j.date))+'</tr>')):'<div class="empty">لا توجد أعمال مطابقة للتصفية.</div>');
  }
  function renderActions(sector,q,filter){
    const actions=model.actions.filter(a=>(!sector||a.sector.includes(sector))&&matches(a,q)&&(!filter||filter==='urgent'&&a.priority===0||filter==='complete'&&a.priority>0));
    $('board').innerHTML='<div class="section-head"><div><h2>يحتاج إجراء</h2><p class="hint">'+actions.length+' سجلاً · تُجمع ملاحظات كل سجل في بند واحد وتختفي عند استكماله في المصدر.</p></div></div>'+(actions.length?table(['الأولوية','السجل','القطاع','الإجراء المطلوب','المتابعة عند','تاريخ الإفادة','التحديث'],actions.map(a=>'<tr>'+cell(badge(a.priority===0?'صيانة / تعارض':'استكمال / تأكيد',a.priority===0?'danger':'warn'))+cell(a.kind==='requirements'?esc('احتياج '+sectorName(a.sector)):detailButton(a.kind,a.id,a.title))+cell(a.sector.split('، ').map(sectorName).join('، '))+cell(esc(a.reason),'wrap')+cell(esc(a.owner),'wrap')+cell(esc(a.date||'غير مسجل'))+cell(edit(a.kind,a.row))+'</tr>')):'<div class="empty">لا توجد إجراءات مطابقة للتصفية.</div>');
  }
  function showDetail(kind,id,refresh=false){
    const p=(kind==='field'?model.field:model.jobs).find(p=>p.id===id);if(!p)return;
    selectedDetail={kind,id};$('detail-title').textContent=kind==='field'?'المضخة '+(p.asset||'بلا رقم'):'العمل على '+(p.asset||p.type);
    const fields=kind==='field'?[['القطاع',sectorName(p.sector)],['رقم المضخة',p.asset],['مرجع سجل الورشة',p.reference],['المقاس',p.size],['التوزيع',p.deployment],['الحالة التشغيلية',p.condition],['الموقع',p.location],['الارتفاع عن الأرض',p.clearance===''?'غير مسجل':p.clearance+' سم'],['رقم اللوحة',p.plate],['الرقم التسلسلي',p.serial],['تاريخ التحقق',p.date],['المحدث حسب المصدر',p.reporter],['المتابعة عند',p.owner],['الملاحظات',p.notes],['المصدر',p.source]]:[['رقم المعدة',p.asset],['نوع المعدة',p.type],['القطاع المرتبط',p.sectors.map(sectorName).join('، ')],['الجهة / الموقع',p.location],['العمل',p.description],['الفريق',p.team],['حالة العمل',p.state],['حالة المعدة',p.condition],['تاريخ التكليف',p.start],['تاريخ الإنجاز',p.finish],['حالة التسليم',p.handover],['تاريخ التسليم',p.delivery],['المستلم',p.recipient],['بلاغ SAP',p.sap],['آخر إفادة',p.date],['ملاحظات',p.notes],['المصدر',p.source]];
    const stock=p.asset?'<a class="button" href="./inventory.html?'+new URLSearchParams({asset:p.asset})+'">طلبات وصرف المعدة</a>':'';
    let html='<div class="inline-links">'+edit(kind,p.row)+stock+'</div>';
    if(p.issues.length)html+='<div class="note"><strong>يحتاج إجراء</strong><ul>'+p.issues.map(s=>'<li>'+esc(s)+'</li>').join('')+'</ul></div>';
    html+='<dl>'+fields.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v===''||v==null?'غير مسجل':v)+'</dd>').join('')+'</dl>';
    if(kind==='field'){
      if(/^https:\/\/(?:www\.google\.com\/maps|maps\.app\.goo\.gl\/|maps\.google\.com\/)/.test(p.map))html+='<p><a target="_blank" rel="noopener noreferrer" href="'+esc(p.map)+'">فتح موقع المضخة على الخريطة ↗</a></p>';
      if(p.conflicts.length)html+='<h3>سجلات متعارضة</h3><ul>'+p.conflicts.map(x=>'<li>'+detailButton('field',x.id,sectorName(x.sector)+' · '+x.location)+'</li>').join('')+'</ul>';
      html+='<h3>أعمال الورشة المرتبطة</h3>'+(p.jobs.length?'<ul>'+p.jobs.map(j=>'<li>'+detailButton('workshop',j.id,j.state+' · '+j.date)+'<p>'+esc(j.description)+'</p></li>').join('')+'</ul>':'<p class="hint">لا توجد أعمال مرتبطة بهذا الرقم في سجل الصيانة الحالي. هذا لا يؤكد خلو المضخة من الأعطال.</p>');
    }else{
      html+='<h3>سجل القطاعات المرتبط</h3>'+(p.pumps.length?'<ul>'+p.pumps.map(x=>'<li>'+detailButton('field',x.id,sectorName(x.sector)+' · '+x.asset)+'</li>').join('')+'</ul>':'<p class="hint">لا توجد مطابقة مؤكدة في سجل القطاعات. أدخل رقم المضخة الكامل في السجلين للربط.</p>');
    }
    $('detail-body').innerHTML=html;if(!refresh&&!$('detail').open)$('detail').showModal();
  }
  function applyHash(){
    const params=new URLSearchParams(location.hash.slice(1));tab=['sectors','workshop','actions'].includes(params.get('tab'))?params.get('tab'):'sectors';$('sector').value=M.sectors.includes(params.get('sector'))?params.get('sector'):'';render();
  }
  function navigate(nextTab,sector=$('sector').value){tab=nextTab;const p=new URLSearchParams({tab});if(sector)p.set('sector',sector);history.replaceState(null,'','#'+p);render();}
  async function load(){
    if(busy)return;busy=true;$('refresh').disabled=true;
    try{
      const keys=Object.keys(M.specs),responses=await Promise.all(keys.map(k=>WorkshopSheets.query(M.sheetId,M.specs[k].gid,M.specs[k].range,20000)));
      const data=Object.fromEntries(keys.map((k,i)=>[k,M.parse(k,responses[i])]));
      if(!data.requirements.length||!data.field.length)throw new Error('سجل القطاعات أو الاحتياج فارغ.');
      model=M.build(data);lastRead=new Intl.DateTimeFormat('ar-AE',{timeZone:'Asia/Dubai',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date());
      $('connection').classList.remove('error');$('connection').textContent='متصل بالسجل · آخر قراءة '+lastRead+' بتوقيت الإمارات · تحديث تلقائي كل 30 ثانية';render();if($('detail').open&&selectedDetail)showDetail(selectedDetail.kind,selectedDetail.id,true);
    }catch(error){$('connection').classList.add('error');$('connection').textContent='تعذر تحديث البيانات. '+(model?'المعروض آخر قراءة ناجحة الساعة '+lastRead+'؛ قد لا يشمل التغييرات الأخيرة.':'لم تُحمّل بيانات، ولا تُعرض أصفار بديلة.')+' '+error.message;if(!model)$('board').innerHTML='<div class="empty">تعذر قراءة السجل. أعد المحاولة أو افتح ملف الفريق.</div>';}
    finally{busy=false;$('refresh').disabled=false;}
  }
  document.addEventListener('click',event=>{
    const detail=event.target.closest('[data-detail]');if(detail&&model){showDetail(detail.dataset.kind,detail.dataset.detail);return;}
    const sector=event.target.closest('[data-sector]');if(sector){$('sector').value=sector.dataset.sector;navigate('sectors');return;}
    const button=event.target.closest('[data-tab]');if(button){$('filter').value='';navigate(button.dataset.tab);}
  });
  $('refresh').addEventListener('click',load);$('sector').addEventListener('change',()=>navigate(tab));$('search').addEventListener('input',render);$('filter').addEventListener('change',render);
  $('clear').addEventListener('click',()=>{$('search').value='';$('filter').value='';$('sector').value='';navigate(tab);});
  $('close-detail').addEventListener('click',()=>$('detail').close());$('detail').addEventListener('close',()=>{selectedDetail=null;});
  $('source-link').href=M.editUrl('field');window.addEventListener('hashchange',applyHash);applyHash();load();
  setInterval(()=>{if(!document.hidden)load();},30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
})();
