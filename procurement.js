'use strict';
(() => {
  const I=window.WorkshopI18n;
  const model=globalThis.WorkshopProcurement;
  const materials=window.WorkshopMaterials;
  const $=id=>document.getElementById(id);
  const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const normal=value=>String(value??'').toLowerCase().replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/[\u064B-\u065F]/g,'').trim();
  const number=new Intl.NumberFormat('en-AE',{maximumFractionDigits:2});
  const date=value=>String(value||'').split('-').reverse().join(' / ');
  let rows=[],type='all',stage='all',query='',feed=null;
  const filterStore='workshop-procurement-filters';
  const layoutStore = 'workshop-procurement-layout';
  let layout = 'table', sortKey = '', descending = false, returnPoint = null;
  try {
    if (localStorage.getItem(layoutStore) === 'details') layout = 'details';
  } catch {}
  const typeLabels=Object.fromEntries(model.transactionTypes);
  const terminalFilters = [['cancelled', model.stageLabels.cancelled], ['closed_complete', 'مغلق (مكتمل)']];
  const operationalOptions = options => options.filter(([id]) => !['cancelled','completed','received','closed_unreceived'].includes(id));
  function filterOptions() {
    const stages = type === 'petty_cash' ? model.pettyCashStages : model.stages;
    return [...operationalOptions(stages), ...terminalFilters, ['closed_unreceived', model.stageLabels.closed_unreceived]];
  }
  try{
    const saved=JSON.parse(sessionStorage.getItem(filterStore)||'null');
    if(saved&&Object.hasOwn(typeLabels,saved.type))type=saved.type;
    const stages=filterOptions();
    if(saved&&(saved.stage==='other'||stages.some(([id])=>id===saved.stage)))stage=saved.stage;
  }catch{}
  // A shared request link overrides stale view filters for this visit only.
  const linkedCash=location.hash==='#purchase-orders' &&
    /^(\d{1,6})-(20\d{2})$/.exec(new URLSearchParams(location.search).get('smrf')||'');
  const linkedRef=linkedCash && 'SMRF-'+linkedCash[1]+' ('+linkedCash[2]+')';
  let locateCash=Boolean(linkedRef);
  if(linkedCash){
    type='petty_cash';
    stage='all';
    query=linkedRef;
    $('pr-search').value=query;
  }
  // Honor exact PR/LPO links once, without changing the saved layout or filters.
  const purchaseHash=()=>['#purchase-orders','#procurement'].includes(location.hash);
  const linkedNumber=!linkedCash && (purchaseHash()||!location.hash)
    ? new URLSearchParams(location.search).get('purchase')?.trim() : '';
  const matchesNumber=({meta})=>!materials.cash(meta) && (
    meta.prNumber===linkedNumber || meta.lpoNumber===linkedNumber ||
    (meta.orders||[]).some(order=>order.lpoNumber===linkedNumber || order.takamol===linkedNumber));
  let locateNumber=Boolean(linkedNumber),exactNumber=locateNumber;
  if(linkedNumber){
    type=stage='all';
    layout='details';
    $('pr-search').value=query=linkedNumber;
  }
  function saveFilters(){try{sessionStorage.setItem(filterStore,JSON.stringify({type,stage}));}catch{}}
  const scopedRows=()=>rows.filter(row=>type==='all'||model.transactionType(row.meta)===type);
  function rowStage(row) {
    const stages = [row.item.stage, row.meta.stage];
    if (stages.includes('cancelled')) return 'cancelled';
    if (materials.cash(row.meta) && stages.includes('lpo_pending')) return 'other';
    if (stages.includes('closed_unreceived')) return 'closed_unreceived';
    if (stages.some(id => id === 'completed' || id === 'received')) return 'closed_complete';
    return type === 'petty_cash' ? model.cashStage(row.meta) : model.displayStage(row.meta.stage);
  }
  function stageOptions(scope=scopedRows()){
    const options=filterOptions();
    return scope.some(row=>!options.some(([id])=>id===rowStage(row)))||stage==='other'?[...options,['other','حالات أخرى']]:options;
  }
  const groupStage=(row,options)=>options.some(([id])=>id===rowStage(row))?rowStage(row):'other';
  function activeOrderStages(meta) {
    if (model.transactionType(meta) !== 'pr') return [];
    if (meta.coverage?.length && meta.coverage.every(line => line.received >= line.required)) return ['full_receipt'];
    const states = new Set((meta.orders || []).map(order => order.receiptState));
    if (meta.stage === 'closure') {
      const partial = states.has('partial_delivery') ||
        (states.has('received') && states.has('delivery')) ||
        meta.coverage?.some(line => line.received > 0);
      return ['delivery', 'partial_delivery'].filter(id => id === 'delivery' ? states.has(id) : partial);
    }
    if (meta.stage !== 'lpo_pending') return [];
    if (meta.coverage?.some(line => line.received > 0)) states.add('partial_delivery');
    if (meta.coverage?.some(line => line.ordered > line.received) && !states.has('partial_delivery')) states.add('delivery');
    return ['delivery', 'partial_delivery'].filter(id => states.has(id));
  }
  function matchesStage(row, id, options) {
    const group = groupStage(row, options);
    if (id === 'all' || group === id) return true;
    if (['cancelled','closed_complete','closed_unreceived'].includes(group)) return false;
    return activeOrderStages(row.meta).includes(id);
  }
  let selectedView=null;
  const expanded=new Set();
  const panels={procurement:'procurement-panel',letters:'letters-panel',jobs:'jobs-panel',stats:'stats-panel',closed:'closed-panel'};
  function selectView(view,updateHash=true){
    const purchase=view==='procurement';
    const general=['non-purchase','jobs'].includes(view);
    const changed=selectedView!==view;
    selectedView=view;
    const shown=panels[view]||'overview-panel';
    $('overview-panel').hidden=!(general||view==='overview'||view==='plans');
    for(const id of Object.values(panels))$(id).hidden=id!==shown;
    $('followup-records').hidden=view==='letters'||view==='jobs';
    $('followup-categories').hidden=view==='plans';
    for(const tab of tabs){
      const main=tab.parentElement.id==='main-views';
      const active=tab.dataset.view===(main&&general?'non-purchase':view);
      if(main){tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;}
      else{tab.setAttribute('aria-pressed',String(active));tab.classList.toggle('active',active);}
    }
    $('overview-panel').setAttribute('aria-labelledby',general?'non-purchase-tab':panels[view]?'overview-tab':view+'-tab');
    if(updateHash)history.replaceState(null,'',purchase?'#purchase-orders':'#'+view);
    window.dispatchEvent(new CustomEvent('workshop-view',{detail:view}));
    if(changed)window.WorkshopMotion?.reveal($(shown));
  }
  // The automatic display rotates tabs through the same selection path as a click.
  window.WorkshopViews={select:view=>selectView(view),get current(){return selectedView;}};
  const tabs=[...document.querySelectorAll('#main-views [data-view]')];
  for(const tab of tabs){
    tab.addEventListener('click',()=>selectView(tab.dataset.view));
    tab.addEventListener('keydown',event=>{
      if(tab.parentElement.id!=='main-views')return;
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      const peers=tabs.filter(peer=>peer.parentElement===tab.parentElement&&!peer.hidden);
      event.preventDefault();let i=peers.indexOf(tab);i=event.key==='Home'?0:event.key==='End'?peers.length-1:((event.key==='ArrowLeft')===(document.documentElement.dir==='rtl'))?(i+1)%peers.length:(i+peers.length-1)%peers.length;
      selectView(peers[i].dataset.view);peers[i].focus();
    });
  }
  function requestReference(meta,item){
    if(materials.cash(meta))return '<bdi>'+escape(materials.summary(item).ref||'النثريات')+'</bdi>';
    const transactionType=model.transactionType(meta);
    const prefix=transactionType==='pr'?'':escape(typeLabels[transactionType])+' · ';
    if(meta.prNumber)return `${prefix}${escape(meta.numberType||(transactionType==='direct'?'DPR':'PR'))} <bdi>${escape(meta.prNumber)}</bdi>`;
    if(meta.lpoNumber)return `${prefix}LPO <bdi>${escape(meta.lpoNumber)}</bdi>`;
    if(transactionType!=='pr')return escape(typeLabels[transactionType]);
    return meta.kind==='planning'?'احتياج مستقبلي':'رقم PR لم يصدر';
  }
  const unitLabels = {NOS:'قطعة', ROL:'لفة', LTR:'لتر'};
  const formatQuantity = new Intl.NumberFormat('en-AE', {maximumSignificantDigits:15});
  function receiptCount(received, required, unit, unconfirmed = false) {
    const amount = value => `<bdi>${formatQuantity.format(value)}</bdi>`;
    const total = amount(required) + ' <span>' + escape(unitLabels[unit.toUpperCase()] || unit) + '</span>';
    const pending = '<span>بانتظار تأكيد الكمية المستلمة</span>';
    if (received == null || (unconfirmed && received === 0)) {
      return '<span>المطلوب</span> ' + total + ' · ' + pending;
    }
    const count = '<span>المستلم المسجّل</span> <strong>' + amount(received) + '</strong> <span>من</span> ' + total;
    if (unconfirmed && received < required) return count + ' · ' + pending;
    return count;
  }
  function coverageCount(line) {
    return receiptCount(line.received, line.required, line.unit, line.receiptUnconfirmed);
  }
  function orderCount(order, line) {
    return receiptCount(window.WorkshopOrders.receivedQuantity(order, line), line.ordered, line.unit);
  }
  function receiptList(lines, label, count) {
    const render = line => `<li><span>${label(line)}</span><div>${count(line)}</div></li>`;
    if (!lines.length) return '';
    const list = items => '<ul class="receipt-counts">' + items.map(render).join('') + '</ul>';
    const more = lines.length > 2 ? '<details class="receipt-more"><summary><span>بقية البنود</span> (' +
      (lines.length - 2) + ')</summary>' + list(lines.slice(2)) + '</details>' : '';
    return list(lines.slice(0, 2)) + more;
  }
  function receiptOverview(meta) {
    if(materials.cash(meta))return '';
    const orders = meta.orders || [];
    const badges = orders.map(order => {
      const badge = `<span class="purchase-sub">LPO <bdi>${escape(order.lpoNumber)}</bdi> · <span>${escape(window.WorkshopOrders.states[order.receiptState])}</span></span>`;
      if (meta.coverage || order.receiptState === 'cancelled') return badge;
      return badge + receiptList(order.lines, line => escape(line.description), line => orderCount(order, line));
    }).join('');
    if (!meta.coverage || (meta.stage === 'warehouse_approval' && !orders.length)) return badges;
    const label = line => line.description ? escape(line.description) :
      `<span>سطر SAP</span> <bdi>${escape(line.sap)}</bdi> · <bdi>${escape(line.code)}</bdi>`;
    return badges + receiptList(meta.coverage, label, coverageCount);
  }
  function coverageDetails(meta) {
    if (materials.cash(meta) || !meta.coverage) return '';
    const headings = ['سطر SAP','كود الصنف','وصف الصنف','الوحدة','كمية الطلب','المغطى بأوامر الشراء','بانتظار LPO','كميات الاستلام'];
    const rows = meta.coverage.map(line => {
      const fields = [line.sap, line.code, line.description || '—', line.unit, line.required, line.ordered, formatQuantity.format(window.WorkshopOrders.outstanding(line.required, line.ordered))];
      return '<tr>' + fields.map(value => '<td>'+escape(value)+'</td>').join('') + '<td>'+(meta.stage === 'warehouse_approval' && !meta.orders.length ? 'بانتظار إصدار أمر الشراء' : coverageCount(line))+'</td></tr>';
    });
    return '<div class="detail-full delivery-table-wrap"><h4>تغطية بنود طلب الشراء</h4><table class="delivery-table"><thead><tr>' +
      headings.map(label => '<th scope="col">'+label+'</th>').join('') + '</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
  }
  const movementLink=(key,value)=>window.WorkshopInventoryLink?.(key,value)||'';
  function orderDetails(meta){
    const orders=meta.orders||[];
    if(materials.cash(meta))return '';
    if(!orders.length)return `<div class="detail-full"><h4>أوامر الشراء والاستلام</h4><p class="missing-value">لم يُسجل أمر شراء LPO بعد.</p></div>`;
    const receiptEntry = feed?.deliverySheetUrl && orders.some(order => order.lines.length && !['received','cancelled','closed_unreceived'].includes(order.receiptState))
      ? `<p><a href="${escape(feed.deliverySheetUrl)}" target="_blank" rel="noopener noreferrer">تحديث الكمية في سجل التوريد</a> · <span>أدخل إجمالي المستلم حتى اليوم لكل بند.</span></p>` : '';
    const quantity=value=>value==null?'غير مسجل':number.format(value);
    return `<div class="detail-full lpo-details"><h4>أوامر الشراء والاستلام</h4>${receiptEntry}${orders.map(order=>`<section class="lpo-card" data-stock-order="${escape(order.lpoNumber)}"><div class="lpo-heading"><h5>LPO <bdi>${escape(order.lpoNumber)}</bdi></h5>${order.lines.some(line=>line.itemCode)?movementLink('lpo',order.lpoNumber):''}<span class="stage stage-${escape(order.receiptState)}">${escape(window.WorkshopOrders.states[order.receiptState])}</span></div><dl class="lpo-meta">${order.takamol?'<div><dt>رقم تكامل</dt><dd><bdi>'+escape(order.takamol)+'</bdi></dd></div>':''}<div><dt>المورد</dt><dd>${escape(order.supplier||'غير مسجل')}</dd></div><div><dt>قيمة الأمر — درهم</dt><dd><bdi>${quantity(order.amountAed)}</bdi></dd></div><div><dt>تاريخ الإصدار</dt><dd>${escape(date(order.issuedDate)||'غير مسجل')}</dd></div><div><dt>موعد التوريد</dt><dd>${escape(date(order.dueDate)||'غير مسجل')}</dd></div><div><dt>تاريخ آخر استلام</dt><dd>${escape(date(order.lastReceiptDate)||'غير مسجل')}</dd></div></dl>${order.lines.length?`<div class="delivery-table-wrap" tabindex="0" role="region" aria-label="كميات التوريد"><table class="delivery-table"><caption class="sr-only">كميات التوريد</caption><thead><tr><th scope="col">البند / الصنف</th><th scope="col">كميات الاستلام</th><th scope="col">آخر استلام</th></tr></thead><tbody>${order.lines.map(line=>`<tr><th scope="row"><bdi>${escape(line.lineNumber)}${line.itemCode?' · '+escape(line.itemCode):''}</bdi><span>${escape(line.description)}</span>${movementLink('item',line.itemCode)}${line.notes?`<small>${escape(line.notes)}</small>`:''}</th><td>${orderCount(order, line)}</td><td>${escape(date(line.lastReceiptDate)||'غير مسجل')}</td></tr>`).join('')}</tbody></table></div>${!order.linesComplete?'<p class="purchase-sub">لم يتأكد تسجيل جميع بنود هذا الأمر.</p>':''}`:'<p class="missing-value">كميات الأصناف والاستلام لم تُسجل بعد.</p>'}${order.notes?`<p>${escape(order.notes)}</p>`:''}</section>`).join('')}<p class="purchase-sub">إغلاق طلب PR يتطلب تأكيد اكتمال جميع أوامره؛ اكتمال LPO واحد لا يغلق الطلب.</p></div>`;
  }
  function detailRow(row){
    const {item,meta,linked}=row;
    const sources=item.sources.map(s=>`<li><span class="source-title">${escape(s.title)}</span><span class="source-locator">${escape(s.locator)} · <bdi>${escape(date(s.date))}</bdi></span></li>`).join('');
    const back = returnPoint?.id === item.id
      ? '<div class="detail-full"><button type="button" class="refresh-button" data-pr-back>الرجوع إلى الجدول</button></div>'
      : '';
    return `<tr id="pr-detail-${escape(item.id)}" class="purchase-detail" ${expanded.has(item.id)?'':'hidden'}><td colspan="6"><div class="detail-grid">${back}<div><h4>الحالة المسجلة</h4><p>${escape(item.status)}</p><p class="detail-meta"><span>آخر تعديل للبند</span>: <time translate="no" datetime="${escape(item.updatedAt||'')}">${escape(window.WorkshopRecordTime(item.updatedAt))}</time> <span>بتوقيت الإمارات</span></p></div><div><h4>جهة المتابعة</h4><p>${escape(item.followUpWith)}</p></div><div><h4>نوع المعاملة</h4><p>${escape(typeLabels[model.transactionType(meta)])}</p></div><div><h4>مرحلة المعاملة</h4><p>${escape(model.stageLabel(meta))}</p></div>${window.WorkshopPurchaseTable.details(item)}${coverageDetails(meta)}${orderDetails(meta)}${window.WorkshopRelations?.forItem(item,feed)||''}${item.notes?`<div class="detail-full"><h4>الملاحظات</h4><p>${escape(item.notes)}</p></div>`:''}${linked.length?`<div class="detail-full"><h4>بنود فنية مرتبطة بنفس الطلب</h4>${linked.map(x=>`<p>${escape(x.title)} — ${escape(x.action)}</p>`).join('')}</div>`:''}<div class="detail-full"><h4>المراجع</h4><ul class="sources">${sources}</ul></div></div></td></tr>`;
  }
  function updateLayoutControls() {
    for (const button of $('pr-layout-switch').querySelectorAll('[data-pr-layout]')) {
      button.setAttribute('aria-pressed', String(layout === button.dataset.prLayout));
    }
    $('pr-order-note').hidden=type==='petty_cash'||layout!=='table';
    $('pr-cash-note').hidden=type!=='petty_cash'||layout!=='table';
    $('pr-sort-hint').hidden = layout === 'table' && Boolean(sortKey);
  }

  function renderRows(resetTableScroll = false){
    if(!feed)return;
    const scope=scopedRows(),options=stageOptions(scope);
    const candidates=exactNumber?scope.filter(matchesNumber):scope;
    const visible=candidates.filter(x=>matchesStage(x,stage,options)&&(exactNumber||!query||normal(I.search([x.item.title,...materials.search(x.item),x.meta.prNumber,materials.cash(x.meta)?null:x.meta.lpoNumber,x.meta.budgetCode,x.item.status,x.item.owner,x.item.followUpWith,x.item.action,typeLabels[model.transactionType(x.meta)],model.stageLabel(x.meta),...(materials.cash(x.meta)?[]:x.meta.orders||[]).flatMap(o=>[o.lpoNumber,o.takamol,o.supplier,...o.lines.flatMap(l=>[l.itemCode,l.description])])])).includes(normal(query))));
    window.WorkshopPresentation?.setItems('procurement', visible.map(({item})=>item), stage==='all'?typeLabels[type]:(Object.fromEntries(options)[stage]||'حالات أخرى'));
    $('pr-count').textContent=visible.length+' / '+scope.length;
    $('pr-empty').hidden=visible.length!==0;$('pr-records').hidden=visible.length===0;
    if (layout === 'table') {
      const records = $('pr-records');
      const oldGrid = records.querySelector('.pr-grid-scroll');
      const left = Boolean(oldGrid?.querySelector('.pr-cash-grid')) === (type==='petty_cash') ? oldGrid?.scrollLeft || 0 : 0;
      const top = resetTableScroll ? 0 : oldGrid?.scrollTop || 0;
      const active = document.activeElement;
      const focusedItem = records.contains(active) ? active.dataset.prOpen : null;
      const focusedSort = records.contains(active) ? active.dataset.prSort : null;
      const gridFocused = oldGrid && active === oldGrid;
      records.innerHTML = visible.length ? window.WorkshopPurchaseTable.render(visible, sortKey, descending, activeOrderStages, type) : '';
      const grid = records.querySelector('.pr-grid-scroll');
      if (grid) {
        grid.scrollLeft = left;
        grid.scrollTop = top;
        const focus = focusedItem ? grid.querySelector(`[data-pr-open="${CSS.escape(focusedItem)}"]`) :
          focusedSort ? grid.querySelector(`[data-pr-sort="${CSS.escape(focusedSort)}"]`) : gridFocused ? grid : null;
        focus?.focus({preventScroll:true});
      }
      return;
    }
    const sections=options.filter(([id])=>id!=='all').map(([id,label])=>{
      // A request has one row in the overview even if its orders match another filter.
      if (stage !== 'all' && stage !== id) return '';
      const group = stage === 'all' ? visible.filter(row => groupStage(row,options) === id) : visible;
      if (!group.length) return '';
      const body=group.map(row=>{
        const {item,meta}=row;
        const orderBadges = activeOrderStages(meta).map(id =>
          `<span class="stage stage-${escape(id)}">${escape(model.stageLabels[id])}</span>`
        ).join(' ');
        const amount=typeof meta.amountAed==='number'?`<bdi>${number.format(meta.amountAed)}</bdi><span class="purchase-sub">${meta.amountBasis==='estimated'?'قيمة تقديرية':meta.amountBasis==='quoted'?'قيمة العرض':'قيمة مسجلة'}</span>`:'<span class="missing-value">غير مسجل</span>';
        return `<tr class="purchase-row"><td class="purchase-number">${rows.indexOf(row)+1}</td><td class="purchase-topic"><span class="purchase-reference">${requestReference(meta,item)}</span><h4>${escape(item.title)}</h4>${receiptOverview(meta)}${window.WorkshopPurchaseTable.cashButton(item)}</td><td class="purchase-amount" data-label="القيمة بالدرهم">${amount}${meta.amountNote?`<span class="purchase-sub">${escape(meta.amountNote)}</span>`:''}</td><td class="purchase-budget" data-label="بند الموازنة"><bdi>${escape(meta.budgetCode||'غير مسجل')}</bdi></td><td class="purchase-action"><span class="stage stage-${escape(item.stage)}">${escape(model.stageLabel(meta))}</span> ${orderBadges}<p>${escape(item.action)}</p><span class="purchase-sub">${escape(item.owner)} · آخر معلومة <bdi>${escape(date(item.informationDate))}</bdi></span></td><td class="purchase-toggle">${window.WorkshopAdmin?.canEdit() && !(materials.cash(meta) && materials.summary(item).lines.length)?`<button type="button" class="edit-button" data-edit="${escape(item.id)}" aria-label="تعديل ${escape(item.title)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16Z"/></svg></button>`:''}<button class="expand-button" type="button" data-pr-item="${escape(item.id)}" aria-label="تفاصيل ${escape(item.title)}" aria-expanded="${expanded.has(item.id)}" aria-controls="pr-detail-${escape(item.id)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button></td></tr>${detailRow(row)}`;
      }).join('');
      return `<section class="purchase-stage-group" aria-label="${escape(label)}"><h4 class="purchase-stage-heading">${escape(label)} <span>${group.length}</span></h4><table class="purchase-table"><thead><tr><th scope="col">#</th><th scope="col">رقم الطلب والموضوع</th><th scope="col">القيمة — درهم</th><th scope="col">الموازنة</th><th scope="col">الحالة والإجراء المطلوب</th><th scope="col"><span class="sr-only">التفاصيل</span></th></tr></thead><tbody>${body}</tbody></table></section>`;
    }).join('');
    $('pr-records').innerHTML=sections;
  }
  function renderFilters(){
    const scope=scopedRows(),options=stageOptions(scope);
    $('pr-type-filters').innerHTML=model.transactionTypes.map(([id,label])=>`<button type="button" data-pr-type="${id}" class="filter-button ${type===id?'active':''}" aria-pressed="${type===id}">${escape(label)}<span class="filter-count">${id==='all'?rows.length:rows.filter(row=>model.transactionType(row.meta)===id).length}</span></button>`).join('');
    const buttons=stages=>stages.map(([id,label])=>`<button type="button" data-pr-stage="${id}" class="filter-button ${stage===id?'active':''}" aria-pressed="${stage===id}">${escape(label)}<span class="filter-count">${scope.filter(row=>matchesStage(row,id,options)).length}</span></button>`).join('');
    const cash=type==='petty_cash';
    $('pr-filters').innerHTML=buttons([...operationalOptions(cash?model.pettyCashStages:model.primaryStages), ...terminalFilters]);
    const secondary=[...(cash?[]:operationalOptions(model.secondaryStages)),...options.filter(([id])=>id==='other'||(id==='closed_unreceived'&&scope.some(row=>rowStage(row)===id)))];
    $('pr-secondary-filters').innerHTML=buttons(secondary);
    $('pr-secondary-statuses').hidden=secondary.length===0;
    $('pr-order-note').hidden=cash||layout!=='table';
    $('pr-cash-note').hidden=!cash||layout!=='table';
    $('pr-summary').hidden=cash||type==='contract';
    $('pr-paid-closed').hidden=cash;
    const stats=model.metrics(scope.filter(row=>['pr','direct'].includes(model.transactionType(row.meta)) && !['cancelled','closed_complete','closed_unreceived'].includes(rowStage(row))));
    $('pr-numbered').textContent=stats.numbered;$('pr-unnumbered').textContent=stats.unnumbered;$('pr-quotes').textContent=stats.quotes;$('pr-received').textContent=stats.received;
  }
  function setLayout(next, remember = true) {
    layout = next;
    if (remember) {
      try { localStorage.setItem(layoutStore, next); } catch {}
    }
    updateLayoutControls();
    renderRows();
  }

  function openFromTable(button) {
    const grid = button.closest('.pr-grid-scroll');
    const id = button.dataset.prOpen;
    returnPoint = {id, type, stage, query, left:grid.scrollLeft, top:grid.scrollTop, pageY:window.scrollY};
    expanded.add(id);
    setLayout('details', false);
    const back = $('pr-detail-' + id)?.querySelector('[data-pr-back]');
    back?.focus({preventScroll:true});
    back?.scrollIntoView({block:'center', behavior:'instant'});
  }

  function showTable() {
    const point = returnPoint;
    returnPoint = null;
    setLayout('table');
    if (!point || type !== point.type || stage !== point.stage || query !== point.query) return;
    const grid = $('pr-records').querySelector('.pr-grid-scroll');
    if (!grid) return;
    grid.scrollLeft = point.left;
    grid.scrollTop = point.top;
    const target = grid.querySelector(`[data-pr-open="${CSS.escape(point.id)}"]`);
    (target || grid).focus({preventScroll:true});
    window.scrollTo({top:point.pageY, behavior:'instant'});
    if (target && (target.getBoundingClientRect().bottom < grid.getBoundingClientRect().top ||
                   target.getBoundingClientRect().top > grid.getBoundingClientRect().bottom)) {
      target.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
    }
  }

  $('pr-layout-switch').addEventListener('click', event => {
    const button = event.target.closest('[data-pr-layout]');
    if (!button || button.dataset.prLayout === layout) return;
    if (button.dataset.prLayout === 'table') showTable();
    else setLayout('details');
  });
  updateLayoutControls();

  window.addEventListener('workshop-data',event=>{
    feed=event.detail;const F=window.WorkshopFollowups;rows=model.getRows(feed);
    $('overview-tab-count').textContent=feed.items.filter(item=>!F.isClosed(item,feed)).length;$('procurement-tab-count').textContent=rows.length;
    $('non-purchase-tab-count').textContent=feed.items.filter(item=>F.isGeneral(item,feed)&&!F.isClosed(item,feed)).length;
    $('plans-tab-count').textContent=feed.items.filter(item=>F.home(item,feed)==='development'&&!F.isClosed(item,feed)).length;
    $('closed-tab-count').textContent=F.archiveEntries(feed).length;
    const locating=locateNumber && selectedView==='procurement';
    locateNumber=false;
    if(locating)for(const row of rows.filter(matchesNumber))expanded.add(row.item.id);
    renderFilters();renderRows();
    if(locating)requestAnimationFrame(()=>{
      if(!exactNumber||selectedView!=='procurement'||document.querySelector('dialog[open]'))return;
      const panel=$('pr-records');
      const order=[...panel.querySelectorAll('[data-stock-order]')].find(node=>node.dataset.stockOrder===linkedNumber);
      (order||panel.querySelector('.purchase-row')||$('pr-search')).scrollIntoView({block:'start'});
    });
    if(locateCash && query===linkedRef && type==='petty_cash' && selectedView==='procurement'
        && rows.some(r=>materials.cash(r.meta) && materials.summary(r.item).ref===linkedRef)){
      locateCash=false;
      requestAnimationFrame(() => {
        if(query===linkedRef && selectedView==='procurement' && !document.querySelector('dialog[open]'))
          $('pr-records').querySelector('.pc-launch,.pc-wait')?.scrollIntoView({block:'center',inline:'nearest'});
      });
    }
  });
  $('pr-type-filters').addEventListener('click',event=>{const button=event.target.closest('[data-pr-type]');if(!button)return;type=button.dataset.prType;stage='all';if(['settlement','lpo','due'].includes(sortKey)){sortKey='';descending=false;}updateLayoutControls();saveFilters();renderFilters();renderRows(true);$('pr-type-filters').querySelector(`[data-pr-type="${type}"]`)?.focus({preventScroll:true});window.WorkshopMotion?.reveal($('pr-records'));});
  for(const id of ['pr-filters','pr-secondary-filters'])$(id).addEventListener('click',event=>{const button=event.target.closest('[data-pr-stage]');if(!button)return;stage=button.dataset.prStage;saveFilters();renderFilters();renderRows(true);$(id).querySelector(`[data-pr-stage="${stage}"]`)?.focus({preventScroll:true});window.WorkshopMotion?.reveal($('pr-records'));});
  $('pr-search').addEventListener('input',event=>{locateNumber=exactNumber=false;query=event.target.value;renderRows(true);});
  $('pr-clear').addEventListener('click',()=>{locateNumber=exactNumber=false;type='all';stage='all';query='';$('pr-search').value='';saveFilters();renderFilters();renderRows(true);});
  $('pr-records').addEventListener('click',event=>{
    if(event.target.closest('.pc-signin')){
      if(!$('admin-open').hidden) $('admin-open').click();
      return;
    }
    const lines = event.target.closest('[data-pr-lines]');
    if (lines) { window.WorkshopPurchaseTable.toggle(lines); return; }
    const sort = event.target.closest('[data-pr-sort]');
    if (sort) {
      const key = sort.dataset.prSort;
      // A third click restores the register's stage and priority order.
      if (key === sortKey && descending) { sortKey = ''; descending = false; }
      else { descending = key === sortKey; sortKey = key; }
      updateLayoutControls();
      renderRows(true);
      return;
    }
    const topic = event.target.closest('[data-pr-open]');
    if (topic) { openFromTable(topic); return; }
    if (event.target.closest('[data-pr-back]')) { showTable(); return; }
    if(window.WorkshopRelations?.handle(event))return;
    const edit=event.target.closest('button[data-edit]');
    if(edit){window.WorkshopAdmin?.open(edit.dataset.edit);return;}
    const button=event.target.closest('[data-pr-item]');if(!button)return;const id=button.dataset.prItem,open=!expanded.has(id);if(open)expanded.add(id);else expanded.delete(id);button.setAttribute('aria-expanded',String(open));$('pr-detail-'+id).hidden=!open;if(open)window.WorkshopMotion?.reveal($('pr-detail-'+id).querySelector('.detail-grid'),'detail');});
  const viewFromHash=()=>purchaseHash()||(!location.hash&&linkedNumber)?'procurement':location.hash==='#letters'?'letters':location.hash==='#jobs'?'jobs':location.hash==='#stats'?'stats':location.hash==='#plans'?'plans':location.hash==='#non-purchase'?'non-purchase':location.hash==='#closed'?'closed':location.hash==='#overview'?'overview':'non-purchase';
  window.WorkshopPurchases={orderDetails,reveal(id){
    const item=feed?.items.find(item=>item.id===id);
    if(item&&window.WorkshopFollowups.isClosed(item,feed)){window.WorkshopArchive?.reveal('item:'+id);return;}
    if(!rows.some(row=>row.item.id===id))return;
    locateNumber=exactNumber=false;
    type=model.transactionType(item.procurement);stage='all';query='';$('pr-search').value='';expanded.add(id);saveFilters();
    returnPoint = null;
    selectView('procurement');renderFilters();setLayout('details', false);
    const target=$('pr-detail-'+id);
    target?.scrollIntoView({block:'center',behavior:'smooth'});
  }};
  window.addEventListener('hashchange',()=>selectView(viewFromHash(),false));
  // Reformat locale-dependent dates and refresh bilingual search results immediately.
  window.addEventListener('workshop-session',()=>{if(feed)renderRows();});
  window.addEventListener('workshop-translations',()=>{if(feed && (I.language==='en'||query))renderRows();});
  window.addEventListener('workshop-language',()=>{renderFilters();renderRows();});
  selectView(viewFromHash(),false);
})();

