/* لوحة تحكم منيو مأكولات أطيب فادي */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];

  const LS = {
    auth: 'fadi.admin.auth',
    draft: 'fadi.admin.draft.v1',
    token: 'fadi.admin.token',
    cfg: 'fadi.admin.cfg'
  };

  const state = {
    data: null,
    dirty: false,
    uploads: {},
    pendingDraft: null,
    view: 'menu',
    q: '',
    secFilter: '',
    token: '',
    cfg: { path: 'menu-data.json' },
    imgVer: 0,
    baseTs: 0,
    lastPublish: null
  };

  /* ================= utils ================= */
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const nf = new Intl.NumberFormat('en-US');
  const fmt = (n) => nf.format(Math.round(Number(n) || 0));

  const slug = (s, fallback) => {
    const out = String(s || '').toLowerCase().trim()
      .replace(/[^a-z0-9\u0621-\u064A\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 48);
    return out || fallback;
  };

  const uid = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

  function imgSrc(path) {
    if (!path) return '';
    if (state.uploads[path]) return state.uploads[path];
    const v = (state.data && state.data.settings && state.data.settings.updated_ts) || state.imgVer || 0;
    return '../' + path + (v ? `?v=${v}` : '');
  }

  async function sha256(str) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  let toastTimer;
  function toast(msg, type) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show' + (type ? ' ' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, 2800);
  }

  /* ================= modal ================= */
  let modalOnClose = null;

  function openModal({ title, body, foot, onClose }) {
    $('#modalTitle').textContent = title || '';
    $('#modalBody').innerHTML = body || '';
    $('#modalFoot').innerHTML = foot || '';
    $('#modal').hidden = false;
    modalOnClose = onClose || null;
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    $('#modal').hidden = true;
    document.body.style.overflow = '';
    if (modalOnClose) { const fn = modalOnClose; modalOnClose = null; fn(); }
  }

  function confirmDialog(title, text, okLabel, onOk, danger) {
    openModal({
      title,
      body: `<p style="margin:0;font-size:14px;line-height:1.8">${esc(text)}</p>`,
      foot: `<button class="btn primary" data-confirm>${esc(okLabel || 'تأكيد')}</button>
             <button class="btn ghost" data-close>إلغاء</button>`,
      onClose: null
    });
    if (danger) $('[data-confirm]').classList.add('danger');
    $('[data-confirm]').onclick = () => { closeModal(); onOk(); };
  }

  /* ================= draft / dirty ================= */
  let saveTimer;
  function saveDraft() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(LS.draft, JSON.stringify({
          data: state.data, uploads: state.uploads, ts: Date.now()
        }));
      } catch (_) { /* quota */ }
    }, 250);
  }

  function markDirty() {
    state.dirty = true;
    $('#dirtyBadge').hidden = false;
    saveDraft();
  }

  function clearDirty() {
    state.dirty = false;
    $('#dirtyBadge').hidden = true;
  }

  /* ================= data helpers ================= */
  const menu = () => state.data.menu;
  const images = () => (state.data.images = state.data.images || {});
  const settings = () => (state.data.settings = state.data.settings || {});
  const sectionItems = (key) => (menu()[key].items = menu()[key].items || []);
  const itemById = (key) => {
    for (const sk of Object.keys(menu())) {
      const it = (menu()[sk].items || []).find((i) => i.key === key);
      if (it) return { item: it, sectionKey: sk };
    }
    return null;
  };
  const sectionLabel = (key) => (menu()[key] && (menu()[key].label || menu()[key].label_en)) || key;
  const offersKey = () => (settings().offers_section)
    || (menu().offers ? 'offers' : Object.keys(menu()).find((k) => /عرض|عروض|offer/i.test(sectionLabel(k))))
    || 'offers';
  const totalItems = () => Object.values(menu()).reduce((a, s) => a + (s.items || []).length, 0);

  function uniqueItemKey(base) {
    let k = base, n = 2;
    while (itemById(k)) k = `${base}-${n++}`;
    return k;
  }

  /* ================= auth ================= */
  function isAuthed() { return sessionStorage.getItem(LS.auth) === '1'; }

  /* شريط حالة ثابت: يوضّح نتيجة الحفظ (نجح/فشل) بدل الرسائل العابرة */
  function setStatus(kind, text, actionLabel, actionFn) {
    let bar = $('#saveStatus');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'saveStatus';
      bar.className = 'save-status';
      bar.innerHTML = '<span class="ss-text"></span><button type="button" class="ss-act" hidden></button><button type="button" class="ss-x" aria-label="إغلاق">✕</button>';
      document.body.appendChild(bar);
      bar.querySelector('.ss-x').onclick = () => { bar.hidden = true; };
    }
    bar.hidden = false;
    bar.dataset.kind = kind;
    bar.querySelector('.ss-text').textContent = text;
    const act = bar.querySelector('.ss-act');
    if (actionLabel && actionFn) {
      act.hidden = false;
      act.textContent = actionLabel;
      act.onclick = actionFn;
    } else {
      act.hidden = true;
      act.onclick = null;
    }
    if (kind === 'ok') setTimeout(() => { if (bar.dataset.kind === 'ok') bar.hidden = true; }, 6000);
  }

  function clockText(ts) {
    const d = ts ? new Date(ts * 1000) : new Date();
    return d.toLocaleString('ar-SY', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  async function doLogin(e) {
    e.preventDefault();
    const user = $('#lgUser').value.trim();
    const pass = $('#lgPass').value;
    const err = $('#lgErr');
    err.hidden = true;

    // السيرفر هو المرجع الوحيد: بدون جلسة سيرفر الحفظ ما بينفع
    try {
      await serverLogin(user, pass);
    } catch (ex) {
      if (ex.status === 401) {
        // يمكن بيانات الصفحة قديمة — نعيد تحميلها ونعطي رسالة واضحة
        err.textContent = 'اسم المستخدم أو كلمة المرور غير صحيحة.';
      } else if (ex.status === 429 || ex.status === 403) {
        err.textContent = 'محاولات كثيرة — انتظر قليلاً ثم أعد المحاولة.';
      } else {
        err.textContent = 'تعذّر الوصول للسيرفر (' + (ex.message || 'شبكة') + '). تأكد من الاتصال وأعد المحاولة.';
      }
      err.hidden = false;
      return;
    }

    // مزامنة أحدث نسخة من البيانات بعد الدخول حتى ما تنحفظ نسخة قديمة
    await pullRemote({ quiet: true });

    sessionStorage.setItem(LS.auth, '1');
    enterShell();
  }

  function enterShell() {
    $('#login').hidden = true;
    $('#shell').hidden = false;
    render();
  }

  function logout() {
    sessionStorage.removeItem(LS.auth);
    location.reload();
  }

  /* ================= server api ================= */
  async function api(method, url, body, extraHeaders) {
    const opts = { method, headers: { ...(extraHeaders || {}) } };
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    if (state.token) opts.headers['Authorization'] = 'Bearer ' + state.token;
    const res = await fetch(url, opts);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return json;
  }

  async function serverLogin(username, password) {
    const j = await api('POST', '/api/login', { username, password });
    if (!j || !j.token) { const e = new Error('BAD_LOGIN'); throw e; }
    state.token = j.token;
    try { localStorage.setItem(LS.token, j.token); } catch (_) {}
    return j;
  }

  /* ================= publish ================= */
  let publishing = false;

  async function publish() {
    if (publishing) return;
    publishing = true;
    const btn = $('#publishTopBtn');
    const label = btn.textContent;
    btn.disabled = true;

    try {
      const uploads = Object.entries(state.uploads);
      for (let i = 0; i < uploads.length; i++) {
        const [oldPath, dataUrl] = uploads[i];
        btn.textContent = `رفع الصور ${i + 1}/${uploads.length}`;
        const up = await api('POST', '/api/upload', {
          name: oldPath.split('/').pop(),
          data: dataUrl.split(',')[1]
        });
        const newPath = up && up.path;
        if (newPath && newPath !== oldPath) {
          const raw = JSON.stringify(state.data);
          if (raw.includes(oldPath)) state.data = JSON.parse(raw.split(oldPath).join(newPath));
        }
      }

      btn.textContent = 'نشر البيانات…';
      state.data.settings = state.data.settings || {};
      state.data.settings.updated_ts = Math.floor(Date.now() / 1000);
      const saved = await api('POST', '/api/save', state.data, { 'X-Base-Ts': String(state.baseTs || 0) });
      const savedTs = saved.updated_ts || state.data.settings.updated_ts;
      state.baseTs = Number(savedTs) || 0;

      // تحقّق حقيقي: نقرأ النسخة المخزّنة على السيرفر ونتأكد إنها نفس اللي حفظناها
      const verify = await fetch(`../menu-data.json?t=${Date.now()}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const remoteTs = (verify && verify.settings && verify.settings.updated_ts) || 0;
      if (remoteTs !== savedTs) {
        throw new Error('السيرفر ما أكّد الحفظ — التغييرات مش منشورة');
      }

      state.uploads = {};
      clearDirty();
      saveDraft();
      state.lastPublish = { at: Date.now() };
      setStatus('ok', `✔ محفوظ على السيرفر — ${clockText(savedTs)}`);
      toast('تم الحفظ على السيرفر — التغييرات ظاهرة على الموقع فوراً', 'ok');
      render();
    } catch (e) {
      if (e.status === 401) {
        state.token = '';
        try { localStorage.removeItem(LS.token); } catch (_) {}
        setStatus('err', '⚠ ما انحفظ شي: انتهت جلسة السيرفر. سجّل الدخول من جديد وأعد النشر.', 'تسجيل الدخول', () => setView('publish'));
        toast('انتهت جلسة السيرفر — ما انحفظ أي تغيير', 'err');
        setView('publish');
      } else if (e.message === 'STALE_DATA') {
        setStatus('warn', '⚠ في تعديلات أحدث على السيرفر من جهاز/جلسة تانية — ما انحفظ شي. حدّث البيانات ثم أعد النشر.', 'تحديث من السيرفر', () => pullRemote());
        toast('حدا عدّل المنيو بعدك — حدّث قبل الحفظ', 'err');
      } else if (e.message === 'EMPTY_MENU_GUARD') {
        setStatus('err', '⚠ المنيو فاضي بالكامل — رفض السيرفر الحفظ. أضف صنف واحد على الأقل ثم أعد النشر.', 'إعادة المحاولة', () => publish());
        toast('رفض السيرفر حفظ منيو فاضي', 'err');
      } else {
        setStatus('err', '⚠ ما انحفظ شي على السيرفر: ' + e.message, 'إعادة المحاولة', () => publish());
        toast('فشل النشر: ' + e.message, 'err');
      }
    } finally {
      publishing = false;
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  async function pullRemote(opts = {}) {
    try {
      const res = await fetch(`../${state.cfg.path}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      state.data = await res.json();
      state.baseTs = Number(state.data?.settings?.updated_ts || 0);
      state.uploads = {};
      clearDirty();
      saveDraft();
      if (!opts.quiet) toast('تم التحديث من الموقع', 'ok');
      render();
      return true;
    } catch (e) {
      if (!opts.quiet) toast('تعذّر التحديث: ' + e.message, 'err');
      return false;
    }
  }

  /* تغيير كلمة المرور: فوري على السيرفر + تحقّق بإعادة الدخول */
  async function changePassword() {
    const cur = ($('#curPass') || {}).value || '';
    const p1 = ($('#newPass') || {}).value || '';
    const p2 = ($('#newPass2') || {}).value || '';

    if (!p1 && !p2) return toast('اكتب كلمة المرور الجديدة أولاً', 'err');
    if (p1.length < 8) return toast('كلمة المرور قصيرة — ٨ أحرف على الأقل', 'err');
    if (p1 !== p2) return toast('كلمتا المرور غير متطابقتين', 'err');
    if (!cur) return toast('اكتب كلمة المرور الحالية', 'err');

    try {
      const r = await api('POST', '/api/password', { current_password: cur, new_password: p1 });
      settings().admin = { ...(settings().admin || {}), password_sha256: await sha256(p1) };
      if (state.data.settings) state.data.settings.updated_ts = r.updated_ts || state.data.settings.updated_ts;

      // تحقّق فوري: هل السيرفر يقبل الكلمة الجديدة؟
      try {
        await serverLogin((settings().admin.username || 'admin'), p1);
        setStatus('ok', `✔ تغيّرت كلمة المرور على السيرفر — ${clockText(r.updated_ts)}`);
        toast('تم تغيير كلمة المرور — استخدم الكلمة الجديدة من المرة القادمة', 'ok');
      } catch (_) {
        setStatus('warn', '⚠ انحفظت الكلمة الجديدة على السيرفر لكن التحقّق فشل — جرّب تسجيل الخروج والدخول بالكلمة الجديدة.');
      }
      $('#curPass').value = ''; $('#newPass').value = ''; $('#newPass2').value = '';
      clearDirty();
      render();
    } catch (e) {
      if (e.status === 401) {
        setStatus('err', '⚠ انتهت الجلسة — سجّل الدخول من جديد ثم أعد المحاولة', 'تسجيل الدخول', () => setView('publish'));
        setView('publish');
      } else if (e.status === 403) {
        toast('كلمة المرور الحالية غير صحيحة', 'err');
      } else if (e.status === 400) {
        toast('كلمة المرور الجديدة قصيرة — ٨ أحرف على الأقل', 'err');
      } else {
        setStatus('err', '⚠ ما تغيّرت كلمة المرور: ' + e.message, 'إعادة المحاولة', () => changePassword());
      }
    }
  }

  function downloadJson() {
    const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'menu-data.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }

  function importJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        if (!data.menu) throw new Error('الملف ما فيه menu');
        state.data = data;
        markDirty();
        toast('تم استيراد الملف — اضغط «حفظ ونشر»', 'ok');
        render();
      } catch (e) {
        toast('ملف غير صالح: ' + e.message, 'err');
      }
    };
    reader.readAsText(file);
  }

  /* ================= views ================= */
  const TITLES = {
    menu: ['المينيو', 'عدّل الأسعار، أضف أو احذف أصناف، وفعّل العروض.'],
    sections: ['الأقسام', 'أضف أقساماً، غيّر صورها أو رتّبها.'],
    settings: ['الإعدادات', 'بيانات المطعم والفروع وأرقام التواصل.'],
    publish: ['النشر', 'اضغط «حفظ ونشر» بتتحفظ التغييرات مباشرة على السيرفر.']
  };

  function setView(v) {
    state.view = v;
    render();
  }

  function render() {
    if (!state.data) return;
    $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === state.view));
    const [t, s] = TITLES[state.view] || TITLES.menu;
    $('#viewTitle').textContent = t;
    $('#viewSub').textContent = s;
    $('#dirtyBadge').hidden = !state.dirty;

    const v = $('#view');
    if (state.view === 'menu') v.innerHTML = viewMenu();
    else if (state.view === 'sections') v.innerHTML = viewSections();
    else if (state.view === 'settings') { v.innerHTML = viewSettings(); bindSettings(); }
    else v.innerHTML = viewPublish();
  }

  /* ---------- view: menu ---------- */
  function rowHtml(item, sectionKey, crossFrom) {
    const img = images()[item.key];
    const tags = [];
    if (item.offer) tags.push('<span class="tag">عرض</span>');
    if (crossFrom) tags.push(`<span class="tag off">من: ${esc(sectionLabel(crossFrom))}</span>`);
    else if (item.offer && sectionKey && sectionKey !== offersKey()) tags.push('<span class="tag off">بالعروض</span>');
    if (item.hidden) tags.push('<span class="tag hide">مخفي</span>');

    return `
      <div class="row" data-key="${esc(item.key)}">
        ${img
          ? `<img class="thumb" src="${esc(imgSrc(img))}" alt="" loading="lazy">`
          : `<span class="thumb"></span>`}
        <div class="row-main">
          <div class="row-name">${esc(item.name)} ${tags.join('')}</div>
          <div class="row-desc">${esc(item.desc || item.name_en || '')}</div>
        </div>
        <div class="row-price">
          <input class="input" type="number" min="0" step="500" value="${Number(item.price) || 0}"
                 data-price="${esc(item.key)}" aria-label="السعر">
        </div>
        <div class="row-toggles">
          <label class="switch accent"><input type="checkbox" data-offer="${esc(item.key)}" ${item.offer ? 'checked' : ''}><i></i>عرض</label>
          <label class="switch"><input type="checkbox" data-hide="${esc(item.key)}" ${item.hidden ? 'checked' : ''}><i></i>مخفي</label>
        </div>
        <div class="row-actions">
          <button class="btn sm" type="button" data-edit="${esc(item.key)}">تعديل</button>
          ${crossFrom
            ? `<button class="btn sm" type="button" data-unoffer="${esc(item.key)}" title="إزالة من العروض">إزالة</button>`
            : `<button class="btn sm icon" type="button" data-dup="${esc(item.key)}" title="نسخ الصنف" aria-label="نسخ">
                 <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 5.5A2.5 2.5 0 0 0 12.5 3H6.5A2.5 2.5 0 0 0 4 5.5v6A2.5 2.5 0 0 0 6.5 14"/></svg>
               </button>
               <button class="btn sm icon danger" type="button" data-del="${esc(item.key)}" title="حذف">✕</button>`}
        </div>
      </div>`;
  }

  function crossOfferRows(excludeKeys, q) {
    const off = offersKey();
    const out = [];
    Object.keys(menu()).forEach((sk) => {
      if (sk === off) return;
      (menu()[sk].items || []).forEach((it) => {
        if (!it.offer || it.hidden || excludeKeys.has(it.key)) return;
        const hay = `${it.name || ''} ${it.name_en || ''}`.toLowerCase();
        if (q && !hay.includes(q)) return;
        out.push({ item: it, from: sk });
      });
    });
    return out;
  }

  function viewMenu() {
    const q = state.q.trim().toLowerCase();
    const filter = state.secFilter;

    const sections = Object.keys(menu()).filter((k) => !filter || k === filter);
    let html = `
      <div class="toolbar">
        <div class="search">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
          <input class="input" id="menuSearch" type="search" placeholder="ابحث باسم الصنف..." value="${esc(state.q)}">
        </div>
        <select class="select" id="secFilter" style="max-width:230px">
          <option value="">كل الأقسام</option>
          ${Object.keys(menu()).map((k) => `<option value="${esc(k)}"${k === filter ? ' selected' : ''}>${esc(sectionLabel(k))}</option>`).join('')}
        </select>
        <button class="btn primary" type="button" id="addItemBtn">+ صنف جديد</button>
      </div>`;

    if (state.pendingDraft) {
      html += `
        <div class="panel stale">
          <div class="stale-row">
            <div>
              <b>في مسودة محفوظة في هذا المتصفح (غير منشورة)</b>
              <span class="muted tiny">المعروض الآن هو النسخة المنشورة على السيرفر. المسودة محفوظة لحتى تقرر.</span>
            </div>
            <button class="btn sm" type="button" data-draft="use">استخدم مسودتي</button>
            <button class="btn sm ghost" type="button" data-draft="drop">تجاهلها</button>
          </div>
        </div>`;
    }

    let shown = 0;
    for (const sk of sections) {
      const items = (menu()[sk].items || []).filter((it) =>
        !q || (it.name || '').toLowerCase().includes(q) || (it.name_en || '').toLowerCase().includes(q)
      );
      const isOffers = sk === offersKey();
      const cross = isOffers ? crossOfferRows(new Set(items.map((i) => i.key)), q) : [];
      if (q && !items.length && !cross.length) continue;
      shown += items.length + cross.length;
      html += `
        <div class="panel">
          <div class="panel-head">
            <h2>${esc(sectionLabel(sk))}</h2>
            <span class="count">${items.length + cross.length} صنف</span>
            <span class="spacer"></span>
            <button class="btn sm" type="button" data-add-in="${esc(sk)}">+ إضافة هنا</button>
          </div>
          ${isOffers ? `<p class="hint">أي صنف تشغّل عليه «عرض» بينضاف هنا تلقائياً — الأصناف المميزة من باقي الأقسام بتنعرض هون كمان.</p>` : ''}
          <div class="rows">
            ${items.map((it) => rowHtml(it, sk)).join('')}
            ${cross.map((c) => rowHtml(c.item, sk, c.from)).join('')}
            ${items.length + cross.length ? '' : '<div class="empty">ما في أصناف بهالقسم.</div>'}
          </div>
        </div>`;
    }

    if (q && !shown) {
      html += `<div class="panel"><div class="empty"><b>ما في نتائج</b>جرّب كلمة تانية.</div></div>`;
    }
    return html;
  }

  /* ---------- view: sections ---------- */
  function viewSections() {
    const keys = Object.keys(menu());
    return `
      <div class="toolbar">
        <div class="grow"><span class="muted">${keys.length} قسم — الترتيب هنا هو نفس ترتيب الأقسام بالموقع.</span></div>
        <button class="btn primary" type="button" id="addSectionBtn">+ قسم جديد</button>
      </div>
      <div class="panel">
        <div class="rows">
          ${keys.map((k, i) => {
            const img = (settings().section_images || {})[k];
            return `
            <div class="srow" data-sec="${esc(k)}">
              ${img ? `<img class="thumb" src="${esc(imgSrc(img))}" alt="" loading="lazy">` : '<span class="thumb"></span>'}
              <div class="row-main">
                <div class="row-name">${esc(sectionLabel(k))}</div>
                <div class="row-desc">${(menu()[k].items || []).length} صنف · ${esc(k)}</div>
              </div>
              <div class="srow-actions">
                <button class="btn sm icon" type="button" data-up="${esc(k)}" ${i === 0 ? 'disabled' : ''} title="لأعلى">↑</button>
                <button class="btn sm icon" type="button" data-down="${esc(k)}" ${i === keys.length - 1 ? 'disabled' : ''} title="لأسفل">↓</button>
                <button class="btn sm" type="button" data-edit-sec="${esc(k)}">تعديل</button>
                <button class="btn sm icon danger" type="button" data-del-sec="${esc(k)}" title="حذف">✕</button>
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>`;
  }

  /* ---------- view: settings ---------- */
  function viewSettings() {
    const st = settings();
    const r = st.restaurant || {};
    const c = st.contact || {};
    const h = st.hours || {};
    const branches = st.branches || [];

    return `
      <form id="settingsForm">
        <div class="panel">
          <div class="panel-head"><h2>المطعم</h2></div>
          <div class="panel-body">
            <div class="grid2">
              <label class="field"><span>الاسم بالعربي</span>
                <input class="input" name="name_ar" value="${esc(r.name_ar || '')}"></label>
              <label class="field"><span>الاسم بالإنجليزي</span>
                <input class="input" name="name_en" value="${esc(r.name_en || '')}" dir="ltr"></label>
            </div>
            <label class="field"><span>الشعار النصي (تحت الاسم)</span>
              <input class="input" name="tagline_ar" value="${esc(r.tagline_ar || '')}"></label>
            <label class="field"><span>الوصف</span>
              <textarea class="textarea" name="desc_ar">${esc(r.desc_ar || '')}</textarea></label>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h2>التواصل</h2></div>
          <div class="panel-body">
            <div class="grid2">
              <label class="field"><span>الهاتف</span>
                <input class="input" name="phone" value="${esc(c.phone || '')}" dir="ltr"></label>
              <label class="field"><span>واتساب الطلبات</span>
                <input class="input" name="whatsapp" value="${esc(c.whatsapp || '')}" dir="ltr"></label>
              <label class="field"><span>إنستغرام (رابط)</span>
                <input class="input" name="instagram" value="${esc(c.instagram || '')}" dir="ltr"></label>
              <label class="field"><span>فيسبوك (رابط)</span>
                <input class="input" name="facebook" value="${esc(c.facebook || '')}" dir="ltr"></label>
              <label class="field"><span>يفتح</span>
                <input class="input" name="open_morning" value="${esc(h.open_morning || '')}"></label>
              <label class="field"><span>يسكّر</span>
                <input class="input" name="close_evening" value="${esc(h.close_evening || '')}"></label>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <h2>الفروع</h2><span class="spacer"></span>
            <button class="btn sm" type="button" id="addBranchBtn">+ فرع</button>
          </div>
          <div class="panel-body">
            <div id="branchList">
              ${branches.map((b, i) => branchRow(b, i)).join('') || '<p class="muted" data-empty>ما في فروع — ضيف فرع بزر «+ فرع».</p>'}
            </div>
            <p class="muted tiny">الزبون بيختار الفرع جوّا السلة، والطلب بينرسل ع «رقم واتساب الطلبات» تبع هالفرع. إذا تركته فاضي بيستخدم أول رقم.</p>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h2>كلمة المرور</h2></div>
          <div class="panel-body">
            <label class="field"><span>كلمة المرور الحالية</span>
              <input class="input" id="curPass" type="password" autocomplete="current-password" placeholder="مطلوبة عند التغيير"></label>
            <div class="grid2">
              <label class="field"><span>كلمة المرور الجديدة</span>
                <input class="input" id="newPass" type="password" autocomplete="new-password" placeholder="اتركها فاضية إذا ما بدك تغييرها"></label>
              <label class="field"><span>تأكيد كلمة المرور</span>
                <input class="input" id="newPass2" type="password" autocomplete="new-password"></label>
            </div>
            <div class="toolbar" style="justify-content:flex-start">
              <button class="btn" type="button" id="changePassBtn">حفظ كلمة المرور الآن</button>
            </div>
            <p class="muted tiny">تُحفظ مباشرة على السيرفر (مشفّرة) بدون الحاجة لـ«حفظ ونشر» — ٨ أحرف على الأقل.</p>
          </div>
        </div>

        <div class="toolbar" style="justify-content:flex-end">
          <button class="btn ghost" type="button" id="settingsReset">تراجع</button>
          <button class="btn primary" type="submit">حفظ التغييرات</button>
        </div>
      </form>`;
  }

  function branchRow(b, i) {
    const name = b.name_ar || b.name_en || '';
    return `
      <div class="branch-row" data-branch="${i}" data-b-main="${b.main ? '1' : ''}" data-b-name-en="${esc(b.name_en || '')}">
        <div class="grid2" style="align-items:end">
          <label class="field"><span>اسم الفرع</span>
            <input class="input" data-b-name value="${esc(name)}"></label>
          <label class="field"><span>الأرقام (افصل بفاصلة)</span>
            <input class="input" data-b-phones value="${esc((b.phones || []).join(', '))}" dir="ltr"></label>
          <label class="field"><span>رقم واتساب الطلبات (اختياري)</span>
            <input class="input" data-b-order value="${esc(b.order_phone || '')}" dir="ltr" placeholder="افتراضياً أول رقم"></label>
        </div>
        <button class="btn sm icon danger" type="button" data-b-del title="حذف الفرع">✕</button>
      </div>`;
  }

  function bindSettings() {
    const form = $('#settingsForm');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const st = settings();
      const val = (n) => (form.querySelector(`[name="${n}"]`) || {}).value || '';

      st.restaurant = {
        ...(st.restaurant || {}),
        name_ar: val('name_ar'), name_en: val('name_en'),
        tagline_ar: val('tagline_ar'), desc_ar: val('desc_ar')
      };
      st.contact = {
        ...(st.contact || {}),
        phone: val('phone'), whatsapp: val('whatsapp'),
        instagram: val('instagram'), facebook: val('facebook')
      };
      st.hours = { ...(st.hours || {}), open_morning: val('open_morning'), close_evening: val('close_evening') };

      st.branches = $$('#branchList [data-branch]').map((row) => ({
        name_ar: row.querySelector('[data-b-name]').value.trim(),
        name_en: row.dataset.bNameEn || '',
        main: row.dataset.bMain === '1',
        phones: row.querySelector('[data-b-phones]').value.split(',').map((s) => s.trim()).filter(Boolean),
        order_phone: row.querySelector('[data-b-order]').value.trim()
      })).filter((b) => b.name_ar);

      const p1 = $('#newPass').value, p2 = $('#newPass2').value;
      if (p1 || p2) {
        return toast('غيّر كلمة المرور بزر «حفظ كلمة المرور الآن» تحت الحقل', 'err');
      }

      markDirty();
      toast('تم الحفظ — بدها «حفظ ونشر»', 'ok');
      render();
    });

    const changePassBtn = $('#changePassBtn');
    if (changePassBtn) changePassBtn.onclick = () => changePassword();

    $('#addBranchBtn').onclick = () => {
      const list = $('#branchList');
      const empty = list.querySelector('[data-empty]');
      if (empty) empty.remove();
      const i = list.querySelectorAll('[data-branch]').length;
      list.insertAdjacentHTML('beforeend', branchRow({}, i));
      const row = list.lastElementChild;
      const input = row && row.querySelector('[data-b-name]');
      if (input) input.focus();
    };

    const list = $('#branchList');
    list.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-b-del]');
      if (!btn) return;
      const row = btn.closest('[data-branch]');
      if (!row) return;
      const name = row.querySelector('[data-b-name]').value.trim();
      confirmDialog('حذف الفرع',
        `متأكد بدك تحذف «${name || 'هالفرع'}»؟ ما رح يظهر بالسلة بعد «حفظ ونشر».`,
        'حذف الفرع', () => {
          row.remove();
          if (!list.querySelector('[data-branch]')) {
            list.innerHTML = '<p class="muted" data-empty>ما في فروع — ضيف فرع بزر «+ فرع».</p>';
          }
        }, true);
    });

    $('#settingsReset').onclick = () => render();
  }

  /* ---------- view: publish ---------- */
  function viewPublish() {
    const last = state.lastPublish;
    const pending = Object.keys(state.uploads).length;

    return `
      <div class="panel">
        <div class="panel-head"><h2>حالة الموقع</h2></div>
        <div class="panel-body">
          <p class="status">
            <span class="${state.dirty ? 'dot-warn' : 'dot-ok'}"></span>
            ${state.dirty ? 'في تغييرات محلية ما اننشرت بعد' : 'كل التغييرات منشورة'}
          </p>
          ${pending ? `<p class="muted tiny">${pending} صورة بانتظار الرفع.</p>` : ''}
          ${last ? `<p class="muted tiny">آخر نشر: ${new Date(last.at).toLocaleString('ar-SY', { hour12: true })}
            ${last.url ? `· <a href="${esc(last.url)}" target="_blank" rel="noopener">الـcommit</a>` : ''}</p>` : ''}
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>الحفظ على السيرفر</h2></div>
        <div class="panel-body">
          ${state.token
            ? `<p class="status"><span class="dot-ok"></span> مسجّل على السيرفر — التعديلات بتُحفظ مباشرة عند الضغط على «حفظ ونشر».</p>`
            : `<label class="field"><span>اسم المستخدم</span>
                 <input class="input" id="srvUser" dir="ltr" value="admin"></label>
               <label class="field"><span>كلمة المرور (نفس بيانات دخول اللوحة)</span>
                 <span class="pw">
                   <input class="input" id="tokenInput" type="password" dir="ltr" placeholder="كلمة المرور">
                   <button class="pw-toggle" type="button" id="tokenToggle">إظهار</button>
                 </span>
               </label>
               <button class="btn" type="button" id="saveTokenBtn">تسجيل الدخول للسيرفر</button>`}
          <div class="note" style="margin-top:12px">
            الحفظ يتم <b>مباشرة على السيرفر</b> — بدون أي توكين خارجي.
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>إجراءات</h2></div>
        <div class="panel-body">
          <div class="steps">
            <div class="step"><i>1</i><div>عدّل المينيو من تبويب «المينيو» أو «الأقسام».</div></div>
            <div class="step"><i>2</i><div>اضغط <b>حفظ ونشر</b> — بتُحفظ التغييرات (والصور الجديدة) مباشرة على السيرفر.</div></div>
            <div class="step"><i>3</i><div>الزبون يشوف التعديلات فوراً عند تحديث صفحة المينيو.</div></div>
          </div>
          <div class="toolbar" style="margin:16px 0 0">
            <button class="btn primary" type="button" id="publishBtn">حفظ ونشر الآن</button>
            <button class="btn" type="button" id="pullBtn">تحديث من الموقع</button>
            <button class="btn" type="button" id="dlBtn">تحميل JSON</button>
            <label class="btn" style="cursor:pointer">
              استيراد JSON
              <input type="file" id="importInput" accept="application/json,.json" hidden>
            </label>
          </div>
        </div>
      </div>`;
  }

  /* ================= item editor ================= */
  function openItemEditor(sectionKey, itemKey) {
    const isNew = !itemKey;
    const rec = itemKey ? itemById(itemKey) : null;
    if (itemKey && !rec) return;
    const item = rec ? rec.item : { key: '', name: '', name_en: '', desc: '', desc_en: '', price: 0, offer: false, hidden: false };
    const secKey = rec ? rec.sectionKey : sectionKey;
    const img = itemKey ? images()[itemKey] : '';

    openModal({
      title: isNew ? 'صنف جديد' : 'تعديل الصنف',
      body: `
        <div class="img-pick" style="margin-bottom:16px">
          <img class="img-prev" id="itImgPrev" src="${img ? esc(imgSrc(img)) : '../img/logo-512.png'}" alt="">
          <div class="img-actions">
            <label class="btn" style="cursor:pointer">
              رفع صورة
              <input type="file" id="itImgFile" accept="image/*" hidden>
            </label>
            <input class="input" id="itImgUrl" dir="ltr" placeholder="أو رابط صورة" value="${esc(img)}">
            <span class="muted tiny">الصورة بتنضغط تلقائياً قبل الرفع.</span>
          </div>
        </div>

        <label class="field"><span>القسم</span>
          <select class="select" id="itSec">
            ${Object.keys(menu()).map((k) => `<option value="${esc(k)}"${k === secKey ? ' selected' : ''}>${esc(sectionLabel(k))}</option>`).join('')}
          </select>
        </label>

        <div class="grid2">
          <label class="field"><span>الاسم بالعربي *</span>
            <input class="input" id="itName" value="${esc(item.name)}"></label>
          <label class="field"><span>الاسم بالإنجليزي</span>
            <input class="input" id="itNameEn" dir="ltr" value="${esc(item.name_en || '')}"></label>
        </div>

        <label class="field"><span>الوصف</span>
          <textarea class="textarea" id="itDesc">${esc(item.desc || '')}</textarea></label>

        <div class="grid2">
          <label class="field"><span>السعر (ل.س) *</span>
            <input class="input" id="itPrice" type="number" min="0" step="500" value="${Number(item.price) || 0}"></label>
          <div class="field">
            <span>الحالة</span>
            <label class="switch accent" style="margin-bottom:8px">
              <input type="checkbox" id="itOffer" ${item.offer ? 'checked' : ''}><i></i>عرض مميز
            </label>
            <label class="switch">
              <input type="checkbox" id="itHidden" ${item.hidden ? 'checked' : ''}><i></i>مخفي من المنيو
            </label>
          </div>
        </div>`,
      foot: `<button class="btn primary" type="button" id="itSave">${isNew ? 'إضافة الصنف' : 'حفظ'}</button>
             <button class="btn ghost" type="button" data-close>إلغاء</button>`
    });

    let pendingImg = null;

    $('#itImgFile').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        pendingImg = await compressImage(file);
        $('#itImgPrev').src = pendingImg;
      } catch (_) {
        toast('تعذّر قراءة الصورة', 'err');
      }
    };

    $('#itImgUrl').oninput = (e) => {
      if (e.target.value.trim()) {
        pendingImg = null;
        $('#itImgPrev').src = e.target.value.startsWith('http') ? e.target.value : '../' + e.target.value;
      }
    };

    $('#itSave').onclick = () => {
      const name = $('#itName').value.trim();
      const price = Number($('#itPrice').value);
      if (!name) return toast('اكتب اسم الصنف', 'err');
      if (!(price >= 0)) return toast('السعر غير صحيح', 'err');

      const targetSec = $('#itSec').value;
      const key = itemKey || uniqueItemKey(slug($('#itNameEn').value || name, uid('item')));
      const payload = {
        key,
        name,
        name_en: $('#itNameEn').value.trim(),
        desc: $('#itDesc').value.trim(),
        desc_en: item.desc_en || '',
        price,
        offer: $('#itOffer').checked,
        hidden: $('#itHidden').checked
      };

      if (isNew) {
        sectionItems(targetSec).push(payload);
      } else {
        const cur = itemById(itemKey);
        Object.assign(cur.item, payload);
        if (cur.sectionKey !== targetSec) {
          const arr = sectionItems(cur.sectionKey);
          arr.splice(arr.findIndex((i) => i.key === itemKey), 1);
          sectionItems(targetSec).push(cur.item);
        }
      }

      const urlVal = $('#itImgUrl').value.trim();
      if (pendingImg) {
        const path = `assets/items/${key}.jpg`;
        images()[key] = path;
        state.uploads[path] = pendingImg;
        state.imgVer++;
      } else if (urlVal) {
        images()[key] = urlVal;
      } else if (!isNew) {
        delete images()[key];
      }

      markDirty();
      closeModal();
      render();
      toast(isNew ? 'تمت إضافة الصنف' : 'تم تحديث الصنف', 'ok');
    };
  }

  /* ================= section editor ================= */
  function openSectionEditor(secKey) {
    const isNew = !secKey;
    const sec = isNew ? { label: '', label_en: '' } : menu()[secKey];
    const img = isNew ? '' : (settings().section_images || {})[secKey];

    openModal({
      title: isNew ? 'قسم جديد' : 'تعديل القسم',
      body: `
        <div class="img-pick" style="margin-bottom:16px">
          <img class="img-prev" id="scImgPrev" src="${img ? esc(imgSrc(img)) : '../img/logo-512.png'}" alt="">
          <div class="img-actions">
            <label class="btn" style="cursor:pointer">
              رفع صورة للقسم
              <input type="file" id="scImgFile" accept="image/*" hidden>
            </label>
            <input class="input" id="scImgUrl" dir="ltr" placeholder="أو رابط صورة" value="${esc(img)}">
          </div>
        </div>
        <label class="field"><span>اسم القسم بالعربي *</span>
          <input class="input" id="scLabel" value="${esc(sec.label || '')}"></label>
        <label class="field"><span>الاسم بالإنجليزي</span>
          <input class="input" id="scLabelEn" dir="ltr" value="${esc(sec.label_en || '')}"></label>
        ${isNew ? '' : `<p class="muted tiny">المفتاح: <code>${esc(secKey)}</code></p>`}`,
      foot: `<button class="btn primary" type="button" id="scSave">${isNew ? 'إضافة القسم' : 'حفظ'}</button>
             <button class="btn ghost" type="button" data-close>إلغاء</button>`
    });

    let pendingImg = null;

    $('#scImgFile').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        pendingImg = await compressImage(file);
        $('#scImgPrev').src = pendingImg;
      } catch (_) { toast('تعذّر قراءة الصورة', 'err'); }
    };

    $('#scImgUrl').oninput = (e) => {
      if (e.target.value.trim()) {
        pendingImg = null;
        $('#scImgPrev').src = e.target.value.startsWith('http') ? e.target.value : '../' + e.target.value;
      }
    };

    $('#scSave').onclick = () => {
      const label = $('#scLabel').value.trim();
      if (!label) return toast('اكتب اسم القسم', 'err');

      let key = secKey;
      if (isNew) {
        key = slug($('#scLabelEn').value || label, uid('sec'));
        while (menu()[key]) key = uid('sec');
        menu()[key] = { label, label_en: $('#scLabelEn').value.trim(), icon: '', items: [] };
      } else {
        menu()[key].label = label;
        menu()[key].label_en = $('#scLabelEn').value.trim();
      }

      settings().section_images = settings().section_images || {};
      const urlVal = $('#scImgUrl').value.trim();
      if (pendingImg) {
        const path = `img/cats/${key}.jpg`;
        settings().section_images[key] = path;
        state.uploads[path] = pendingImg;
        state.imgVer++;
      } else if (urlVal) {
        settings().section_images[key] = urlVal;
      }

      markDirty();
      closeModal();
      render();
      toast(isNew ? 'تمت إضافة القسم' : 'تم تحديث القسم', 'ok');
    };
  }

  /* ================= image utils ================= */
  function compressImage(file, max, quality) {
    max = max || 1000;
    quality = quality || 0.85;
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  }

  /* ================= events ================= */
  function bindShell() {
    $('#nav').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-view]');
      if (b) { setView(b.dataset.view); closeSide(); }
    });

    $('#logout').onclick = logout;
    $('#reloadBtn').onclick = () => {
      if (state.dirty && !confirm('في تغييرات غير منشورة — التحديث من الموقع بيلغيها. متابعة؟')) return;
      pullRemote();
    };
    $('#publishTopBtn').onclick = publish;

    $('#burger').onclick = () => {
      $('#side').classList.add('open');
      $('#backdrop').hidden = false;
    };
    $('#backdrop').onclick = closeSide;

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('#modal').hidden) closeModal();
        else closeSide();
      }
    });

    $('#modal').addEventListener('click', (e) => {
      if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal();
    });

    /* ---- view delegation ---- */
    $('#view').addEventListener('click', (e) => {
      const t = e.target;
      const btn = t.closest('button');

      if (btn) {
        if (btn.id === 'addItemBtn') return openItemEditor(state.secFilter || Object.keys(menu())[0], null);
        if (btn.dataset.addIn) return openItemEditor(btn.dataset.addIn, null);
        if (btn.dataset.edit) return openItemEditor(null, btn.dataset.edit);
        if (btn.dataset.del) {
          const rec = itemById(btn.dataset.del);
          return confirmDialog('حذف الصنف', `متأكد بدك تحذف «${rec.item.name}»؟`, 'حذف', () => {
            const arr = sectionItems(rec.sectionKey);
            arr.splice(arr.findIndex((i) => i.key === btn.dataset.del), 1);
            delete images()[btn.dataset.del];
            markDirty(); render(); toast('تم الحذف', 'ok');
          }, true);
        }
        if (btn.dataset.dup) {
          const rec = itemById(btn.dataset.dup);
          const copy = { ...rec.item, key: uniqueItemKey(rec.item.key + '-copy'), name: rec.item.name + ' (نسخة)' };
          const arr = sectionItems(rec.sectionKey);
          arr.splice(arr.findIndex((i) => i.key === btn.dataset.dup) + 1, 0, copy);
          if (images()[rec.item.key]) images()[copy.key] = images()[rec.item.key];
          markDirty(); render(); toast('تم نسخ الصنف', 'ok');
          return;
        }
        if (btn.dataset.draft === 'use') {
          state.data = state.pendingDraft.data;
          state.uploads = state.pendingDraft.uploads || {};
          state.pendingDraft = null;
          state.dirty = true;
          saveDraft(); render();
          toast('تم تحميل مسودتك — راجع التغييرات قبل النشر');
          return;
        }
        if (btn.dataset.draft === 'drop') {
          state.pendingDraft = null;
          localStorage.removeItem(LS.draft);
          render();
          toast('تم تجاهل المسودة القديمة');
          return;
        }
        if (btn.dataset.unoffer) {
          const rec = itemById(btn.dataset.unoffer);
          rec.item.offer = false;
          markDirty(); render();
          toast('انشال من العروض المميزة');
          return;
        }
        if (btn.id === 'addSectionBtn') return openSectionEditor(null);
        if (btn.dataset.editSec) return openSectionEditor(btn.dataset.editSec);
        if (btn.dataset.delSec) {
          const k = btn.dataset.delSec;
          const n = (menu()[k].items || []).length;
          return confirmDialog('حذف القسم',
            `حذف «${sectionLabel(k)}»${n ? ` مع ${n} صنف` : ''}؟ ما في رجعة.`,
            'حذف القسم', () => {
              delete menu()[k];
              if (settings().section_images) delete settings().section_images[k];
              markDirty(); render(); toast('تم حذف القسم', 'ok');
            }, true);
        }
        if (btn.dataset.up) return moveSection(btn.dataset.up, -1);
        if (btn.dataset.down) return moveSection(btn.dataset.down, 1);
        if (btn.id === 'publishBtn') return publish();
        if (btn.id === 'pullBtn') return pullRemote();
        if (btn.id === 'dlBtn') return downloadJson();
        if (btn.id === 'saveTokenBtn') return saveToken();
      }

      if (t.id === 'importInput' ) return;
    });

    $('#view').addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'secFilter') { state.secFilter = t.value; render(); }
      if (t.dataset.price) {
        const rec = itemById(t.dataset.price);
        const v = Number(t.value);
        if (!(v >= 0)) { toast('سعر غير صحيح', 'err'); return render(); }
        rec.item.price = v;
        markDirty();
        toast('تم تعديل السعر — بدها نشر');
      }
      if (t.dataset.offer) {
        itemById(t.dataset.offer).item.offer = t.checked;
        markDirty(); render();
        toast(t.checked ? 'انضاف للعروض المميزة' : 'انشال من العروض المميزة');
      }
      if (t.dataset.hide) {
        itemById(t.dataset.hide).item.hidden = t.checked;
        markDirty(); render();
      }
      if (t.id === 'importInput' && t.files[0]) importJson(t.files[0]);
    });

    $('#view').addEventListener('input', (e) => {
      if (e.target.id === 'menuSearch') {
        state.q = e.target.value;
        const pos = e.target.selectionStart;
        render();
        const el = $('#menuSearch');
        if (el) { el.focus(); el.setSelectionRange(pos, pos); }
      }
    });

    /* publish view buttons (bound after render) */
    document.addEventListener('click', (e) => {
      if (e.target.id === 'tokenToggle') {
        const i = $('#tokenInput');
        i.type = i.type === 'password' ? 'text' : 'password';
      }
    });
  }

  async function saveToken() {
    const userEl = $('#srvUser');
    const user = (userEl && userEl.value.trim()) || 'admin';
    const pass = $('#tokenInput') && $('#tokenInput').value;
    if (!pass) return toast('حط كلمة المرور أول', 'err');
    try {
      await serverLogin(user, pass);
      toast('تم تسجيل الدخول للسيرفر', 'ok');
      render();
    } catch (e) {
      toast('فشل تسجيل الدخول: ' + (e.status === 401 ? 'بيانات غير صحيحة' : e.message), 'err');
    }
  }

  function moveSection(key, dir) {
    const keys = Object.keys(menu());
    const i = keys.indexOf(key);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= keys.length) return;
    const entries = keys.map((k) => [k, menu()[k]]);
    [entries[i], entries[j]] = [entries[j], entries[i]];
    state.data.menu = Object.fromEntries(entries);
    markDirty();
    render();
  }

  function closeSide() {
    $('#side').classList.remove('open');
    $('#backdrop').hidden = true;
  }

  /* ================= boot ================= */
  async function boot() {
    try {
      const saved = JSON.parse(localStorage.getItem(LS.cfg) || 'null');
      if (saved && saved.repo) state.cfg = saved;
    } catch (_) {}
    state.token = localStorage.getItem(LS.token) || '';
    if (state.token) {
      try {
        const s = await fetch('/api/session', { headers: { Authorization: 'Bearer ' + state.token } });
        if (!s.ok) { state.token = ''; localStorage.removeItem(LS.token); }
      } catch (_) {}
    }

    try {
      const res = await fetch(`../${state.cfg.path}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      state.data = await res.json();
      state.baseTs = Number(state.data?.settings?.updated_ts || 0);
    } catch (e) {
      $('#login').innerHTML = `<div class="login-card"><h1>تعذّر تحميل البيانات</h1>
        <p class="muted">${esc(e.message)}</p><p class="muted tiny">تأكد إنك فاتح الصفحة من داخل مجلد admin/.</p></div>`;
      return;
    }

    $('#loginForm').addEventListener('submit', doLogin);
    $('#pwToggle').onclick = () => {
      const p = $('#lgPass');
      p.type = p.type === 'password' ? 'text' : 'password';
      $('#pwToggle').textContent = p.type === 'password' ? 'إظهار' : 'إخفاء';
    };

    /* المسودة: ما بنطبّقها تلقائيًا أبدًا — القرار لصاحب المطعم */
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(LS.draft) || 'null'); } catch (_) {}
    if (draft && draft.data && draft.data.menu) {
      const remoteTs = (state.data.settings && state.data.settings.updated_ts) || 0;
      const draftTs = (draft.data.settings && draft.data.settings.updated_ts) || 0;
      if (JSON.stringify(draft.data) === JSON.stringify(state.data)) {
        localStorage.removeItem(LS.draft);
      } else {
        state.pendingDraft = draft;
        if (draftTs < remoteTs) {
          setStatus('warn', `في مسودة محفوظة بالمتصفح من ${clockText(draftTs)} — أقدم من المنشور، ما ننصح باستخدامها.`);
        } else {
          setStatus('warn', `في مسودة غير منشورة من ${clockText(draftTs)} — افتح «المينيو» لتقرر استخدامها أو تجاهلها.`);
        }
      }
    }

    bindShell();

    if (isAuthed() && state.token) enterShell();
    else if (isAuthed()) sessionStorage.removeItem(LS.auth);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
