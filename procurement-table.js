'use strict';
(() => {
  const model = window.WorkshopProcurement;
  const materials = window.WorkshopMaterials;
  const i18n = window.WorkshopI18n;
  const metrics = [['count','عدد البنود'],['value','قيمة المواد'],['received','المستلم'],['spent','المصروف']];
  const basic = [['number','المرجع'],['subject','الموضوع'],['materials','المواد والمبالغ بالدرهم'],['stage','مرحلة المعاملة']];
  const orders = [['lpo','رقم LPO'], ['supplier','المورد'], ['due','موعد التوريد']];
  const tail = [['owner','المسؤول'], ['contact','جهة المتابعة'], ['action','الإجراء المطلوب'], ['date','تاريخ المعلومة']];
  const opened = new Set();
  const missing = '—';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const dateCell = value => value
    ? `<time datetime="${escape(value)}" dir="ltr">${escape(value.split('-').reverse().join('/'))}</time>`
    : missing;
  const format = new Intl.NumberFormat('en-AE',{maximumFractionDigits:2});
  const money = n => Number.isFinite(n) ? format.format(n) : missing;
  const quantity = n => Number.isFinite(n) ? n.toLocaleString('en-AE',{maximumSignificantDigits:15}) : missing;
  const bases = {estimated:'تقديرية',quoted:'عرض سعر',recorded:'مسجلة',orders:'قيمة الأوامر'};
  const bdi = value => `<bdi dir="auto">${escape(value || missing)}</bdi>`;
  const tip = (label,value) => `<span title="${escape(label)}">${value}</span>`;
  const cash = meta => materials.cash(meta);

  function orderList(meta) {
    if (cash(meta)) return [];
    const list = meta.orders || [];
    if (meta.lpoNumber && !list.some(order => order.lpoNumber === meta.lpoNumber)) {
      return [...list, {lpoNumber:meta.lpoNumber}];
    }
    return list;
  }
  function reference(meta, m) {
    if (cash(meta)) return m.ref ? bdi(m.ref) : '<span>النثريات</span>';
    const type = model.transactionType(meta);
    if (meta.prNumber) return bdi((meta.numberType || (type==='direct' ? 'DPR' : 'PR'))+' '+meta.prNumber);
    if (type!=='pr') return escape(model.transactionLabels[type]);
    if (meta.kind==='planning') return 'احتياج مستقبلي';
    return meta.lpoNumber || meta.orders?.length ? missing : 'رقم PR لم يصدر';
  }
  function sortValue({item,meta,m}, key) {
    if (metrics.some(([id])=>key===id)) return m[key];
    switch (key) {
      case 'number': return cash(meta) ? m.ref : meta.prNumber;
      case 'subject': return item.title;
      case 'stage': return model.stageLabel(meta);
      case 'settlement': return m.settlement;
      case 'lpo': return orderList(meta).map(o=>o.lpoNumber).filter(Boolean).join(' · ');
      case 'supplier': return cash(meta) ? m.suppliers?.join(' · ') : orderList(meta).map(o=>o.supplier).filter(Boolean).join(' · ');
      case 'due': return orderList(meta).map(o=>o.dueDate).filter(Boolean).sort()[0];
      case 'owner': return item.owner;
      case 'contact': return item.followUpWith;
      case 'action': return item.action;
      case 'date': return item.informationDate;
    }
  }
  function sorted(rows,key,descending) {
    if (!key) return rows;
    const collator = new Intl.Collator(i18n.locale,{numeric:true,sensitivity:'base'});
    const entries=rows.map(row=>({row,value:sortValue(row,key)}));
    const empty = v => v==null || v==='';
    entries.sort(({value:a},{value:b})=>{
      if(empty(a)||empty(b)) return Number(empty(a))-Number(empty(b));
      const cmp=typeof a==='number' && typeof b==='number' ? a-b : collator.compare(i18n.t(a),i18n.t(b));
      return cmp*(descending?-1:1);
    });
    return entries.map(e=>e.row);
  }
  function sortButton([key,label],sortKey,descending) {
    const active=key===sortKey;
    const arrow=active ? (descending?'▾':'▴') : '↕';
    return `<button type="button" data-pr-sort="${key}" aria-pressed="${active}"><span>${label}</span><span class="pr-grid-indicator" aria-hidden="true">${arrow}</span></button>`;
  }
  function header(column,key,descending) {
    const [id,label]=column, group=id==='materials';
    const active=id===key || (group && metrics.some(([k])=>k===key));
    const aria=active?` aria-sort="${descending?'descending':'ascending'}"`:'';
    const body=group ? `<div class="pr-measure-title">${label}</div><div class="pr-measures">${metrics.map(c=>sortButton(c,key,descending)).join('')}</div>` : sortButton(column,key,descending);
    return `<th scope="col" class="pr-grid-${id}"${aria}>${body}</th>`;
  }
  function orderCell(list,content) {
    return list.length ? list.map(order=>`<span class="pr-grid-order">${content(order)}</span>`).join('') : missing;
  }
  function cashButton(item) {
    if(!cash(item.procurement)) return '';
    const m=materials.summary(item);
    if(!m.lines.length) return !m.ref || m.unavailable ? '' :
      '<small class="pc-wait">تسجيل الحركات بانتظار ربط بنود الطلب.</small>';
    const admin=window.WorkshopAdmin;
    if(!admin?.canEdit?.()) return '<small class="pc-wait">سجّل الدخول بحساب مخوّل لعرض حركات النثريات والموافقات.</small>'+
      '<button type="button" class="pc-signin" aria-haspopup="dialog" aria-controls="admin-login">تسجيل الدخول</button>';
    if(!admin.canCash?.()) return admin.cashReady?.()
      ? '<small class="pc-wait">تسجيل النثريات غير متاح لهذا الحساب.</small>'
      : '<small class="pc-wait">تسجيل الحركات بانتظار تحديث خدمة الحفظ.</small>';
    return '<button class="pc-launch" type="button" aria-haspopup="dialog" data-petty-open="'+escape(item.id)+'">حركات النثريات والموافقات</button>';
  }
  const inventoryLink=(key,value)=>window.WorkshopInventoryLink?.(key,value)||'';
  function lineList(m) {
    if(!m.lines.length) return '';
    const detailCount=m.count>m.lines.length
      ? '<small class="pr-detail-count"><span>تفاصيل متاحة</span> '+m.lines.length+' <span>من</span> '+m.count+'</small>' : '';
    return detailCount+'<ul class="pr-material-lines">'+m.lines.map(l=>{
      const name = [l.description, l.code, l.equipment].filter(Boolean).map(bdi).join(' · ') || bdi(l.id);
      const translated = i18n?.t?.(l.unit) || l.unit;
      const unit = i18n?.language!=='en' ? translated :
        l.required===1 ? (translated==='pcs' ? 'pc' : translated) :
          ['key','service','set','pair','pump','hose'].includes(translated) ? translated+'s' : translated;
      const qty = l.required==null ? '' : bdi(quantity(l.required)+' '+unit);
      const receipt = l.received==null ? '' : ' · <span>المستلم أو المنفّذ</span> '+bdi(quantity(l.received));
      const used = l.used==null ? '' : ' · <span>المستخدم</span> '+bdi(quantity(l.used));
      const payment=l.paid==null?'':' · <span>المدفوع للبند (د.إ)</span> '+bdi(money(l.paid));
      const stock = m.ref && (!/^\d{8}$/.test(l.code)||l.unit==='خدمة') ? '' : inventoryLink('item',l.code);
      return `<li><span>${name||bdi(l.id)}${stock}</span><span>${qty}${receipt}${used}${payment}</span></li>`;
    }).join('')+'</ul>';
  }
  function measures(item,m,interactive=true) {
    const isCash=cash(item.procurement);
    const id=escape(item.id);
    const label=(m.partial?'≥ ':'')+money(m.count);
    const toggle=interactive && m.lines.length
      ? `<button type="button" data-pr-lines="${id}" aria-controls="pr-lines-${id}" aria-expanded="${opened.has(item.id)}"><span class="sr-only">عرض المواد</span><bdi dir="ltr">${label}</bdi><span aria-hidden="true">⌄</span></button>`
      : `<bdi dir="ltr">${label}</bdi>`;
    const basis=m.value==null?'':(bases[m.basis]||'');
    const units=m.lines.filter(l=>l.received>0).length;
    const progress= !isCash && units && m.received==null
      ? `<small><span>بنود مستلمة</span> ${units}</small>` : '';
    const receivedLabel=isCash ? 'العهدة المستلمة' : m.receiptFromOrders ? 'قيمة الأوامر المستلمة بالكامل' : 'قيمة المواد المستلمة';
    const alerts=m.unavailable ? 'تعذرت قراءة سجل النثريات' : m.review ? 'توجد بيانات تحتاج مراجعة' : '';
    return `<div class="pr-measures">
      <div>${toggle}</div>
      <div><bdi dir="ltr">${money(m.value)}</bdi>${basis?`<small>${basis}</small>`:''}</div>
      <div>${tip(receivedLabel,`<bdi dir="ltr">${money(m.received)}</bdi>`)}${progress}</div>
      <div><bdi dir="ltr">${money(m.spent)}</bdi></div>
    </div>${alerts?`<small class="pr-review">${alerts}</small>`:''}`;
  }
  function details(item) {
    const m=materials.summary(item);
    const settlement=m.settlement ? `<div><span>حالة التسوية</span> · <strong>${escape(m.settlement)}</strong></div>` : '';
    const stock=!cash(item.procurement)&&m.lines.some(line=>line.code)
      ? inventoryLink('pr',item.procurement.prNumber) : '';
    return `<div class="detail-full pr-material-details"><h4>المواد والمبالغ بالدرهم</h4>${stock}
      <div class="pr-measures pr-measure-labels">${metrics.map(([k,label])=>`<span>${k==='received' && cash(item.procurement)?'العهدة المستلمة':label}</span>`).join('')}</div>
      ${measures(item,m,false)}${settlement}${cashButton(item)}${lineList(m)}</div>`;
  }
  function rowHtml({item,meta,m},activeOrderStages,onlyCash) {
    const list=orderList(meta), isCash=cash(meta), id=escape(item.id);
    const badge=(key,label)=>`<span class="stage stage-${escape(key)}">${escape(label)}</span>`;
    const stages=[badge(meta.stage,model.stageLabel(meta))];
    if(!isCash) for(const key of activeOrderStages(meta)){
      if(key!==meta.stage) stages.push(badge(key,model.stageLabels[key]));
    }
    // The translation key is the full title, including the SMRF number and year.
    const subject = isCash ? i18n?.t?.(item.title) || item.title : item.title;
    const title = isCash && m.ref && subject?.startsWith(m.ref)
      ? subject.slice(m.ref.length).replace(/^[\s–—-]+/,'') || subject : subject;
    const supplier=isCash ? (m.suppliers||[]).map(bdi).join(' · ') || missing :
      orderCell(list,o=>tip(o.supplier||'',bdi(o.supplier)));
    const cashState=`<td class="pr-grid-settlement"${onlyCash?'':' colspan="3"'}>${onlyCash?'':'<small>حالة التسوية</small>'}${bdi(m.settlement)}${!onlyCash&&m.suppliers?.length?`<small>${supplier}</small>`:''}</td>`;
    const orderCells=isCash ? cashState+(onlyCash?`<td class="pr-grid-supplier">${supplier}</td>`:'') :
      `<td class="pr-grid-lpo">${orderCell(list,o=>bdi(o.lpoNumber))}</td>
       <td class="pr-grid-supplier">${supplier}</td>
       <td class="pr-grid-due">${orderCell(list,o=>dateCell(o.dueDate))}</td>`;
    const field=(key,value)=>`<td class="pr-grid-${key}"><span class="pr-grid-text" dir="auto" title="${escape(value)}">${escape(value)||missing}</span></td>`;
    return `<tr>
      <td class="pr-grid-number">${reference(meta,m)}</td>
      <th scope="row" class="pr-grid-subject"><button type="button" class="pr-grid-open" data-pr-open="${id}"><span class="sr-only">تفاصيل</span> <span class="pr-grid-text" dir="auto" title="${escape(item.title)}">${escape(title)||missing}</span></button>${cashButton(item)}</th>
      <td class="pr-grid-materials">${measures(item,m)}${m.lines.length?`<div id="pr-lines-${id}" ${opened.has(item.id)?'':'hidden'}>${lineList(m)}</div>`:''}</td>
      <td class="pr-grid-stage">${stages.join(' ')}</td>
      ${orderCells}${field('owner',item.owner)}${field('contact',item.followUpWith)}${field('action',item.action)}
      <td class="pr-grid-date">${dateCell(item.informationDate)}</td></tr>`;
  }
  function totals(rows) {
    if (!rows.length) return '';
    const active=rows.filter(({meta,item})=>meta.stage!=='cancelled' && item.stage!=='cancelled');
    if (!active.length) return '';
    function subtotal(group,key,label) {
      if(!group.length) return '';
      const values=group.map(({m})=>m[key]).filter(Number.isFinite);
      const partial=values.length<group.length || (key==='count' && group.some(({m})=>m.partial));
      const total=values.length?money(materials.sum(values)):missing;
      return `<div><span>${label}</span> <bdi dir="ltr">${total}</bdi>${partial&&values.length?'<small>جزئي</small>':''}</div>`;
    }
    // Cash advances and the value of goods received have different meanings.
    const sums=metrics.map(([key,label])=>key==='received'
      ? subtotal(active.filter(r=>!cash(r.meta)),key,'قيمة المواد المستلمة') +
        subtotal(active.filter(r=>cash(r.meta)),key,'العهدة المستلمة')
      : subtotal(active,key,label));
    const heading=rows.length===active.length?'إجمالي المسجّل في النتائج':'الإجمالي دون الملغى';
    return `<div class="pr-rollup"><strong>${heading}</strong>${sums.join('')}<span>درهم</span></div>`;
  }
  function render(rows,sortKey,descending,activeOrderStages=()=>[],type='all') {
    const onlyCash=type==='petty_cash' || (rows.length>0 && rows.every(r=>cash(r.meta)));
    const columns=onlyCash ? [['number','رقم SMRF'],...basic.slice(1),['settlement','حالة التسوية'],orders[1],...tail] : [...basic,...orders,...tail];
    const entries=rows.map(row=>({...row,m:materials.summary(row.item)}));
    const head=columns.map(c=>header(c,sortKey,descending)).join('');
    const body=sorted(entries,sortKey,descending).map(r=>rowHtml(r,activeOrderStages,onlyCash)).join('');
    return totals(entries)+`<div class="pr-grid-scroll" tabindex="0" role="region" aria-label="معاملات الشراء"><table class="pr-grid${onlyCash?' pr-cash-grid':''}"><caption class="sr-only">معاملات الشراء</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  function toggle(button) {
    const key=button.dataset.prLines, panel=document.getElementById('pr-lines-'+key);
    if(!panel) return;
    panel.hidden=!panel.hidden;
    if (panel.hidden) opened.delete(key); else opened.add(key);
    button.setAttribute('aria-expanded',String(!panel.hidden));
  }
  window.WorkshopPurchaseTable = {render,details,toggle,cashButton};
})();
