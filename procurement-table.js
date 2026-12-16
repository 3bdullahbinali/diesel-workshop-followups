'use strict';
(() => {
  const model = window.WorkshopProcurement;
  const i18n = window.WorkshopI18n;
  const columns = [
    ['number', 'المرجع'], ['subject', 'الموضوع'], ['stage', 'مرحلة المعاملة'],
    ['lpo', 'رقم LPO'], ['supplier', 'المورد'], ['due', 'موعد التوريد'],
    ['owner', 'المسؤول'], ['contact', 'جهة المتابعة'], ['action', 'الإجراء المطلوب'], ['date', 'تاريخ المعلومة']
  ];
  const missing = '—';
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const dateCell = value => value
    ? `<time datetime="${escape(value)}" dir="ltr">${escape(value.split('-').reverse().join('/'))}</time>`
    : missing;

  function orderList(meta) {
    const orders = meta.orders || [];
    // Older cached records can hold only the LPO number on the request.
    if (meta.lpoNumber && !orders.some(order => order.lpoNumber === meta.lpoNumber)) {
      return [...orders, {lpoNumber:meta.lpoNumber}];
    }
    return orders;
  }

  function reference(meta) {
    const type = model.transactionType(meta);
    if (meta.prNumber) {
      return `<bdi>${escape(meta.numberType || (type === 'direct' ? 'DPR' : 'PR'))} ${escape(meta.prNumber)}</bdi>`;
    }
    if (type !== 'pr') return escape(model.transactionLabels[type]);
    if (meta.kind === 'planning') return 'احتياج مستقبلي';
    return meta.lpoNumber || meta.orders?.length ? missing : 'رقم PR لم يصدر';
  }

  function sortValue({item, meta}, key) {
    switch (key) {
      case 'number': return meta.prNumber;
      case 'subject': return item.title;
      case 'stage': return model.stageLabel(meta);
      case 'lpo': return orderList(meta).map(order => order.lpoNumber).filter(Boolean).join(' · ');
      case 'supplier': return orderList(meta).map(order => order.supplier).filter(Boolean).join(' · ');
      case 'due': return orderList(meta).map(order => order.dueDate).filter(Boolean).sort()[0];
      case 'owner': return item.owner;
      case 'contact': return item.followUpWith;
      case 'action': return item.action;
      case 'date': return item.informationDate;
    }
  }

  function sorted(rows, key, descending) {
    if (!columns.some(([column]) => column === key)) return rows;
    const collator = new Intl.Collator(i18n.locale, {numeric:true, sensitivity:'base'});
    // A single PR with several LPOs sorts by its earliest recorded delivery date.
    const entries = rows.map(row => ({row, value:i18n.t(sortValue(row, key) ?? '').trim()}));
    entries.sort((a, b) => {
      if (!a.value || !b.value) return Number(!a.value) - Number(!b.value);
      return collator.compare(a.value, b.value) * (descending ? -1 : 1);
    });
    return entries.map(entry => entry.row);
  }

  function header([key, label], sortKey, descending) {
    const active = key === sortKey;
    const ariaSort = active ? ` aria-sort="${descending ? 'descending' : 'ascending'}"` : '';
    const direction = active ? (descending ? '▾' : '▴') : '↕';
    return `<th scope="col" class="pr-grid-${key}"${ariaSort}><button type="button" data-pr-sort="${key}"><span>${label}</span><span class="pr-grid-indicator" aria-hidden="true">${direction}</span></button></th>`;
  }

  function orderCell(orders, content) {
    return orders.length
      ? orders.map(order => `<span class="pr-grid-order">${content(order)}</span>`).join('')
      : missing;
  }

  function rowHtml({item, meta}, activeOrderStages) {
    const orders = orderList(meta);
    const badge = (id, label) => `<span class="stage stage-${escape(id)}">${escape(label)}</span>`;
    const stages = [badge(meta.stage, model.stageLabel(meta))];
    for (const id of activeOrderStages(meta)) {
      if (id !== meta.stage) stages.push(badge(id, model.stageLabels[id]));
    }
    return `<tr>
      <td class="pr-grid-number">${reference(meta)}</td>
      <th scope="row" class="pr-grid-subject"><button type="button" class="pr-grid-open" data-pr-open="${escape(item.id)}"><span class="sr-only">تفاصيل</span> <span class="pr-grid-text" dir="auto" title="${escape(item.title)}">${escape(item.title) || missing}</span></button></th>
      <td class="pr-grid-stage">${stages.join(' ')}</td>
      <td class="pr-grid-lpo">${orderCell(orders, order => `<bdi>${escape(order.lpoNumber) || missing}</bdi>`)}</td>
      <td class="pr-grid-supplier">${orderCell(orders, order => `<bdi title="${escape(order.supplier)}">${escape(order.supplier) || missing}</bdi>`)}</td>
      <td class="pr-grid-due">${orderCell(orders, order => dateCell(order.dueDate))}</td>
      <td class="pr-grid-owner"><span class="pr-grid-text" dir="auto" title="${escape(item.owner)}">${escape(item.owner) || missing}</span></td>
      <td class="pr-grid-contact"><span class="pr-grid-text" dir="auto" title="${escape(item.followUpWith)}">${escape(item.followUpWith) || missing}</span></td>
      <td class="pr-grid-action"><span class="pr-grid-text" dir="auto" title="${escape(item.action)}">${escape(item.action) || missing}</span></td>
      <td class="pr-grid-date">${dateCell(item.informationDate)}</td>
    </tr>`;
  }

  function render(rows, sortKey, descending, activeOrderStages = () => []) {
    const head = columns.map(column => header(column, sortKey, descending)).join('');
    const body = sorted(rows, sortKey, descending).map(row => rowHtml(row, activeOrderStages)).join('');
    return `<div class="pr-grid-scroll" tabindex="0" role="region" aria-label="معاملات الشراء"><table class="pr-grid"><caption class="sr-only">معاملات الشراء</caption><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  window.WorkshopPurchaseTable = {render};
})();
