/* مأكولات أطيب فادي — منطق المنيو */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const CART_KEY = 'fadi.menu.cart.v1';

  const state = {
    data: null,
    sections: [],
    items: new Map(),
    cart: {},
    q: '',
    active: null
  };

  /* ---------------- helpers ---------------- */
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const nf = new Intl.NumberFormat('en-US');
  const fmt = (n) => nf.format(Math.round(Number(n) || 0));
  const money = (n) => `${fmt(n)} <small>ل.س</small>`;

  const norm = (s) => String(s || '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[\u064B-\u0652]/g, '')
    .trim();

  function intlPhone(raw) {
    let d = String(raw || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('0')) d = '963' + d.slice(1);
    else if (!d.startsWith('963')) d = '963' + d;
    return d;
  }

  function waNumber() {
    const raw = (state.data && state.data.settings.contact) || {};
    let d = String(raw.whatsapp || raw.phone || '').replace(/\D/g, '');
    if (!d) return '';
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('0')) d = '963' + d.slice(1);
    else if (!d.startsWith('963')) d = '963' + d;
    return d;
  }

  /* ---------------- cart ---------------- */
  function loadCart() {
    try {
      const raw = JSON.parse(localStorage.getItem(CART_KEY) || '{}');
      const out = {};
      Object.keys(raw).forEach((k) => {
        if (state.items.has(k) && raw[k] > 0) out[k] = Math.min(99, Math.floor(raw[k]));
      });
      state.cart = out;
    } catch (_) {
      state.cart = {};
    }
  }

  function saveCart() {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(state.cart));
    } catch (_) { /* private mode */ }
  }

  const cartCount = () => Object.values(state.cart).reduce((a, b) => a + b, 0);
  const cartTotal = () => Object.entries(state.cart)
    .reduce((sum, [k, q]) => sum + (state.items.get(k).item.price || 0) * q, 0);

  function setQty(key, qty) {
    if (!state.items.has(key)) return;
    if (qty <= 0) delete state.cart[key];
    else state.cart[key] = Math.min(99, qty);
    saveCart();
    syncChrome();
    refreshCardAction(key);
    if ($('#sheet').classList.contains('cart')) renderCartSheet();
  }

  function addToCart(key, qty) {
    setQty(key, (state.cart[key] || 0) + (qty || 1));
    toast('تمت الإضافة إلى السلة');
    const fab = $('#fab');
    fab.classList.remove('bump');
    void fab.offsetWidth;
    fab.classList.add('bump');
  }

  /* ---------------- chrome ---------------- */
  function syncChrome() {
    const count = cartCount();
    const badge = $('#cartBadge');
    badge.textContent = count;
    badge.hidden = count === 0;

    const fab = $('#fab');
    if (count === 0) {
      fab.hidden = true;
    } else {
      fab.hidden = false;
      $('#fabCount').textContent = count;
      $('#fabTotal').textContent = `${fmt(cartTotal())} ل.س`;
    }
  }

  function refreshCardAction(key) {
    document.querySelectorAll(`.card-act[data-for="${CSS.escape(key)}"]`).forEach((el) => {
      el.innerHTML = actionHtml(key);
    });
  }

  function actionHtml(key) {
    const q = state.cart[key] || 0;
    if (!q) {
      return `<button class="add" type="button" data-act="add" data-key="${esc(key)}">أضف للسلة</button>`;
    }
    return `<div class="stepper">
      <button type="button" class="plus" data-act="inc" data-key="${esc(key)}" aria-label="زيادة">+</button>
      <span>${q}</span>
      <button type="button" data-act="dec" data-key="${esc(key)}" aria-label="إنقاص">−</button>
    </div>`;
  }

  /* ---------------- data ---------------- */
  // نسخة الكاش للصور المرفوعة: تتغيّر مع كل حفظ فتظهر الصورة الجديدة فورًا
  function imgVer() {
    return String((state.data && state.data.settings && state.data.settings.updated_ts) || 0);
  }
  function imgUrl(p) {
    if (!p) return '';
    if (!/^(uploads\/|img\/bb-)/.test(p)) return p;
    const v = imgVer();
    return p + (v !== '0' ? `?v=${v}` : '');
  }

  function buildModel() {
    const menu = state.data.menu || {};
    const images = state.data.images || {};
    const cats = (state.data.settings && state.data.settings.section_images) || {};

    const sections = Object.keys(menu).map((key) => {
      const sec = menu[key] || {};
      const items = (sec.items || [])
        .filter((it) => it && !it.hidden && it.name)
        .map((it) => ({ ...it, key: it.key || `${key}-${it.name}`, img: imgUrl(images[it.key] || it.img || '') }));
      return {
        key,
        label: sec.label || sec.label_en || key,
        icon: sec.icon || '',
        img: imgUrl(cats[key] || ''),
        items
      };
    });

    /* أي صنف عليه شارة «عرض» بينضاف لقسم العروض تلقائياً (بلا تكرار) */
    const offersKey = state.data.settings && state.data.settings.offers_section
      || (menu.offers ? 'offers' : null)
      || (sections.find((s) => /عرض|عروض|offer/i.test(s.label)) || {}).key
      || 'offers';

    const flagged = sections
      .filter((s) => s.key !== offersKey)
      .reduce((acc, s) => acc.concat(s.items.filter((it) => it.offer)), []);

    if (flagged.length) {
      let target = sections.find((s) => s.key === offersKey);
      if (!target) {
        target = { key: offersKey, label: 'عروض مميزة', icon: '🔥', img: imgUrl(cats.offers || ''), items: [] };
        sections.unshift(target);
      }
      const seen = new Set(target.items.map((it) => it.key));
      flagged.forEach((it) => {
        if (!seen.has(it.key)) { seen.add(it.key); target.items.push(it); }
      });
    }

    state.sections = sections.filter((s) => s.items.length);

    state.items.clear();
    state.sections.forEach((sec) => sec.items.forEach((it) => state.items.set(it.key, { item: it, section: sec })));
  }

  /* ---------------- render: banner ---------------- */
  function renderBanner() {
    const cats = (state.data.settings && state.data.settings.section_images) || {};
    const slides = [
      { img: cats['offers'], title: 'كل ما تشتهيه', sub: 'عروض ووجبات عائلية بأسعار أوفر', tag: 'عروض مميزة', to: 'offers' },
      { img: cats['shawarma-chicken'], title: 'شاورما دجاج', sub: 'طازة على الصاج، على أصولها', tag: 'الأكثر طلباً', to: 'shawarma-chicken' },
      { img: cats['broast'], title: 'بروستد مقرمش', sub: 'قطع دجاج بتغطية مقرمشة', tag: 'جديد', to: 'broast' }
    ].filter((s) => s.img);

    const track = $('#bannerTrack');
    const dots = $('#bannerDots');
    if (!slides.length) {
      $('#banner').hidden = true;
      return;
    }

    track.innerHTML = slides.map((s) => `
      <div class="slide" data-to="${esc(s.to)}">
        <img class="lz" src="${esc(s.img)}" alt="${esc(s.title)}" loading="eager">
        <div class="slide-txt">
          <b>${esc(s.title)}</b>
          <span>${esc(s.sub)}</span>
          <em>${esc(s.tag)}</em>
        </div>
      </div>`).join('');
    hydrateImages(track);

    dots.innerHTML = slides.map((_, i) => `<button class="dot${i === 0 ? ' on' : ''}" type="button" aria-label="شريحة ${i + 1}"></button>`).join('');

    dots.addEventListener('click', (e) => {
      const btn = e.target.closest('.dot');
      if (!btn) return;
      const i = [...dots.children].indexOf(btn);
      track.scrollTo({ left: track.clientWidth * i, behavior: 'smooth' });
    });

    track.addEventListener('scroll', () => {
      const i = Math.round(track.scrollLeft / track.clientWidth);
      [...dots.children].forEach((d, idx) => d.classList.toggle('on', idx === i));
    }, { passive: true });

    track.addEventListener('click', (e) => {
      const slide = e.target.closest('.slide');
      if (slide) scrollToSection(slide.dataset.to);
    });
  }

  /* ---------------- render: chips ---------------- */
  function renderCats() {
    $('#cats').innerHTML = state.sections.map((s) => `
      <button class="chip${s.img ? '' : ' no-img'}" type="button" data-cat="${esc(s.key)}">
        ${s.img ? `<img class="lz" src="${esc(s.img)}" alt="" loading="lazy">` : ''}
        ${esc(s.label)}
      </button>`).join('');
    hydrateImages($('#cats'));
  }

  /* ---------------- render: menu ---------------- */
  function cardHtml(item) {
    return `
      <article class="card" data-key="${esc(item.key)}">
        <button class="card-img" type="button" data-act="open" data-key="${esc(item.key)}" aria-label="${esc(item.name)}">
          ${item.img
            ? `<img class="lz" src="${esc(item.img)}" alt="${esc(item.name)}" loading="lazy" decoding="async">`
            : `<img class="lz on" src="img/logo-512.png" alt="" loading="lazy" style="object-fit:contain;padding:24px;opacity:.5">`}
          ${item.offer ? '<span class="card-tag">عرض</span>' : ''}
        </button>
        <div class="card-body">
          <h3 class="card-name" data-act="open" data-key="${esc(item.key)}">${esc(item.name)}</h3>
          <p class="card-desc">${esc(item.desc || '')}</p>
          <div class="card-price">${money(item.price)}</div>
          <div class="card-act" data-for="${esc(item.key)}">${actionHtml(item.key)}</div>
        </div>
      </article>`;
  }

  function renderMenu() {
    const q = norm(state.q);
    const menu = $('#menu');

    if (q) {
      const hits = [];
      const seenKeys = new Set();
      state.sections.forEach((sec) => sec.items.forEach((it) => {
        if (seenKeys.has(it.key)) return;
        if (norm(it.name).includes(q) || norm(it.desc).includes(q) || norm(it.name_en).includes(q)) {
          seenKeys.add(it.key);
          hits.push({ item: it, section: sec });
        }
      }));

      if (!hits.length) {
        menu.innerHTML = `<div class="empty">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
          <h3>ما في نتائج</h3>
          <p>جرّب كلمة تانية أو تصفّح الأقسام.</p>
        </div>`;
        return;
      }

      menu.innerHTML = `<section class="section">
        <h2 class="section-title">نتائج البحث (${hits.length})</h2>
        <div class="grid">${hits.map((h) => cardHtml(h.item)).join('')}</div>
      </section>`;
      revealCards();
      return;
    }

    menu.innerHTML = state.sections.map((sec) => `
      <section class="section" id="sec-${esc(sec.key)}" data-sec="${esc(sec.key)}">
        <h2 class="section-title">${sec.img ? `<img class="sec-ico" src="${esc(imgUrl(sec.img))}" alt="" loading="lazy">` : ''}<span>${esc(sec.label)}</span></h2>
        <div class="grid">${sec.items.map(cardHtml).join('')}</div>
      </section>`).join('');
    revealCards();
    spy();
  }

  const loadedImgs = new Set();

  function hydrateImages(root) {
    const scope = root || document;
    scope.querySelectorAll('img.lz').forEach((img) => {
      if (img.dataset.hyd) return;
      img.dataset.hyd = '1';
      const show = () => {
        img.classList.add('on');
        loadedImgs.add(img.currentSrc || img.src);
      };
      if (loadedImgs.has(img.currentSrc || img.src) || (img.complete && img.naturalWidth > 0)) {
        show();
        return;
      }
      img.addEventListener('load', show, { once: true });
    });
  }

  function revealCards() {
    hydrateImages();
    const cards = document.querySelectorAll('.card');
    if (!('IntersectionObserver' in window)) {
      cards.forEach((c) => c.classList.add('in'));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add('in');
          io.unobserve(en.target);
        }
      });
    }, { rootMargin: '0px 0px -40px 0px' });
    cards.forEach((c, i) => {
      c.style.transitionDelay = `${Math.min(i, 8) * 30}ms`;
      io.observe(c);
    });
  }

  /* ---------------- render: footer ---------------- */
  function renderFooter() {
    const st = state.data.settings || {};
    const contact = st.contact || {};
    const hours = st.hours || {};
    const branches = st.branches || [];

    const links = [];
    if (contact.instagram) links.push(`<a href="${esc(contact.instagram)}" target="_blank" rel="noopener" aria-label="Instagram">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17" cy="7" r="1" fill="currentColor" stroke="none"/></svg></a>`);
    if (contact.facebook) links.push(`<a href="${esc(contact.facebook)}" target="_blank" rel="noopener" aria-label="Facebook">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 21v-7h2.6l.4-3h-3V9.2c0-.9.3-1.5 1.6-1.5H17V5.1C16.6 5 15.6 5 14.5 5c-2.2 0-3.7 1.3-3.7 3.8V11H8.2v3h2.6v7h2.7z"/></svg></a>`);
    const wa = waNumber();
    if (wa) links.push(`<a href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener" aria-label="WhatsApp">
      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15L2 22l5.2-1.4A10 10 0 1 0 12 2zm0 2a8 8 0 0 1 0 16 8 8 0 0 1-4.1-1.1l-.4-.2-3 .8.8-2.9-.2-.4A8 8 0 0 1 12 4zm-3 4c-.3 0-.6.1-.9.4-.3.3-.8.8-.8 1.9 0 1.1.8 2.2.9 2.4.1.2 1.6 2.5 3.9 3.4 1.9.8 2.3.7 2.7.6.5 0 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.6-.3l-1.4-.7c-.2-.1-.4-.1-.5.1l-.7.9c-.1.2-.3.2-.5.1-.2-.1-1-.4-1.9-1.2-.7-.6-1.2-1.4-1.3-1.6-.1-.2 0-.4.1-.5l.4-.5c.1-.2.2-.3.2-.5 0-.1 0-.3-.1-.4l-.6-1.4c-.2-.4-.3-.4-.5-.4h-.4z"/></svg></a>`);

    $('#footer').innerHTML = `
      ${links.length ? `<div class="social">${links.join('')}</div>` : ''}
      ${hours.open_morning || hours.close_evening
        ? `<div class="hours">يومياً من ${esc(hours.open_morning || '')} حتى ${esc(hours.close_evening || '')}</div>` : ''}
      <div class="branches">
        ${branches.map((b) => `
          <div class="branch">
            <b>${esc(b.name_ar || b.name_en || '')}</b>
            ${(b.phones || []).length
              ? `<div class="phones">${b.phones.map((ph) => `<button class="phone" type="button" data-phone="${esc(ph)}" aria-label="اتصال أو واتساب ${esc(ph)}">${esc(ph)}</button>`).join('')}</div>`
              : ''}
          </div>`).join('')}
      </div>
      <div class="credit"><a href="admin/" id="foot-link-admin">لوحة التحكم</a></div>`;
  }

  /* ---------------- sheets ---------------- */
  let lastFocus = null;

  function openSheet(html, kind) {
    const sheet = $('#sheet');
    const overlay = $('#overlay');
    lastFocus = document.activeElement;
    sheet.className = 'sheet' + (kind ? ' ' + kind : '');
    sheet.innerHTML = html;
    hydrateImages(sheet);
    sheet.hidden = false;
    overlay.hidden = false;
    document.body.classList.add('no-scroll');
    const btn = sheet.querySelector('[data-close]');
    if (btn) btn.focus({ preventScroll: true });
  }

  function closeSheet() {
    const sheet = $('#sheet');
    sheet.hidden = true;
    sheet.innerHTML = '';
    sheet.className = 'sheet';
    $('#overlay').hidden = true;
    document.body.classList.remove('no-scroll');
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }

  function openProduct(key) {
    const rec = state.items.get(key);
    if (!rec) return;
    const it = rec.item;

    openSheet(`
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>${esc(it.name)}</h2>
        <button class="x" type="button" data-close aria-label="إغلاق">&times;</button>
      </div>
      <div class="sheet-body">
        <div class="p-img">${it.img ? `<img class="lz" src="${esc(it.img)}" alt="${esc(it.name)}">` : ''}</div>
        <h3 class="p-name">${esc(it.name)}</h3>
        ${it.desc ? `<p class="p-desc">${esc(it.desc)}</p>` : ''}
        <div class="p-price">${money(it.price)}</div>
        <div class="qty-row">
          <span class="lbl">الكمية</span>
          <div class="stepper" data-stepper>
            <button type="button" class="plus" data-step="1" aria-label="زيادة">+</button>
            <span data-qty>1</span>
            <button type="button" data-step="-1" aria-label="إنقاص">−</button>
          </div>
        </div>
      </div>
      <div class="sheet-foot">
        <button class="btn" type="button" data-add>أضف للسلة • ${money(it.price)}</button>
      </div>`, 'prod');

    const sheet = $('#sheet');
    const qtyEl = sheet.querySelector('[data-qty]');
    const priceEl = sheet.querySelector('[data-add]');

    sheet.querySelector('[data-stepper]').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-step]');
      if (!btn) return;
      const next = Math.max(1, Math.min(99, Number(qtyEl.textContent) + Number(btn.dataset.step)));
      qtyEl.textContent = next;
      priceEl.innerHTML = `أضف للسلة • ${money((it.price || 0) * next)}`;
    });

    sheet.querySelector('[data-add]').addEventListener('click', () => {
      addToCart(key, Number(qtyEl.textContent));
      closeSheet();
    });
  }

  function openPhoneSheet(phone) {
    const intl = intlPhone(phone);
    const pretty = esc(phone);
    openSheet(`
      <div class="sheet-grab"></div>
      <div class="sheet-head"><h2>اتصال أو واتساب</h2><button class="x" type="button" data-close aria-label="إغلاق">✕</button></div>
      <div class="sheet-body">
        <div class="phone-big" dir="ltr">${pretty}</div>
        <div class="phone-actions">
          <a class="phone-act call" href="tel:+${esc(intl)}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6.5 3.5h2.2l1.6 4-2 1.4a11 11 0 0 0 5.3 5.3l1.4-2 4 1.6v2.2a2.5 2.5 0 0 1-2.7 2.5A15.5 15.5 0 0 1 4 6.2 2.5 2.5 0 0 1 6.5 3.5z"/></svg>
            <span>اتصال</span>
          </a>
          <a class="phone-act wa" href="https://wa.me/${esc(intl)}" target="_blank" rel="noopener">
            <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15L2 22l5.2-1.4A10 10 0 1 0 12 2zm0 2a8 8 0 0 1 0 16 8 8 0 0 1-4.1-1.1l-.4-.2-3 .8.8-2.9-.2-.4A8 8 0 0 1 12 4z"/></svg>
            <span>واتساب</span>
          </a>
        </div>
        <button class="phone-copy" type="button" data-copy="${esc(phone)}">نسخ الرقم</button>
      </div>`);
  }

  function renderCartSheet() {
    const sheet = $('#sheet');
    if (sheet.hidden || !sheet.classList.contains('cart')) return;

    const entries = Object.entries(state.cart);
    const body = sheet.querySelector('.sheet-body');
    if (!entries.length) {
      sheet.querySelector('.sheet-foot').innerHTML = `<button class="btn ghost" type="button" data-close>إغلاق</button>`;
      body.innerHTML = `<div class="empty"><h3>السلة فاضية</h3><p>ضيف أصناف من المنيو وبعدها ابعت طلبك.</p></div>`;
      return;
    }
    body.innerHTML = cartItemsHtml() + orderFormHtml();
    bindOrderForm();
    sheet.querySelector('.sheet-foot').innerHTML = `
      <button class="btn ghost" type="button" data-close>متابعة التسوق</button>
      <button class="btn wa" type="button" data-send>إرسال الطلب</button>`;
    sheet.querySelector('[data-send]').addEventListener('click', submitOrder);
  }

  function cartItemsHtml() {
    return Object.entries(state.cart).map(([key, q]) => {
      const rec = state.items.get(key);
      if (!rec) return '';
      const it = rec.item;
      return `
        <div class="cart-item">
          ${it.img ? `<img src="${esc(it.img)}" alt="">` : ''}
          <div class="ci-main">
            <div class="ci-name">${esc(it.name)}</div>
            <div class="ci-row">
              <span class="ci-price">${money((it.price || 0) * q)}</span>
              <div class="stepper">
                <button type="button" class="plus" data-cact="inc" data-key="${esc(key)}" aria-label="زيادة">+</button>
                <span>${q}</span>
                <button type="button" data-cact="dec" data-key="${esc(key)}" aria-label="إنقاص">−</button>
              </div>
            </div>
          </div>
          <button class="ci-del" type="button" data-cact="del" data-key="${esc(key)}">حذف</button>
        </div>`;
    }).join('') + `<div class="total"><span>المجموع</span><b>${money(cartTotal())}</b></div>`;
  }

  function orderFormHtml() {
    const st = state.data.settings || {};
    const branches = (st.branches || []).filter((b) => b.name_ar || b.name_en);
    const only = branches.length === 1 ? (branches[0].name_ar || branches[0].name_en) : '';
    const branchOptions = [
      only ? '' : '<option value="" selected disabled>اختر الفرع…</option>',
      ...branches.map((b) => {
        const name = b.name_ar || b.name_en || '';
        const ph = b.order_phone || (b.phones || [])[0] || '';
        return `<option value="${esc(name)}" data-phone="${esc(ph)}"${name === only ? ' selected' : ''}>${esc(name)}${ph ? ' — ' + esc(ph) : ''}</option>`;
      })
    ].join('');

    return `
      <div style="height:1px;background:var(--line);margin:16px 0 18px"></div>
      <h3 style="margin:0 0 12px;font-size:1rem;font-weight:700">بيانات الطلب</h3>
      <div class="field">
        <label for="oName">الاسم</label>
        <input class="input" id="oName" type="text" autocomplete="name" placeholder="اسمك الكريم">
      </div>
      <div class="field">
        <label for="oPhone">رقم الهاتف</label>
        <input class="input" id="oPhone" type="tel" inputmode="tel" autocomplete="tel" placeholder="09xxxxxxxx" dir="ltr">
      </div>
      <div class="field">
        <span class="lbl">طريقة الاستلام</span>
        <div class="seg">
          <label><input type="radio" name="oMode" value="delivery" checked><span>توصيل</span></label>
          <label><input type="radio" name="oMode" value="pickup"><span>استلام من الفرع</span></label>
        </div>
      </div>
      ${branches.length ? `<div class="field" data-branch>
        <label for="oBranch">الفرع <span class="req">*</span></label>
        <select class="select" id="oBranch" required>${branchOptions}</select>
      </div>` : ''}
      <div class="field" data-addr>
        <label for="oAddr">العنوان</label>
        <input class="input" id="oAddr" type="text" placeholder="المنطقة، الشارع، علامة مميزة">
      </div>
      <div class="field">
        <label for="oNote">ملاحظات (اختياري)</label>
        <textarea class="textarea" id="oNote" placeholder="أي طلبات خاصة..."></textarea>
      </div>
      <p class="hint">${branches.length
        ? 'الطلب بينرسل ع واتساب الفرع يلي بتختاره — لازم تختار الفرع أول شي.'
        : 'الطلب بينرسل ع واتساب المطعم مباشرة.'}</p>`;
  }

  function bindOrderForm() {
    const sheet = $('#sheet');
    const modes = sheet.querySelectorAll('input[name="oMode"]');
    const addr = sheet.querySelector('[data-addr]');
    const branch = sheet.querySelector('[data-branch]');
    const sync = () => {
      const mode = sheet.querySelector('input[name="oMode"]:checked').value;
      addr.hidden = mode !== 'delivery';
      if (branch) branch.hidden = false;
    };
    modes.forEach((m) => m.addEventListener('change', sync));
    sync();
  }

  function openCart() {
    openSheet(`
      <div class="sheet-grab"></div>
      <div class="sheet-head">
        <h2>السلة</h2>
        <button class="x" type="button" data-close aria-label="إغلاق">&times;</button>
      </div>
      <div class="sheet-body"></div>
      <div class="sheet-foot"></div>`, 'cart');
    renderCartSheet();
  }

  function submitOrder() {
    const sheet = $('#sheet');
    const name = (sheet.querySelector('#oName').value || '').trim();
    const phone = (sheet.querySelector('#oPhone').value || '').replace(/[^\d+]/g, '');
    const mode = sheet.querySelector('input[name="oMode"]:checked').value;
    const branchSel = sheet.querySelector('#oBranch');
    const branch = (branchSel && branchSel.value) || '';
    const branchPhone = (branchSel && branchSel.selectedOptions[0] && branchSel.selectedOptions[0].dataset.phone) || '';
    const addr = (sheet.querySelector('#oAddr') || {}).value || '';
    const note = (sheet.querySelector('#oNote').value || '').trim();

    if (name.length < 2) return toast('اكتب اسمك أول شي', true);
    if (phone.replace(/\D/g, '').length < 9) return toast('رقم الهاتف غير صحيح', true);
    const hasBranches = ((state.data.settings || {}).branches || []).some((b) => b.name_ar || b.name_en);
    if (hasBranches && !branch) {
      if (branchSel) branchSel.focus({ preventScroll: false });
      return toast('اختر الفرع أول شي', true);
    }
    if (mode === 'delivery' && addr.trim().length < 5) return toast('اكتب عنوان التوصيل', true);

    const lines = Object.entries(state.cart).map(([key, q]) => {
      const it = state.items.get(key).item;
      return `• ${q} × ${it.name} — ${fmt((it.price || 0) * q)} ل.س`;
    });

    const text = [
      'طلب جديد — مأكولات أطيب فادي',
      '———————————',
      ...lines,
      '———————————',
      `المجموع: ${fmt(cartTotal())} ل.س`,
      '',
      `الاسم: ${name}`,
      `الهاتف: ${phone}`,
      `الاستلام: ${mode === 'delivery' ? 'توصيل' : 'استلام من الفرع'}`,
      branch ? `الفرع: ${branch}` : '',
      mode === 'delivery' ? `العنوان: ${addr.trim()}` : '',
      note ? `ملاحظات: ${note}` : '',
      '',
      `الوقت: ${new Date().toLocaleString('ar-SY', { hour12: true })}`
    ].filter((l) => l !== '').join('\n');

    const num = branchPhone ? intlPhone(branchPhone) : waNumber();
    if (!num) return toast('رقم واتساب غير متوفر', true);
    window.open(`https://wa.me/${num}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    toast(branch ? 'تم تجهيز طلبك على واتساب ' + branch : 'تم تجهيز طلبك على واتساب');
  }

  /* ---------------- toast ---------------- */
  let toastTimer = null;
  function toast(msg, isError) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.toggle('err', !!isError);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  /* ---------------- scroll / spy ---------------- */
  function scrollToSection(key) {
    const el = document.getElementById('sec-' + key);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function setActiveChip(key) {
    if (state.active === key) return;
    state.active = key;
    document.querySelectorAll('.chip').forEach((c) => {
      const on = c.dataset.cat === key;
      c.classList.toggle('on', on);
      if (on && c.scrollIntoView) {
        const track = $('#cats');
        const left = c.offsetLeft - track.clientWidth / 2 + c.clientWidth / 2;
        track.scrollTo({ left, behavior: 'smooth' });
      }
    });
  }

  function spy() {
    if (!('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (visible) setActiveChip(visible.target.dataset.sec);
    }, { rootMargin: '-150px 0px -55% 0px', threshold: 0 });
    document.querySelectorAll('.section[data-sec]').forEach((s) => io.observe(s));
  }

  /* ---------------- events ---------------- */
  function bind() {
    $('#menu').addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el) return;
      const key = el.dataset.key;
      const act = el.dataset.act;
      if (act === 'open') openProduct(key);
      else if (act === 'add') addToCart(key, 1);
      else if (act === 'inc') setQty(key, (state.cart[key] || 0) + 1);
      else if (act === 'dec') setQty(key, (state.cart[key] || 0) - 1);
    });

    $('#footer').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-phone]');
      if (btn) openPhoneSheet(btn.dataset.phone);
    });

    /* الشعار: ضغطة = رجوع لأول المينيو، ضغطتان متتاليتان = لوحة التحكم */
    let brandTapTimer = null;
    const brand = document.querySelector('.brand');
    if (brand) brand.addEventListener('click', (e) => {
      e.preventDefault();
      if (brandTapTimer) {
        clearTimeout(brandTapTimer);
        brandTapTimer = null;
        location.href = 'admin/';
      } else {
        brandTapTimer = setTimeout(() => {
          brandTapTimer = null;
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }, 280);
      }
    });
    $('#cats').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (chip) {
        setActiveChip(chip.dataset.cat);
        scrollToSection(chip.dataset.cat);
      }
    });

    $('#sheet').addEventListener('click', (e) => {
      const copy = e.target.closest('[data-copy]');
      if (copy) {
        const txt = copy.dataset.copy;
        const done = () => toast('تم نسخ الرقم');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(done).catch(() => toast('تعذّر النسخ', true));
        } else {
          const ta = document.createElement('textarea');
          ta.value = txt; document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); done(); } catch (_) { toast('تعذّر النسخ', true); }
          ta.remove();
        }
        return;
      }
      if (e.target.closest('[data-close]')) return closeSheet();
      const act = e.target.closest('[data-cact]');
      if (!act) return;
      const key = act.dataset.key;
      if (act.dataset.cact === 'inc') setQty(key, (state.cart[key] || 0) + 1);
      else if (act.dataset.cact === 'dec') setQty(key, (state.cart[key] || 0) - 1);
      else if (act.dataset.cact === 'del') setQty(key, 0);
    });

    $('#overlay').addEventListener('click', closeSheet);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet();
    });

    $('#cartBtn').addEventListener('click', openCart);
    $('#fab').addEventListener('click', openCart);

    const search = $('#search');
    let t = null;
    search.addEventListener('input', () => {
      $('#searchClear').hidden = !search.value;
      clearTimeout(t);
      t = setTimeout(() => {
        state.q = search.value;
        renderMenu();
      }, 120);
    });
    $('#searchClear').addEventListener('click', () => {
      search.value = '';
      state.q = '';
      $('#searchClear').hidden = true;
      renderMenu();
      search.focus();
    });
  }

  /* ---------------- boot ---------------- */
  /* ---------------- تحديث حيّ: يلتقط تعديلات لوحة التحكم بدون تدخّل الزبون ---------------- */
  const LIVE_MS = 60000;

  function dataTs() {
    return Number((state.data && state.data.settings && state.data.settings.updated_ts) || 0);
  }

  function userBusy() {
    if (document.hidden) return true;
    const sheet = $('#sheet');
    if (sheet && !sheet.hidden) return true;
    const search = $('#search');
    if (search && document.activeElement === search && search.value.trim()) return true;
    return false;
  }

  async function liveRefresh() {
    if (userBusy()) return;
    let data;
    try {
      const res = await fetch(`menu-data.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      data = await res.json();
    } catch (err) {
      return;
    }
    const ts = Number((data.settings && data.settings.updated_ts) || 0);
    if (!ts || ts === dataTs()) return;

    const y = window.scrollY;
    const active = state.active;
    state.data = data;
    buildModel();
    loadCart();
    renderBanner();
    renderCats();
    renderMenu();
    renderFooter();
    syncChrome();
    state.active = active;
    window.scrollTo(0, y);
    toast('تم تحديث المنيو');
  }

  setInterval(liveRefresh, LIVE_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) liveRefresh();
  });

  async function boot() {
    try {
      const res = await fetch(`menu-data.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      state.data = await res.json();
    } catch (err) {
      $('#menu').innerHTML = `<div class="empty"><h3>تعذّر تحميل المنيو</h3><p>جرّب تحديث الصفحة.</p></div>`;
      document.body.classList.remove('is-loading');
      return;
    }

    buildModel();
    loadCart();
    renderBanner();
    renderCats();
    renderMenu();
    renderFooter();
    syncChrome();
    bind();
    document.body.classList.remove('is-loading');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
