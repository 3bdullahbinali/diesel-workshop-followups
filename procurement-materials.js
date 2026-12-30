'use strict';
(function (root) {
  const inputHeaders = ['عدد البنود الموثّق','قيمة المستلم بالدرهم','المصروف بالدرهم','تسوية النثريات'];
  const cashHeaders = ['رقم الطلب والسنة','البند','المادة والمواصفة','المعدّة','المطلوب','المستلم أو المنفّذ','المستخدم','رصيد الورشة','المتبقي للطلب','الوحدة','رقم المخزن','المدفوع للبند (د.إ)','مرحلة الطلب','التوفر عند الطلب','سبب الطلب','تاريخ الطلب','معرّف المتابعة','تدقيق البند'];
  const movementHeaders = ['رقم الطلب والسنة','البند','تاريخ الحركة','المدفوع (د.إ)','استلام مواد','استخدام مواد','مرجع الحركة','المورد','المعدّة أو الجهة','المادة','ملاحظات','تدقيق الحركة','العهدة المستلمة (د.إ)'];
  const text = v => String(v ?? '').trim();
  const number = value => {
    const raw = text(value).replace(/[,٬]/g,'').replace('٫','.');
    return raw && Number.isFinite(+raw) && +raw >= 0 ? +raw : null;
  };
  const count = v => Number.isSafeInteger(number(v)) && number(v)>0 ? number(v) : null;
  const sum = values => values.reduce((n,v) => n + Math.round(v*100),0) / 100;
  const group = (rows,key) => {
    const m = new Map();
    for (const row of rows || []) {
      const id = key(row);
      if (!id) continue;
      if (!m.has(id)) m.set(id,[]);
      m.get(id).push(row);
    }
    return m;
  };
  // Keep the year in the join key. An old SMRF with the same serial is a different request.
  const smrf = value => {
    const parts = text(value).match(/\bSMRF[\s–—-]*(\d+)(?:[\s(\/-]+(20\d{2})\)?)?/i);
    return parts ? 'SMRF-' + parts[1] + (parts[2] ? ' (' + parts[2] + ')' : '') : '';
  };
  const keyOf = value => (smrf(value) || text(value)).toUpperCase().replace(/^SMRF-0+(?=\d)/,'SMRF-');
  const distinct = values => [...new Set(values.filter(Boolean))];
  const cash = meta => root.WorkshopProcurement.transactionType(meta) === 'petty_cash';
  function settlement(meta, explicit, advance) {
    if (meta.stage === 'cancelled') return 'ملغى';
    if (text(explicit)) return text(explicit);
    const stage = root.WorkshopProcurement.cashStage(meta);
    if (stage === 'settlement') return 'قيد التسوية';
    if (stage === 'closure') return 'التسوية غير مؤكدة';
    if (advance > 0) return 'بانتظار التسوية';
    if (stage === 'preparation' || stage === 'approvals') return 'لم تبدأ';
    return 'غير مسجل';
  }
  function cashSummary(item, input, index) {
    const meta = item.procurement;
    const source = index.byItem.get(item.id) || [];
    const refs = distinct(source.map(r=>text(r[0])));
    const ref = refs.length === 1 ? refs[0] : smrf(item.title);
    const lines = [];
    const ids = new Set();
    let review = refs.length > 1;
    for (const r of source) {
      const id = text(r[1]);
      if (!id || ids.has(id) || !text(r[2])) { review = true; continue; }
      if (text(r[17])) review = true;
      ids.add(id);
      lines.push({id, description:text(r[2]), equipment:text(r[3]), required:number(r[4]),
        received:number(r[5]), used:number(r[6]), paid:number(r[11]), unit:text(r[9]), code:text(r[10])});
    }
    const key = keyOf(ref);
    const ambiguous = (index.owners.get(key)?.size || 0) > 1;
    const movements = index.byRef.get(key) || [];
    const advances = [], expenses = [], suppliers = [], seen = new Set();
    for (const r of movements) {
      // Sheet column L checks the reference, date, duplicates and mixed total/line entries.
      if (text(r[11]).normalize('NFD').replace(/[\u064b-\u065f]/g,'') !== 'موثق') {
        review = true;
        continue;
      }
      const paid = number(r[3]), advance = number(r[12]);
      if (paid == null && advance == null) continue;
      const id = JSON.stringify([text(r[6]), text(r[1]), advance != null ? 'advance' : 'payment']);
      if (!text(r[6]) || seen.has(id) || (advance != null && paid != null)) { review = true; continue; }
      seen.add(id);
      if (advance != null) advances.push(advance);
      if (paid != null) expenses.push(paid);
      if (text(r[7])) suppliers.push(text(r[7]));
    }
    const linked = index.hasCash && index.hasMovements && !ambiguous && refs.length === 1 && !!key;
    const received = linked ? sum(advances) : null;
    const spent = linked ? sum(expenses) : null;
    return {ref, lines, count:lines.length || count(input[28]), value:number(meta.amountAed),
      basis:meta.amountBasis, received, spent, suppliers:distinct(suppliers),
      settlement:settlement(meta,input[31],received), review:review || ambiguous,
      unavailable:!index.hasCash || !index.hasMovements};
  }
  function purchaseSummary(meta, input, requestRows) {
    const orders = (meta.orders || []).filter(order=>order.state !== 'cancelled');
    const delivery = orders.flatMap(order=>(order.lines || []).map(line=>({
      id:line.lineNumber, code:line.itemCode, description:line.description, unit:line.unit,
      required:line.ordered, received:root.WorkshopOrders.receivedQuantity(order,line)
    })));
    // One SAP line may be split across several orders. Order quantities are not line counts.
    // Some source documents identify a material but give no SAP line number.
    // Group it by material for display only. Coverage still requires real SAP lines.
    const catalogue = group(requestRows, r=>text(r[1]) || (text(r[2]) ? 'material:'+text(r[2]) : ''));
    const totals = distinct(requestRows.map(r=>count(r[5])));
    const lines = [];
    const requestCodes = group([...catalogue.values()],rows=>text(rows[0][2]));
    let duplicate = false;
    for (const rows of catalogue.values()) {
      const r=rows[0], code=text(r[2]), unit=text(r[3]);
      const matches = delivery.filter(l=>code && l.code===code && text(l.unit).toUpperCase()===unit.toUpperCase());
      const repeated=(requestCodes.get(code)?.length||0)>1;
      if(rows.length>1 || (repeated && matches.length)) duplicate=true;
      const known = repeated ? [] : matches.filter(l=>l.received!=null);
      lines.push({id:text(r[1]),code,unit,description:text(r[6]) || matches.find(l=>l.description)?.description || '',
        required:number(r[4]),received:known.length ? known.reduce((a,l)=>a+l.received,0) : null});
    }
    const groups = group(delivery, l=>l.code ? JSON.stringify([l.code,text(l.unit).toUpperCase()]) : l);
    const declared = totals.length === 1 && totals[0] >= catalogue.size ? totals[0] : null;
    const manual=count(input[28]);
    const lineCount = declared || (manual>=catalogue.size && manual) || catalogue.size || groups.size || null;
    const partial = !declared && !manual && !catalogue.size && !!groups.size &&
      (orders.some(order=>!order.linesComplete) || meta.stage==='lpo_pending');
    const orderValue = orders.length && orders.every(o=>number(o.amountAed)!=null)
      ? sum(orders.map(o=>number(o.amountAed))) : null;
    const recorded = number(meta.amountAed);
    const confirmed = number(input[29]);
    // Only complete, priced receipts support the order-value fallback. Never prorate a mixed shipment.
    const complete = orders.length>0 && orders.every(o=>o.receiptState==='received');
    return {lines:lines.length ? lines : delivery, count:lineCount, partial, value:recorded ?? orderValue,
      basis:recorded!=null ? meta.amountBasis : 'orders', received:confirmed ?? (complete ? orderValue : null),
      receiptFromOrders:confirmed==null && complete && orderValue!=null,
      spent:number(input[30]), review:duplicate || totals.length>1 || (totals.length===1 && !declared) ||
        (!!manual && (manual<catalogue.size || (!!declared && manual!==declared)))};
  }
  function attach(data, main, requests, cashLines, movements) {
    const inputs = new Map(main.map(r=>[text(r[0]),r]));
    const catalogues = group(requests,r=>text(r[0]));
    const index = {byItem:group(cashLines,r=>text(r[16])),byRef:group(movements,r=>keyOf(r[0])),
      owners:new Map(),hasCash:Array.isArray(cashLines),hasMovements:Array.isArray(movements)};
    for(const r of cashLines || []) {
      const key = keyOf(r[0]);
      if(!index.owners.has(key)) index.owners.set(key,new Set());
      index.owners.get(key).add(text(r[16]));
    }
    for(const item of data.items) {
      const meta=item.procurement;
      if(!meta || meta.kind==='linked') continue;
      const input=inputs.get(item.id) || [];
      meta.materials = cash(meta) ? cashSummary(item,input,index) :
        purchaseSummary(meta,input,catalogues.get(text(meta.prNumber)) || []);
    }
    return data;
  }
  function summary(item) {
    const meta=item.procurement;
    return meta.materials || (cash(meta)
      ? {ref:smrf(item.title),lines:[],value:number(meta.amountAed),basis:meta.amountBasis,
          settlement:settlement(meta,'',null),unavailable:true}
      : purchaseSummary(meta,[],[]));
  }
  function search(item) {
    const m=summary(item);
    return [m.ref,m.settlement,...(m.suppliers||[]),...m.lines.flatMap(l=>[l.code,l.description,l.equipment])].filter(Boolean);
  }
  root.WorkshopMaterials = {inputHeaders,cashHeaders,movementHeaders,attach,summary,search,cash,sum};
})(globalThis);
