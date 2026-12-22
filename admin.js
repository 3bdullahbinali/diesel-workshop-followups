'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const I = window.WorkshopI18n;
  const priorities = {high:'عالية', medium:'متوسطة', low:'منخفضة'};
  const kinds = {pr:'طلب شراء', unnumbered:'طلب غير مرقم', planning:'خطة مستقبلية', linked:'بند مرتبط', lpo:'أمر توريد'};
  const bases = {estimated:'تقديرية', quoted:'عرض سعر', recorded:'مسجلة'};
  const store = 'workshop-session';
  let endpoint = '', session = null, data = null, editing = null, busy = false, confirmTimer = 0, features = {};
  let authRevision = 0;

  const read = () => { try { return JSON.parse(localStorage.getItem(store) || 'null'); } catch { return null; } };
  const write = value => { try { value ? localStorage.setItem(store, JSON.stringify(value)) : localStorage.removeItem(store); } catch {} };

  // نص عربي واحد لكل رسالة؛ الترجمة تتكفل بالإنجليزية.
  function say(id, message) {
    const node = $(id);
    node.textContent = I.t(message || '');
    node.hidden = !message;
  }
  async function api(action, payload = {}) {
    const response = await fetch(endpoint, {
      method: 'POST',
      // نص عادي حتى لا يطلب المتصفح تصريحاً مسبقاً من Google.
      headers: {'Content-Type': 'text/plain;charset=utf-8'},
      body: JSON.stringify({action, ...payload}),
      redirect: 'follow'
    });
    if (!response.ok) throw new Error('تعذر الاتصال بخدمة التعديل.');
    let result;
    try { result = await response.json(); } catch { throw new Error('رد غير مفهوم من خدمة التعديل.'); }
    if (!result.ok) throw new Error(result.error || 'تعذر تنفيذ الطلب.');
    return result;
  }
  function signedOut(message) {
    authRevision++;
    session = null;
    write(null);
    sync();
    if (message) window.WorkshopApp?.notice(message, true);
  }
  async function call(action, payload) {
    try {
      return await api(action, {token: session?.token, ...payload});
    } catch (error) {
      if (/الجلسة|تسجيل الدخول|موقوف|الحساب/.test(error.message)) signedOut(error.message);
      throw error;
    }
  }
  const canEdit = () => Boolean(session);
  const canCash = () => Boolean(session && features.cashVersion===1 && features.cashEditor===true);
  const linkedCash = item => item?.procurement?.transactionType==='petty_cash' && window.WorkshopMaterials.summary(item).lines.length>0;
  const canDelete = () => session?.user?.role === 'admin';

  function sync() {
    $('sheet-access-panel').hidden = !session;
    $('admin-open').hidden = Boolean(session);
    $('admin-session').hidden = !session;
    $('admin-add').hidden = !session;
    if (session) $('admin-name').textContent = session.user.name || session.user.username;
    $('admin-role').textContent = session ? (canDelete() ? 'مدير' : 'محرر') : '';
    window.dispatchEvent(new CustomEvent('workshop-session', {detail: session}));
  }
  function options(select, map, selected) {
    select.innerHTML = '';
    for (const [value, label] of Object.entries(map)) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      if (value === selected) option.selected = true;
      select.append(option);
    }
  }
  function groups() {
    return Object.fromEntries((data?.groups || []).filter(group => group.id !== 'all').map(group => [group.id, group.label]));
  }
  function fill(item) {
    const meta = item?.procurement || null;
    options($('admin-priority'), priorities, item?.priority || 'medium');
    const isCash = meta?.transactionType === 'petty_cash';
    const purchaseStages = {...window.WorkshopSheets.stages};
    const allowedKinds = {...kinds};
    if (isCash) {
      delete purchaseStages.lpo_pending;
      delete allowedKinds.lpo;
    }
    for (const field of ['admin-pr-lpo','admin-pr-number','admin-pr-numbertype','admin-pr-kind']) {
      $(field).closest('label').hidden = isCash;
    }
    options($('admin-stage'), purchaseStages, item?.stage || 'coordination');
    options($('admin-group'), groups(), item?.group || Object.keys(groups())[0]);
    options($('admin-area'), window.WorkshopSheets.areas, item?.area || 'procurement');
    options($('admin-action-at'), window.WorkshopSheets.actions, item?.actionAt || 'unassigned');
    $('admin-blocker').value = item?.blocker || '';
    // تُخفى الحقول التشغيلية حتى تُضاف أعمدتها إلى الشيت.
    for (const field of dialogFields()) field.hidden = !features.operational;
    // Reader aliases use the same labels as the write API. Preserve their meaning.
    const purchaseKind=({unregistered:'unnumbered',request:'unnumbered',lpo_only:'lpo'}[meta?.kind]||meta?.kind);
    options($('admin-pr-kind'), allowedKinds, allowedKinds[purchaseKind] ? purchaseKind : (isCash ? 'unnumbered' : 'pr'));
    const P = window.WorkshopProcurement;
    if (meta && P.transactionType(meta)==='pr' && meta.kind!=='linked' &&
        (!meta.coverage || meta.coverage.every(line => line.received >= line.required))) {
      purchaseStages.paid_closed = P.paidClosureLabel;
    }
    options($('admin-pr-stage'), purchaseStages, P.isPaidClosed(item) ? 'paid_closed' : meta?.stage || item?.stage || 'preparation');
    options($('admin-pr-basis'), {'': 'غير مسجل', ...bases}, meta?.amountBasis || '');
    $('admin-title').value = item?.title || '';
    $('admin-action').value = item?.action || '';
    $('admin-owner').value = item?.owner || 'فريق شعبة ورشة الديزل';
    $('admin-information').value = item?.informationDate || new Date().toISOString().slice(0, 10);
    $('admin-status').value = item?.status || '';
    $('admin-follow').value = item?.followUpWith || '';
    $('admin-reference').value = item?.reference || '';
    $('admin-due').value = item?.dueDate || '';
    $('admin-notes').value = item?.notes || '';
    $('admin-pr-number').value = meta?.prNumber || '';
    $('admin-pr-numbertype').value = meta?.numberType || '';
    $('admin-pr-lpo').value = meta?.lpoNumber || '';
    $('admin-pr-amount').value = meta?.amountAed ?? '';
    $('admin-pr-budget').value = meta?.budgetCode || '';
    $('admin-pr-note').value = meta?.amountNote || '';
    const gear = item?.equipment || null;
    options($('admin-gear-phase'), window.WorkshopSheets.phases, gear?.phase || 'intake');
    options($('admin-gear-handover'), window.WorkshopSheets.handovers, gear?.handover || 'in_workshop');
    $('admin-gear-owner').value = gear?.owner || '';
    $('admin-gear-asset').value = gear?.asset || '';
    $('admin-gear-received').value = gear?.receivedDate || '';
    $('admin-gear-receiver').value = gear?.receiver || '';
    $('admin-gear-returned').value = gear?.returnedDate || '';
    $('admin-gear-returned-to').value = gear?.returnedTo || '';
    $('admin-gear-notes').value = gear?.notes || '';
    $('admin-gear-enabled').checked = Boolean(gear);
    // قسم المعدات لا يظهر قبل إنشاء ورقتها في الشيت.
    $('admin-gear-enabled').closest('.admin-gear-row').hidden = !features.equipment;
    equipment();
    const has = Boolean(meta);
    $('admin-pr-enabled').checked = has;
    // بيانات الشراء القائمة لا تُزال من الموقع حتى لا يختفي البند من تبويب الطلبات.
    $('admin-pr-enabled').disabled = has;
    purchase();
  }
  const dialogFields = () => [...$('admin-editor').querySelectorAll('.admin-operational')];
  function purchase() {
    $('admin-purchase').hidden = !$('admin-pr-enabled').checked;
  }
  function equipment() {
    $('admin-gear').hidden = !features.equipment || !$('admin-gear-enabled').checked;
  }
  function collect() {
    const item = {
      title: $('admin-title').value.trim(),
      priority: $('admin-priority').value,
      stage: $('admin-stage').value,
      group: $('admin-group').value,
      action: $('admin-action').value.trim(),
      owner: $('admin-owner').value.trim(),
      informationDate: $('admin-information').value,
      status: $('admin-status').value.trim(),
      followUpWith: $('admin-follow').value.trim(),
      reference: $('admin-reference').value.trim(),
      dueDate: $('admin-due').value,
      notes: $('admin-notes').value.trim()
    };
    if (features.equipment) {
      // الإرسال دائماً: enabled=false يزيل سجل المعدة من الشيت.
      item.equipment = $('admin-gear-enabled').checked ? {
        enabled: true,
        owner: $('admin-gear-owner').value.trim(),
        asset: $('admin-gear-asset').value.trim(),
        phase: $('admin-gear-phase').value,
        handover: $('admin-gear-handover').value,
        receivedDate: $('admin-gear-received').value,
        receiver: $('admin-gear-receiver').value.trim(),
        returnedDate: $('admin-gear-returned').value,
        returnedTo: $('admin-gear-returned-to').value.trim(),
        notes: $('admin-gear-notes').value.trim()
      } : {enabled: false};
    }
    if (features.operational) {
      item.area = $('admin-area').value;
      item.actionAt = $('admin-action-at').value;
      item.blocker = $('admin-blocker').value.trim();
    }
    if (!item.title) throw new Error('الموضوع مطلوب.');
    if (!item.action) throw new Error('الإجراء المطلوب مطلوب.');
    if (!item.owner) throw new Error('المسؤول مطلوب.');
    if (!item.informationDate) throw new Error('تاريخ المعلومة مطلوب.');
    if ($('admin-pr-enabled').checked) {
      item.procurement = {
        enabled: true,
        kind: $('admin-pr-kind').value,
        stage: $('admin-pr-stage').value,
        prNumber: $('admin-pr-number').value.trim(),
        numberType: $('admin-pr-numbertype').value.trim(),
        lpoNumber: editing?.procurement?.transactionType === 'petty_cash' ? '' : $('admin-pr-lpo').value.trim(),
        amountAed: $('admin-pr-amount').value.trim(),
        amountBasis: $('admin-pr-basis').value,
        budgetCode: $('admin-pr-budget').value.trim(),
        amountNote: $('admin-pr-note').value.trim()
      };
    }
    const P = window.WorkshopProcurement;
    if (item.procurement?.stage === 'paid_closed') {
      P.confirmPaidClosure(item);
    } else if (P.isPaidClosed(editing)) {
      item.notes = item.notes.split('\n').filter(line => line !== P.paidClosureLabel).join('\n');
      if (item.stage === 'received') item.stage = item.procurement.stage;
    }
    return item;
  }
  /* ————— المراسلات ————— */
  let editingLetter = null, letterConfirmTimer = 0;
  function letterTasks() {
    return Object.fromEntries([['', 'بدون ربط']].concat((data?.items || []).map(item => [item.id, item.title])));
  }
  function fillLetter(letter) {
    const S = window.WorkshopSheets;
    options($('letter-direction'), S.directions, letter?.direction || 'out');
    options($('letter-work'), S.workStates, letter?.work || 'not_started');
    options($('letter-reply'), S.replyStates, letter?.reply || 'none');
    options($('letter-closure'), S.closureStates, letter?.closure || 'open');
    options($('letter-task'), letterTasks(), letter?.taskId || '');
    $('letter-title').value = letter?.title || '';
    $('letter-reference').value = letter?.reference || '';
    $('letter-party').value = letter?.party || '';
    $('letter-location').value = letter?.location || '';
    $('letter-verified').value = letter?.verifiedDate || '';
    $('letter-due').value = letter?.dueDate || '';
    $('letter-reply-reference').value = letter?.replyReference || '';
    $('letter-action').value = letter?.action || '';
    $('letter-notes').value = letter?.notes || '';
  }
  function collectLetter() {
    const letter = {
      direction: $('letter-direction').value,
      title: $('letter-title').value.trim(),
      reference: $('letter-reference').value.trim(),
      party: $('letter-party').value.trim(),
      taskId: $('letter-task').value,
      location: $('letter-location').value.trim(),
      verifiedDate: $('letter-verified').value,
      work: $('letter-work').value,
      reply: $('letter-reply').value,
      closure: $('letter-closure').value,
      action: $('letter-action').value.trim(),
      dueDate: $('letter-due').value,
      replyReference: $('letter-reply-reference').value.trim(),
      notes: $('letter-notes').value.trim()
    };
    if (!letter.title) throw new Error('موضوع الكتاب مطلوب.');
    return letter;
  }
  function openLetterEditor(letter, taskId) {
    editingLetter = letter || null;
    say('letter-editor-error', '');
    $('letter-editor-title').textContent = I.t(letter ? 'تعديل كتاب' : 'إضافة كتاب');
    $('letter-delete').hidden = !(letter && canDelete());
    resetLetterConfirm();
    fillLetter(letter || (taskId ? {taskId} : null));
    $('letter-editor').showModal();
    $('letter-title').focus();
  }
  function resetLetterConfirm() {
    clearTimeout(letterConfirmTimer);
    letterConfirmTimer = 0;
    $('letter-delete').dataset.armed = 'false';
    $('letter-delete-label').textContent = I.t('حذف الكتاب');
  }
  function letterWorking(on, label) {
    busy = on;
    for (const button of $('letter-editor').querySelectorAll('button')) button.disabled = on;
    $('letter-save-label').textContent = I.t(on ? label : 'حفظ');
  }
  async function saveLetter(event) {
    event.preventDefault();
    if (busy) return;
    let letter;
    try { letter = collectLetter(); } catch (error) { say('letter-editor-error', error.message); return; }
    say('letter-editor-error', '');
    letterWorking(true, 'جارٍ الحفظ…');
    try {
      if (editingLetter) await call('letter-update', {id: editingLetter.id, letter, expectedUpdatedAt: editingLetter.updatedAt});
      else await call('letter-create', {letter});
      const message = editingLetter ? 'تم حفظ الكتاب.' : 'تمت إضافة الكتاب.';
      $('letter-editor').close();
      await window.WorkshopApp?.refresh();
      window.WorkshopApp?.notice(message);
    } catch (error) {
      say('letter-editor-error', error.message);
    } finally {
      letterWorking(false);
    }
  }
  async function removeLetter() {
    if (busy || !editingLetter) return;
    if ($('letter-delete').dataset.armed !== 'true') {
      $('letter-delete').dataset.armed = 'true';
      $('letter-delete-label').textContent = I.t('تأكيد الحذف نهائياً');
      letterConfirmTimer = setTimeout(resetLetterConfirm, 6000);
      return;
    }
    resetLetterConfirm();
    letterWorking(true, 'جارٍ الحذف…');
    try {
      await call('letter-delete', {id: editingLetter.id, expectedUpdatedAt: editingLetter.updatedAt});
      $('letter-editor').close();
      await window.WorkshopApp?.refresh();
      window.WorkshopApp?.notice('تم حذف الكتاب.');
    } catch (error) {
      say('letter-editor-error', error.message);
    } finally {
      letterWorking(false);
    }
  }
  /* ————— الأعمال ————— */
  let editingJob = null, jobConfirmTimer = 0;
  function jobTasks() {
    return Object.fromEntries([['', 'بدون ربط']].concat((data?.items || []).map(item => [item.id, item.title])));
  }
  function fillJob(job) {
    const S = window.WorkshopSheets;
    options($('job-party'), S.parties, job?.party || 'outbound');
    options($('job-kind'), S.jobKinds, job?.kind || 'pending');
    options($('job-state'), S.jobStates, job?.state || 'not_started');
    options($('job-task'), jobTasks(), job?.taskId || '');
    $('job-title').value = job?.title || '';
    $('job-counterpart').value = job?.counterpart || '';
    $('job-owner').value = job?.owner || 'فريق شعبة ورشة الديزل';
    $('job-start').value = job?.startDate || '';
    $('job-due').value = job?.dueDate || '';
    $('job-notes').value = job?.notes || '';
  }
  function collectJob() {
    const job = {
      title: $('job-title').value.trim(),
      party: $('job-party').value,
      counterpart: $('job-counterpart').value.trim(),
      kind: $('job-kind').value,
      state: $('job-state').value,
      owner: $('job-owner').value.trim(),
      startDate: $('job-start').value,
      dueDate: $('job-due').value,
      taskId: $('job-task').value,
      notes: $('job-notes').value.trim()
    };
    if (!job.title) throw new Error('موضوع العمل مطلوب.');
    return job;
  }
  function openJobEditor(job, taskId) {
    editingJob = job || null;
    say('job-editor-error', '');
    $('job-editor-title').textContent = I.t(job ? 'تعديل عمل' : 'إضافة عمل');
    $('job-delete').hidden = !(job && canDelete());
    resetJobConfirm();
    fillJob(job || (taskId ? {taskId} : null));
    $('job-editor').showModal();
    $('job-title').focus();
  }
  function resetJobConfirm() {
    clearTimeout(jobConfirmTimer);
    jobConfirmTimer = 0;
    $('job-delete').dataset.armed = 'false';
    $('job-delete-label').textContent = I.t('حذف العمل');
  }
  function jobWorking(on, label) {
    busy = on;
    for (const button of $('job-editor').querySelectorAll('button')) button.disabled = on;
    $('job-save-label').textContent = I.t(on ? label : 'حفظ');
  }
  async function saveJob(event) {
    event.preventDefault();
    if (busy) return;
    let job;
    try { job = collectJob(); } catch (error) { say('job-editor-error', error.message); return; }
    say('job-editor-error', '');
    jobWorking(true, 'جارٍ الحفظ…');
    try {
      if (editingJob) await call('job-update', {id: editingJob.id, job, expectedUpdatedAt: editingJob.updatedAt});
      else await call('job-create', {job});
      const message = editingJob ? 'تم حفظ العمل.' : 'تمت إضافة العمل.';
      $('job-editor').close();
      await window.WorkshopApp?.refresh();
      window.WorkshopApp?.notice(message);
    } catch (error) {
      say('job-editor-error', error.message);
    } finally {
      jobWorking(false);
    }
  }
  async function removeJob() {
    if (busy || !editingJob) return;
    if ($('job-delete').dataset.armed !== 'true') {
      $('job-delete').dataset.armed = 'true';
      $('job-delete-label').textContent = I.t('تأكيد الحذف نهائياً');
      jobConfirmTimer = setTimeout(resetJobConfirm, 6000);
      return;
    }
    resetJobConfirm();
    jobWorking(true, 'جارٍ الحذف…');
    try {
      await call('job-delete', {id: editingJob.id, expectedUpdatedAt: editingJob.updatedAt});
      $('job-editor').close();
      await window.WorkshopApp?.refresh();
      window.WorkshopApp?.notice('تم حذف العمل.');
    } catch (error) {
      say('job-editor-error', error.message);
    } finally {
      jobWorking(false);
    }
  }
  function openEditor(item) {
    editing = item || null;
    say('admin-editor-error', '');
    $('admin-editor-title').textContent = I.t(item ? 'تعديل متابعة' : 'إضافة متابعة');
    $('admin-delete').hidden = !(item && canDelete());
    resetConfirm();
    fill(item);
    $('admin-editor').showModal();
    $('admin-title').focus();
  }
  function resetConfirm() {
    clearTimeout(confirmTimer);
    confirmTimer = 0;
    $('admin-delete').dataset.armed = 'false';
    $('admin-delete-label').textContent = I.t('حذف البند');
  }
  function working(on, label) {
    busy = on;
    for (const button of $('admin-editor').querySelectorAll('button')) button.disabled = on;
    $('admin-save-label').textContent = I.t(on ? label : 'حفظ');
  }
  async function save(event) {
    event.preventDefault();
    if (busy) return;
    let item;
    try { item = collect(); } catch (error) { say('admin-editor-error', error.message); return; }
    say('admin-editor-error', '');
    working(true, 'جارٍ الحفظ…');
    try {
      if (editing) await call('update', {id: editing.id, item, expectedUpdatedAt: editing.updatedAt});
      else await call('create', {item});
      const message = editing ? 'تم حفظ التعديل في السجل.' : 'تمت إضافة المتابعة إلى السجل.';
      $('admin-editor').close();
      // القراءة الجديدة تكتب رسالتها، فتُعرض رسالة الحفظ بعدها.
      await window.WorkshopApp?.refresh();
      window.WorkshopApp?.notice(message);
    } catch (error) {
      say('admin-editor-error', error.message);
    } finally {
      working(false);
    }
  }
  async function remove() {
    if (busy || !editing) return;
    if ($('admin-delete').dataset.armed !== 'true') {
      $('admin-delete').dataset.armed = 'true';
      $('admin-delete-label').textContent = I.t('تأكيد الحذف نهائياً');
      confirmTimer = setTimeout(resetConfirm, 6000);
      return;
    }
    resetConfirm();
    working(true, 'جارٍ الحذف…');
    try {
      await call('delete', {id: editing.id, expectedUpdatedAt: editing.updatedAt});
      $('admin-editor').close();
      await window.WorkshopApp?.refresh();
      window.WorkshopApp?.notice('تم حذف البند من السجل.');
    } catch (error) {
      say('admin-editor-error', error.message);
    } finally {
      working(false);
    }
  }
  async function signIn(event) {
    event.preventDefault();
    if (busy) return;
    const username = $('admin-username').value.trim(), password = $('admin-password').value;
    if (!username || !password) { say('admin-login-error', 'اكتب اسم المستخدم وكلمة المرور.'); return; }
    const attempt = ++authRevision;
    say('admin-login-error', '');
    busy = true;
    $('admin-login-submit').disabled = true;
    $('admin-login-label').textContent = I.t('جارٍ التحقق…');
    try {
      const result = await api('login', {username, password});
      if (attempt !== authRevision) return;
      session = {token: result.token, user: result.user, expiresAt: result.expiresAt};
      features = result.features || {};
      write(session);
      sync();
      $('admin-password').value = '';
      $('admin-login').close();
      window.WorkshopApp?.notice('تم تسجيل الدخول. يمكنك الآن الإضافة والتعديل.');
    } catch (error) {
      say('admin-login-error', error.message);
    } finally {
      busy = false;
      $('admin-login-submit').disabled = false;
      $('admin-login-label').textContent = I.t('دخول');
    }
  }
  async function signOut() {
    const token = session?.token;
    signedOut('');
    window.WorkshopApp?.notice('تم تسجيل الخروج.');
    if (token) { try { await api('logout', {token}); } catch {} }
  }
  async function restore() {
    const saved = read();
    if (!saved?.token) return;
    if (saved.expiresAt && Date.parse(saved.expiresAt) <= Date.now()) { write(null); return; }
    // لا نظهر روابط الإدارة قبل التحقق من الجلسة المحفوظة لدى الخدمة.
    const attempt = authRevision;
    try {
      const result = await api('session', {token: saved.token});
      if (attempt !== authRevision) return;
      features = result.features || {};
      session = {token: saved.token, user: result.user, expiresAt: result.expiresAt};
      write(session);
      sync();
    } catch {
      if (attempt === authRevision) signedOut('انتهت الجلسة، سجّل الدخول من جديد.');
    }
  }
  window.WorkshopAdmin = {
    canEdit,
    canDelete,
    canCash,
    cashReady:()=>Boolean(session && features.cashVersion===1),
    async cash(id,entry) {
      if(!canCash()) throw new Error(I.t('تسجيل النثريات غير متاح لهذا الحساب.'));
      const attempt=authRevision;
      const response=await call(entry?'cash-save':'cash-state',entry?{id,entry}:{id});
      if(attempt!==authRevision || !canCash())throw new Error(I.t('انتهت الجلسة، سجّل الدخول من جديد.'));
      return response.state;
    },
    open(id) {
      const item = data?.items.find(record => record.id === id);
      if (linkedCash(item)) {
        if (canCash()) window.WorkshopCash.open(id);
        else window.WorkshopApp?.notice(I.t(features.cashVersion?'تسجيل النثريات غير متاح لهذا الحساب.':'تسجيل الحركات بانتظار تحديث خدمة الحفظ.'),true);
        return;
      }
      if (item && canEdit()) openEditor(item);
    },
    openLetter(id, taskId) {
      if (!canEdit()) return;
      openLetterEditor(id ? window.WorkshopLetters?.find(id) : null, data?.items.some(item=>item.id===taskId)?taskId:null);
    },
    openJob(id, taskId) {
      if (!canEdit()) return;
      const job=id?(data?.jobs||[]).find(job=>job.id===id):null;
      if(id&&!job)return;
      openJobEditor(job, data?.items.some(item=>item.id===taskId)?taskId:null);
    }
  };
  window.addEventListener('workshop-data', event => { data = event.detail; });
  (async () => {
    try {
      const response = await fetch('./admin-config.json?t=' + Date.now(), {cache: 'no-store'});
      endpoint = (await response.json()).apiUrl || '';
    } catch { endpoint = ''; }
    // كلمة المرور لا تُرسل إلا عبر https (أو خادم محلي أثناء التجربة).
    if (!/^https:\/\//.test(endpoint) && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(endpoint)) return;
    document.body.dataset.adminReady = 'true';
    $('admin-open').hidden = false;
    $('admin-open').addEventListener('click', () => {
      say('admin-login-error', '');
      $('admin-login').showModal();
      $('admin-username').focus();
    });
    $('admin-logout').addEventListener('click', signOut);
    $('admin-add').addEventListener('click', () => openEditor(null));
    $('admin-login-form').addEventListener('submit', signIn);
    $('admin-editor-form').addEventListener('submit', save);
    $('admin-delete').addEventListener('click', remove);
    $('admin-pr-enabled').addEventListener('change', purchase);
    $('admin-gear-enabled').addEventListener('change', equipment);
    for (const id of ['admin-login-cancel', 'admin-editor-cancel']) {
      $(id).addEventListener('click', () => $(id.replace('-cancel', '')).close());
    }
    $('admin-editor').addEventListener('close', resetConfirm);
    $('letter-editor-form').addEventListener('submit', saveLetter);
    $('letter-delete').addEventListener('click', removeLetter);
    $('letter-editor-cancel').addEventListener('click', () => $('letter-editor').close());
    $('letter-editor').addEventListener('close', resetLetterConfirm);
    $('job-editor-form').addEventListener('submit', saveJob);
    $('job-delete').addEventListener('click', removeJob);
    $('job-editor-cancel').addEventListener('click', () => $('job-editor').close());
    $('job-editor').addEventListener('close', resetJobConfirm);
    await restore();
  })();
})();
