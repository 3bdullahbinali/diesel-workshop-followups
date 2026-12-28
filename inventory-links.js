'use strict';
// The same route opens an item, a purchase request or all lines in an LPO.
(() => {
  Object.assign(window.WorkshopEnglish, {
    'المخزون والصرف': 'Inventory & issues',
    'رصيد الصنف وحركاته': 'Item balance and movements',
    'طلبات وصرف المعدة': 'Requests and issues for this asset',
    'حركة أصناف الطلب': 'PR item movements',
    'حركة أصناف الأمر': 'LPO item movements'
  });
  const labels = {item:'رصيد الصنف وحركاته', pr:'حركة أصناف الطلب', lpo:'حركة أصناف الأمر', asset:'طلبات وصرف المعدة'};
  window.WorkshopInventoryLink = (key, value) => {
    const code=String(value??'').trim();
    if (!code || !Object.hasOwn(labels,key)) return '';
    const params=new URLSearchParams({[key]:code});
    return '<a class="stock-trace" href="./inventory.html?'+params+'">'+labels[key]+'</a>';
  };
})();
