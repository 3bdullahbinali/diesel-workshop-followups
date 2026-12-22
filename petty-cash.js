'use strict';
(() => {
  const I = window.WorkshopI18n;
  const t = (ar, en) => (I?.language || document.documentElement.lang) === 'en' ? en : ar;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[c]);
  const bdi = value => '<bdi>' + esc(value) + '</bdi>';
  const label = value => bdi(I?.t(value) || value);
  const money = n => n == null ? '—' : bdi(Number(n).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2}));
  const amount = n => money(n) + ' ' + t('د.إ','AED');
  const cashLeft = () => Math.round((state.advance - state.spent - state.returned) * 100) / 100;
  const stock = line => Number((line.received - line.used).toFixed(6));
  const date = s => bdi(String(s || '').replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$3/$2/$1'));
  const evidenceDate = row => (row.imported ? t('تاريخ المصدر ','Source date ') : '') + date(row.date);
  const button = (action, title, attributes = '', variant = '') =>
    `<button type="button" data-cash="${action}" class="${variant}" ${attributes}>${title}</button>`;
  const names = {
    need:['تحديد الاحتياج','Need confirmed'], form:['إعداد نموذج SMRF','SMRF prepared'],
    store:['موافقة المستودع بالبريد','Warehouse approval by email'], engineer:['موافقة المهندس المسؤول','Responsible engineer approval'],
    head:['موافقة رئيس القسم','Section head approval'], director:['اعتماد مدير الإدارة','Department director approval'],
    advance:['استلام العهدة النقدية','Cash advance received'], receiptEmail:['إرسال بريد تأكيد استلام العهدة','Email confirming receipt of the advance'],
    buy:['شراء واستلام','Payment or receipt'], use:['تسجيل استخدام','Record use'],
    invStore:['توقيع المستودع','Warehouse signature'], invEngineer:['توقيع المهندس','Engineer signature'],
    invHead:['توقيع رئيس القسم','Section head signature'], invDirector:['توقيع مدير الإدارة','Director signature'],
    stamp:['ختم م. منير أو مسؤول الصرف','Stamp by Eng. Muneer or disbursement officer'],
    refund:['رد المبلغ المتبقي','Return unspent cash'], finalEmail:['إرسال بريد التسوية مع الفواتير','Settlement email sent with invoices'],
    settled:['تأكيد التسوية','Settlement confirmed']
  };
  const stepName = key => names[key] ? t(...names[key]) : esc(key);
  const initial = ['need','form','store','engineer','head','director','advance','receiptEmail'];
  const signing = ['invStore','invEngineer','invHead','invDirector','stamp'];
  const settlement = ['refund','finalEmail','settled'];
  const modal = document.createElement('dialog');
  modal.className = 'pc-modal';
  modal.id = 'petty-cash-dialog';
  modal.setAttribute('translate','no');
  modal.setAttribute('aria-labelledby','pc-title');
  document.body.append(modal);

  let id, state, active, edit, saving = false, revision = 0;
  function screen(content, message = '') {
    modal.innerHTML = `
      <div class="pc-bar">
        <h2 id="pc-title" tabindex="-1">${t('النثريات','Petty cash')} ${state ? '· '+bdi(state.ref) : ''}</h2>
        ${!edit ? button('refresh',t('تحديث','Refresh')) : ''}
        ${button('close','×',`aria-label="${t('إغلاق','Close')}"`,'pc-close')}
      </div>
      <div class="pc-body">
        <div role="status" class="pc-message" ${message?'':'hidden'}>${message}</div>
        ${content}
      </div>`;
    modal.scrollTop = 0;
    if (modal.open) modal.querySelector('h2').focus({preventScroll:true});
  }
  function totals() {
    return '<div class="pc-totals">' + [
      [t('قيمة الطلب','Requested'),state.amount], [t('العهدة المستلمة','Cash received'),state.advance],
      [t('المدفوع للموردين','Supplier payments'),state.spent], [t('المُرجع','Cash returned'),state.returned],
      [t('رصيد العهدة','Cash on hand'),cashLeft()]
    ].map(([title,value])=>`<div>${title}<strong>${amount(value)}</strong></div>`).join('') + '</div>';
  }
  function overview(success = '') {
    edit = null;
    const tabs = {lines:t('المواد والخدمات','Materials & services'),steps:t('الموافقات والتسوية','Approvals & settlement'),log:t('سجل الحركات','Ledger')};
    const heads = Object.entries(tabs).map(([key,title]) =>
      button('tab', title, `data-tab="${key}" aria-pressed="${key===active}"`)).join('');
    const body = active==='lines' ? materials() : active==='steps' ? workflow() : history();
    screen(`<div class="pc-topic"><span>${label(state.title)}</span>
      <strong>${[state.stage,state.settlement].filter(Boolean).map(label).join(' · ')}</strong></div>
      ${totals()}
      ${state.warning ? '<p class="pc-caution">'+label(state.warning)+'</p>' : ''}
      <div class="pc-nav">${heads}</div>${body}`,success);
  }
  function materials() {
    const lineFields = [t('المطلوب','Required'),t('المستلم أو المنفذ','Received or completed'),t('المستخدم','Used'),t('الرصيد','In stock'),t('المدفوع (د.إ)','Paid (AED)')];
    const rows = state.lines.map((line,i) => {
      const attrs = `data-index="${i}"`;
      return `<div class="pc-line">
        <div class="pc-item"><strong>${bdi(line.id)} · ${label(line.description)}</strong>
          <small>${[line.equipment,line.unit].filter(Boolean).map(label).join(' · ')}</small></div>
        ${[bdi(line.required),bdi(line.received ?? '—'),line.unit==='خدمة'?'—':bdi(line.used ?? '—'),line.unit==='خدمة'?'—':bdi(stock(line)),money(line.paid || null)]
          .map((v,j)=>`<div class="pc-val"><small>${lineFields[j]}</small>${v}</div>`).join('')}
        <div class="pc-actions">
          ${state.canTrade && (cashLeft()>0 || line.required>line.received) && (!state.closed || line.lateReceipt) ?
            button('buy',state.closed?t('تسجيل استلام','Record receipt'):stepName('buy'),attrs,'pc-tint') : ''}
          ${state.canUse && line.unit!=='خدمة' && stock(line)>0 ? button('use',stepName('use'),attrs) : ''}
        </div>
      </div>`;
    }).join('');
    const noSplit = state.movements.filter(m=>!m.line && m.paid>0).reduce((sum,m)=>sum+Number(m.paid),0);
    const notice = state.canTrade && state.closed
      ? t('تمت التسوية. سجّل فقط استلام المستحق من المواد واستخدام المخزون.','Settled. Only outstanding receipts and stock use can be recorded.')
      : state.canTrade
      ? t('سجّل المدفوع والكمية لكل بند. عند التركيب أضف حركة استخدام لكل معدّة.','Record the amount paid and the quantity received for each item. When fitting parts, record usage separately for each asset.')
      : state.closed || state.canUse
        ? t('يمكن متابعة استخدام الكميات المتبقية بعد التسوية متى كانت متاحة.','Remaining stock can still be issued after settlement when available.')
        : t('تابع الموافقات واستلام العهدة قبل الشراء.','Check approvals and advance receipt before purchasing.');
    return `<div class="pc-topic"><span>${notice}</span>
        ${state.canTrade && !state.closed && cashLeft()>0 ? button('buy',t('دفعة إجمالية بلا تفصيل','Unallocated payment'),'data-index="-1"') : ''}</div>
      ${noSplit ? '<p class="pc-caution">'+t('مدفوع دون توزيع على البنود','Paid without a line breakdown')+' · '+amount(noSplit)+'</p>' : ''}
      ${rows ? `<div class="pc-list"><div class="pc-line pc-columns"><span>${t('البند والمعدّة المطلوبة','Line & requested asset')}</span>
        ${lineFields.map(l=>'<span>'+l+'</span>').join('')}<span>${t('الحركة','Action')}</span></div>${rows}</div>`
        : '<p>'+t('لم تُربط مواد بهذا الطلب.','No materials linked to this request.')+'</p>'}`;
  }
  function checklist(keys, invoice, index) {
    const next = invoice ? invoice.next : state.next;
    return '<ol class="pc-checklist">'+keys.map(key=>{
      const hits = state.events.filter(e=>e.step===key && (invoice ? e.invoice===invoice.ref : !e.invoice));
      if (key==='advance' && !hits.length) hits.push(...state.movements.filter(m=>m.advance>0));
      const ready = next.includes(key);
      const prior = !invoice && !ready && !hits.length && initial.includes(key) && initial.indexOf(key)<6 && state.advance>0;
      const proof = hits.map(e=>`<small>${evidenceDate(e)} · ${bdi(e.ref)} ${e.amount>0?amount(e.amount):''}</small>`).join('');
      const quiet = prior ? t('قبل العهدة المسجّلة','Prior to recorded advance')
        : key==='refund' && state.advance>0 && cashLeft()===0 ? t('لا مبلغ متبقٍ','No cash outstanding') : '—';
      return `<li class="${ready?'pc-next':hits.length?'pc-done':''}">
        <div><strong>${stepName(key)}</strong>${proof}</div>
        ${ready ? button('step',t('تسجيل','Record'),`data-step="${key}" data-index="${index}"`,'pc-main')
          : hits.length ? '<span>✓ '+t('موثّق','Recorded')+'</span>' : '<small>'+quiet+'</small>'}
      </li>`;
    }).join('')+'</ol>';
  }
  function workflow() {
    return `<p class="pc-intro">${t('وثّق الموافقات والإجراءات التي تمت فعلاً بمراجعها. تبقى التواقيع والفواتير في البريد الرسمي.','Record completed actions with their references. Keep signatures and invoices in official email.')}</p>
      <h3>${t('الطلب والعهدة','Request & advance')}</h3>${checklist(initial,null,-1)}
      <h3>${t('توقيعات الفواتير وختم الصرف','Invoice signatures & stamp')}</h3>
      ${state.invoices.map((inv,i)=>`<h4>${bdi(inv.ref)} · ${bdi(inv.supplier)}</h4>${checklist(signing,inv,i)}`).join('') ||
        '<p>'+t('تظهر الفواتير بعد تسجيل الشراء.','Invoices appear once a purchase is recorded.')+'</p>'}
      <h3>${t('التسوية المالية','Financial settlement')}</h3>
      <p class="pc-intro">${t('استكمل توقيعات كل فاتورة وختمها، ثم وثّق رد أي رصيد. يظل استخدام المواد مستقلاً عن التسوية.','Complete signatures and stamping for every invoice, then record any cash returned. Material use is tracked independently.')}</p>
      ${checklist(settlement,null,-1)}`;
  }
  function ledgerRows(asset = '') {
    const items = [...state.movements,...state.events].filter(r=>!asset || r.equipment===asset)
      .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    return items.map(row=>{
      const line = state.lines.find(l=>String(l.id)===String(row.line));
      const heading = stepName(row.step || (row.advance>0 ? 'advance' : row.used>0 ? 'use' : 'buy'));
      const details = [
        row.equipment && label(row.equipment),row.supplier && bdi(row.supplier),row.invoice && bdi(row.invoice),
        row.advance>0 && amount(row.advance), row.amount>0 && amount(row.amount),
        row.paid>0 && t('مدفوع ','Paid ')+amount(row.paid),
        row.received>0 && t('استلام أو تنفيذ ','Received / completed ')+bdi(row.received),
        row.used>0 && t('استخدام ','Used ')+bdi(row.used)
      ].filter(Boolean).join(' · ');
      return `<article><div>${evidenceDate(row)}<small>${bdi(row.ref)}</small></div>
        <div><strong>${heading}${line ? ' · '+label(line.description):''}</strong>
        <div>${details}</div>${row.note?'<small>'+label(row.note)+'</small>':''}</div></article>`;
    }).join('') || '<p>'+t('لا توجد حركات.','No entries.')+'</p>';
  }
  function history() {
    const assets = [...new Set(state.movements.map(m=>m.equipment).filter(Boolean))];
    return `<label class="pc-filter">${t('حسب المعدّة أو الجهة','Filter by asset or unit')}
      <select><option value="">${t('كل الحركات','All entries')}</option>
      ${assets.map(a=>`<option value="${esc(a)}">${esc(I?.t(a) || a)}</option>`).join('')}</select></label>
      <div class="pc-history">${ledgerRows()}</div>`;
  }

  function editor(key,index) {
    const line = ['buy','use'].includes(key) ? state.lines[index] : null;
    const invoice = signing.includes(key) ? state.invoices[index] : null;
    const kind = ['buy','use','advance'].includes(key) ? key : 'step';
    edit = {kind,version:state.version};
    if (line || kind==='buy') edit.line = line ? String(line.id) : '';
    if (kind==='step') edit.step = key;
    if (invoice) edit.invoice = invoice.ref;
    const labels = {};
    function field(name,title,attrs='',required=true) {
      labels[name]=title;
      return `<label>${title}${required?'':' '+t('(اختياري)','(optional)')}
        <input name="${name}" dir="auto" autocomplete="off" ${required?'required':''} ${attrs}></label>`;
    }
    const currency = 'type="number" step="0.01" min="0.01" inputmode="decimal"';
    const qty = /^(عدد|خدمة|مفتاح|قطعة|EA|PCS?|NOS?)$/i.test(line?.unit) ?
      'type="number" min="1" step="1" inputmode="numeric"' : 'type="number" min="0.001" step="0.001" inputmode="decimal"';
    const doc = key==='buy' ? t('رقم الفاتورة أو مرجع الحركة','Invoice or movement reference')
      : key==='use' ? t('مرجع استخدام فريد','Unique use reference')
      : ['store','receiptEmail','finalEmail'].includes(key) ? t('عنوان سلسلة البريد','Email thread subject')
      : t('مرجع الإثبات','Evidence reference');
    const heading = line ? bdi(line.id)+' · '+label(line.description) : invoice ? bdi(invoice.ref)+' · '+bdi(invoice.supplier) : '';
    let hint, fields = '';
    if (kind==='buy') {
      hint = state.closed
        ? t('سجّل الكمية المتأخرة التي استلمتها دون تكرار المدفوع.','Record the outstanding receipt without repeating payment.')
        : line
        ? t('أدخل المدفوع أو المستلم أو كليهما إذا تزامنا. استخدم نفس رقم الفاتورة والمورد لبنودها المختلفة، ولا تكرر دفعة إجمالية.','Enter the payment or the receipt, or both on the same date. Reuse the invoice number and supplier across its lines. Do not repeat a total payment.')
        : t('سجّل الإجمالي مرة واحدة فقط عند غياب التفصيل. سجّل كميات كل بند منفصلة دون إعادة المبلغ.','Only use the invoice total when no breakdown exists. Record each quantity separately without repeating payment.');
      fields += field('supplier',t('المورد','Supplier'),'maxlength="120" list="pc-suppliers"');
      fields += '<datalist id="pc-suppliers">'+[...new Set(state.invoices.map(i=>i.supplier).filter(Boolean))].map(s=>'<option value="'+esc(s)+'"></option>').join('')+'</datalist>';
      if (!state.closed && cashLeft()>0) fields += field('paid', t('المدفوع فعلياً للمورد (د.إ)','Actually paid to supplier (AED)'), currency+' max="'+cashLeft()+'"',!line);
      if (line && line.required>line.received) {
        fields += field('received',t('الكمية المستلمة أو المنفّذة','Received or completed quantity'),
          qty+' max="'+Number((line.required-line.received).toFixed(6))+'"',state.closed || cashLeft()<=0);
        fields += field('equipment',line.unit==='خدمة'?t('رقم المعدّة عند تنفيذ الخدمة','Asset ID for service performed'):t('المعدّة أو الجهة المستلمة','Receiving asset or unit'),'maxlength="120"',false);
      }
    } else if (kind==='use') {
      hint = t('سجّل الكمية المستخدمة على معدّة واحدة فقط. كرّر لكل معدّة بمرجع جديد دون تكرار الدفع أو الاستلام.','Record use on one asset. Repeat for each asset with a new reference and no further payment or receipt.');
      fields += field('equipment',t('رقم المعدّة الفعلي','Actual asset ID'),'maxlength="120"');
      fields += field('used',t('الكمية المستخدمة','Quantity used'),qty+' max="'+stock(line)+'"');
    } else if (kind==='advance') {
      hint = t('وثّق ما استلمته فعلاً من م. منير أو مسؤول المخزون. يبقى المبلغ منفصلاً عن دفع المورد.','Record cash actually received from Eng. Muneer or the inventory officer. Supplier payments are separate.');
      fields += field('amount',t('العهدة المستلمة (د.إ)','Cash received (AED)'),currency);
      fields += field('recipient',t('اسم مستلم العهدة','Cash recipient'),'maxlength="120"');
    } else if (key==='refund') {
      hint = t('سجّل فقط ما أُعيد فعلاً لمسؤول الصرف بالمرجع والتاريخ.','Record only the cash actually returned to the disbursement officer, with its reference and date.');
      fields += field('amount',t('المُرجع فعلياً (د.إ)','Cash returned (AED)'),currency+' max="'+cashLeft()+'"');
    } else if (key==='finalEmail') {
      hint = t('تحقّق من المبالغ أعلاه وسجّل مرجع البريد بعد إرساله من البريد الرسمي. لا يرسل الموقع رسائل.','Check the totals above and record the reference after sending the official email. This site does not send messages.');
      fields += `<label class="pc-verify"><input type="checkbox" required>${t('أرسلت المستلم والمصروف والمُرجع وأرفقت الفواتير المعتمدة إن وجدت.','I sent the received, spent and returned totals with all applicable approved invoices attached.')}</label>`;
    } else {
      hint = t('سجّل تاريخ الإجراء ومرجعه بعد اكتماله فعلاً.','Record the date and reference only after this step has been completed.');
    }
    const movement = kind!=='step';
    const context = line ? `<p class="pc-intro">${t('المطلوب','Required')} ${bdi(line.required)} · ${t('المستلم','Received')} ${bdi(line.received??0)} · ${t('رصيد الورشة','In stock')} ${bdi(stock(line))} ${label(line.unit)} · ${t('المدفوع للبند','Line payments')} ${money(line.paid||null)}</p>` : '';
    screen(`<h3>${kind==='buy' && state.closed ? t('تسجيل استلام','Record receipt') :
      kind==='buy' && !line ? t('دفعة إجمالية بلا تفصيل','Unallocated payment') : stepName(key)}</h3>
      ${heading?'<h4>'+heading+'</h4>':''}${context}
      ${key==='finalEmail' || key==='settled'?totals():kind==='buy'||key==='refund'?'<p class="pc-intro">'+t('رصيد العهدة','Cash on hand')+' · '+amount(cashLeft())+'</p>':''}
      <p class="pc-caution">${hint}</p>
      <form autocomplete="off">
        <div class="pc-fields">
          ${field('date',t('التاريخ الفعلي','Actual date'),`type="date" max="${esc(state.today)}" ${movement?'min="2026-12-21"':''}`)}
          ${field('ref',doc,'maxlength="120"')}${fields}
          ${field('note',t('ملاحظة','Note'),'maxlength="240"',false)}
        </div>
        <small>${t('السجل مشترك. لا تُدخل بيانات اتصال أو دفع شخصية أو تواقيع.','Shared register. Omit contact details, personal payment data and signatures.')}</small>
        <div class="pc-actions"><button class="pc-main" type="submit">${t('مراجعة قبل الحفظ','Review entry')}</button>
        ${button('cancel',t('رجوع','Back'))}</div>
      </form>
      <div class="pc-review" hidden></div>
      <div role="alert" class="pc-error" hidden></div>`);
    const form = modal.querySelector('form');
    form.addEventListener('submit',event=>{
      event.preventDefault();
      if (saving || !edit || form.hidden) return;
      const entry = {...edit};
      const summary = [];
      for (const [name,raw] of new FormData(form)) {
        const input = form.elements.namedItem(name);
        const value = raw.trim();
        if (!value) {
          if (input.required) return error(t('أكمل الحقول المطلوبة.','Complete all required fields.'));
          continue;
        }
        entry[name] = input.type==='number' ? Number(value) : value;
        summary.push(`<dt>${labels[name]}</dt><dd>${name==='date'?date(value):bdi(value)}</dd>`);
      }
      if (kind==='buy' && entry.received && line?.unit==='خدمة' && !entry.equipment)
        return error(t('أدخل رقم المعدّة التي نُفّذت عليها الخدمة.','Enter the actual asset ID for the service.'));
      if (kind==='buy' && !entry.paid && !entry.received)
        return error(t('أدخل مبلغاً مدفوعاً أو كمية مستلمة.','Enter a payment or a received quantity.'));
      form.hidden=true;
      modal.querySelector('.pc-error').hidden=true;
      const review = modal.querySelector('.pc-review');
      review.innerHTML = `<dl>${summary.join('')}</dl><div class="pc-actions">
        ${button('save',t('تأكيد الحفظ في السجل','Confirm and save'),'','pc-main')}${button('amend',t('تعديل','Edit'))}</div>`;
      review.hidden=false;
      review.querySelector('button').focus();
      review.querySelector('[data-cash=save]').onclick = ()=>save(entry);
    });
  }
  function error(message) {
    const node=modal.querySelector('.pc-error');
    node.hidden=false;
    node.textContent=message;
    node.scrollIntoView({block:'nearest'});
  }
  function valid(result) {
    if (!result || result.id!==id || result.version==null || !result.today ||
        !['lines','events','movements','next','invoices'].every(key=>Array.isArray(result[key])))
      throw new Error(t('تعذر التحقق من سجل الطلب.','Could not verify request data.'));
    return result;
  }
  async function save(entry) {
    if (saving || !edit || modal.querySelector('.pc-review').hidden) return;
    const token=revision;
    saving=true;
    modal.querySelectorAll('button').forEach(b=>b.disabled=true);
    const confirm=modal.querySelector('[data-cash=save]');
    confirm.textContent=t('جارٍ الحفظ…','Saving…');
    try {
      const result = await window.WorkshopAdmin.cash(id,entry);
      if (revision!==token) return;
      state=valid(result);
      overview(t('تم الحفظ وتحديث سجل الطلب.','Saved. Request data updated.'));
      window.dispatchEvent(new CustomEvent('workshop-saved'));
    } catch (err) {
      if (revision!==token) return;
      // A dropped response may mean the write succeeded. Force a reread before retrying.
      state=null;
      edit=null;
      screen(`<p role="alert" class="pc-error">${label(err.message)}</p>
        <p>${t('تعذّر تأكيد الحفظ. حدّث السجل وراجع الحركات قبل تكرار الإدخال.','Save not confirmed. Refresh and check the ledger before entering this again.')}</p>`);
    } finally {
      if (revision===token) saving=false;
    }
  }
  async function read() {
    const token=++revision;
    state=null;
    edit=null;
    screen('',t('جارٍ قراءة السجل…','Reading the register…'));
    modal.querySelector('[data-cash=refresh]').disabled=true;
    try {
      const result=await window.WorkshopAdmin.cash(id);
      if (revision!==token) return;
      state=valid(result);
      if (!active) active = state.canTrade||state.canUse ? 'lines':'steps';
      overview();
    } catch(err) {
      if (revision!==token) return;
      state=null;
      screen(`<p role="alert" class="pc-error">${label(err.message || t('تعذّر فتح الطلب.','Could not open this request.'))}</p>`);
    }
  }
  function close() {
    revision++;
    saving=false;
    state=edit=active=id=null;
    modal.close();
    modal.replaceChildren();
  }
  modal.addEventListener('cancel',event=>{event.preventDefault();if(!saving) close();});
  modal.addEventListener('change',event=>{
    if (event.target.matches('.pc-filter select'))
      modal.querySelector('.pc-history').innerHTML=ledgerRows(event.target.value);
  });
  modal.addEventListener('click',event=>{
    const b=event.target.closest('[data-cash]');
    if (!b || b.disabled || saving) return;
    const {cash,tab,index,step}=b.dataset;
    if (cash==='close') close();
    else if (cash==='refresh') read();
    else if (cash==='tab') {active=tab;overview();}
    else if (cash==='cancel') overview();
    else if (cash==='amend') {
      modal.querySelector('form').hidden=false;
      modal.querySelector('.pc-review').hidden=true;
      modal.querySelector('input').focus();
    }
    else if (cash==='buy'||cash==='use'||cash==='step') editor(step||cash,Number(index));
  });
  window.addEventListener('workshop-session',event=>{ if (!event.detail && modal.open) close(); });
  document.addEventListener('click',event=>{
    const target=event.target.closest('button[data-petty-open]');
    if(target) window.WorkshopCash.open(target.dataset.pettyOpen);
  });
  window.addEventListener('workshop-saved',()=>window.WorkshopApp?.refresh());
  window.WorkshopCash = {
    open(itemId) {
      if (!itemId || modal.open || !(window.WorkshopAdmin?.canCash?.() ?? window.WorkshopAdmin?.canEdit?.())) return;
      id=itemId;
      active=null;
      const request=read();
      modal.showModal();
      return request;
    }
  };
})();
