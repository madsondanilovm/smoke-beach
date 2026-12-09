/* =========================================================
   SESSION BEACH — app principal (cardápio, carrinho, rotas)
   ========================================================= */
(function () {
  'use strict';

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const BRL = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const SB = (window.SB = {
    $, $$, BRL, esc,
    store: { settings: {}, categories: [], products: [], flavors: [] },
    adminToken: localStorage.getItem('sb_admin') || '',
    isAdmin: false,
    listeners: { store: [], admin: [] }
  });

  /* ---------------- API ---------------- */
  SB.api = async function (path, opts = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (SB.adminToken) headers.Authorization = 'Bearer ' + SB.adminToken;
    const r = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let data = {};
    try { data = await r.json(); } catch {}
    if (!r.ok) {
      if (r.status === 401 && path.startsWith('/api/admin/') && path !== '/api/admin/login') SB.setAdmin('');
      throw new Error(data.error || 'Erro ' + r.status);
    }
    return data;
  };

  /* ---------------- Botão "voltar" do celular fecha janelas ---------------- */
  let ignorePop = false;
  function pushSheet() { try { if (!history.state || !history.state.sheet) history.pushState({ sheet: 1 }, ''); } catch {} }
  function popSheet() { try { if (history.state && history.state.sheet) { ignorePop = true; history.back(); } } catch {} }

  /* ---------------- Toast / Modal ---------------- */
  SB.toast = function (msg, type = '') {
    const t = document.createElement('div');
    t.className = 'toast ' + type;
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; }, 2600);
    setTimeout(() => t.remove(), 3000);
  };
  SB.openModal = function (html, onMount) {
    const bg = $('#modalBg');
    $('#modal').innerHTML = html;
    if (bg.classList.contains('hidden') && window.matchMedia('(max-width: 760px)').matches && typeof pushSheet === 'function') pushSheet();
    bg.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    $$('[data-close]', bg).forEach((b) => b.addEventListener('click', SB.closeModal));
    if (onMount) onMount($('#modal'));
  };
  SB.closeModal = function (raw) {
    if ($('#modalBg').classList.contains('hidden')) return;
    if (raw !== true) popSheet();
    $('#modalBg').classList.add('hidden');
    $('#modal').innerHTML = '';
    if (!$('#drawer').classList.contains('open')) document.body.style.overflow = '';
  };
  $('#modalBg').addEventListener('mousedown', (e) => { if (e.target.id === 'modalBg') SB.closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { SB.closeModal(); closeDrawer(); } });

  SB.confirm = function (text, okLabel = 'Confirmar', danger = true) {
    return new Promise((resolve) => {
      SB.openModal(`
        <div class="modal-body" style="padding-top:26px;text-align:center"><h3>${esc(text)}</h3></div>
        <div class="modal-foot"><button class="btn btn-ghost grow" data-no>Cancelar</button><button class="btn ${danger ? 'btn-danger' : 'btn-yellow'} grow" data-yes>${esc(okLabel)}</button></div>`,
      (m) => {
        $('[data-no]', m).onclick = () => { SB.closeModal(); resolve(false); };
        $('[data-yes]', m).onclick = () => { SB.closeModal(); resolve(true); };
      });
    });
  };

  /* ---------------- Ilustração do copão ---------------- */
  let cupN = 0;
  SB.cupSVG = function (color = '#ffd23f', ice = '#bfefff') {
    const id = 'cg' + (++cupN);
    return `<svg class="cup" viewBox="0 0 120 160" aria-hidden="true">
      <defs>
        <linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".95"/><stop offset="1" stop-color="${color}" stop-opacity=".6"/></linearGradient>
        <clipPath id="${id}c"><path d="M18 34 L102 34 L92 152 L28 152 Z"/></clipPath>
      </defs>
      <rect x="64" y="2" width="7" height="70" rx="3" transform="rotate(14 67 37)" fill="#ff3d7f"/>
      <rect x="64" y="2" width="7" height="12" rx="3" transform="rotate(14 67 37)" fill="#fff" opacity=".8"/>
      <g clip-path="url(#${id}c)">
        <rect x="0" y="52" width="120" height="110" fill="url(#${id})"/>
        <path d="M0 54 Q 30 46 60 54 T 120 54 V 60 H 0 Z" fill="#fff" opacity=".35"/>
        <g fill="${ice}" stroke="#fff" stroke-opacity=".7" stroke-width="2">
          <rect x="26" y="44" width="22" height="22" rx="4" transform="rotate(-12 37 55)" opacity=".85"/>
          <rect x="56" y="40" width="22" height="22" rx="4" transform="rotate(16 67 51)" opacity=".85"/>
          <rect x="40" y="70" width="20" height="20" rx="4" transform="rotate(24 50 80)" opacity=".7"/>
          <rect x="66" y="78" width="19" height="19" rx="4" transform="rotate(-18 75 87)" opacity=".7"/>
          <rect x="30" y="102" width="18" height="18" rx="4" transform="rotate(8 39 111)" opacity=".55"/>
          <rect x="60" y="112" width="18" height="18" rx="4" transform="rotate(-10 69 121)" opacity=".55"/>
        </g>
        <circle cx="45" cy="135" r="2.5" fill="#fff" opacity=".6"/><circle cx="72" cy="128" r="2" fill="#fff" opacity=".6"/><circle cx="58" cy="100" r="1.8" fill="#fff" opacity=".6"/>
      </g>
      <path d="M18 34 L102 34 L92 152 L28 152 Z" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="3" stroke-linejoin="round"/>
      <rect x="13" y="28" width="94" height="9" rx="4" fill="#fff" opacity=".9"/>
      <path d="M26 44 L34 146" stroke="#fff" stroke-opacity=".35" stroke-width="5" stroke-linecap="round"/>
    </svg>`;
  };

  /* ---------------- Loja / settings ---------------- */
  function wppLink(text) {
    const n = SB.store.settings.whatsapp || '';
    return 'https://wa.me/' + n + (text ? '?text=' + encodeURIComponent(text) : '');
  }
  SB.wppLink = wppLink;

  function applySettings() {
    const s = SB.store.settings;
    document.title = `${s.storeName || 'Smoke'} • Adega & Copão`;
    $('#heroSlogan').textContent = s.slogan || '';
    $('#footerSlogan').textContent = s.slogan || '';
    const hello = wppLink(`Olá, ${s.storeName || 'Smoke'}! 💨`);
    ['#heroWpp', '#wppFloat', '#cWpp', '#fWpp'].forEach((sel) => { $(sel).href = hello; });
    $('#cPhone').textContent = s.phoneDisplay || s.whatsapp || '';
    $('#fPhone').textContent = s.phoneDisplay || '';
    const addr = [s.address, s.neighborhood].filter(Boolean).join(' — ');
    $('#cAddress').textContent = addr;
    $('#cCity').textContent = s.city || '';
    $('#fAddress').textContent = [addr, s.city].filter(Boolean).join(', ');
    $('#cHours').textContent = s.hours || '';
    const q = encodeURIComponent(s.mapsQuery || [s.address, s.neighborhood, s.city].filter(Boolean).join(', '));
    $('#cMapLink').href = 'https://www.google.com/maps/search/?api=1&query=' + q;
    const mf = $('#mapFrame');
    const src = 'https://maps.google.com/maps?q=' + q + '&z=16&output=embed';
    if (mf.dataset.src !== src) { mf.dataset.src = src; if (location.hash === '#contato') mf.src = src; }
    if (s.instagram) {
      $('#cInsta').href = $('#fInsta').href = 'https://instagram.com/' + s.instagram;
      $('#cInstaTxt').textContent = '@' + s.instagram;
      $('#fInsta').textContent = '📸 @' + s.instagram;
      $('#cInsta').classList.remove('hidden'); $('#fInsta').classList.remove('hidden');
    } else { $('#cInsta').classList.add('hidden'); $('#fInsta').classList.add('hidden'); }
    $('#aboutText').innerHTML = String(s.about || '').split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
    if (window.SBMusic) window.SBMusic.setEnabled(s.musicOn !== false);
    const ob = $('#openBadge');
    ob.textContent = s.isOpen ? '● Aberto' + (s.openText && /até/.test(s.openText) ? ' • ' + s.openText.replace('Aberto ', '') : ' agora') : '● Fechado' + (s.openText && /Abre/.test(s.openText) ? ' • ' + s.openText.replace('Abre hoje ', 'abre ') : '');
    ob.classList.toggle('closed', !s.isOpen);
    const items = [s.announcement, '🧊 Gelo de sabor', s.isOpen ? `🟢 Estamos abertos — peça já! (${(s.openText || 'aberto agora').toLowerCase()})` : `🔴 Estamos fechados — ${(s.openText || 'volte mais tarde').toLowerCase()}`, '🕓 Seg a qui 16h às 02h • Sex a dom 16h às 03h30', '🥤 Copão bem servido', '📲 Pedido direto no WhatsApp', '🔞 Venda proibida para menores de 18 anos'].filter(Boolean);
    const html = items.map((t) => `<span>${esc(t)}</span>`).join('');
    $('#tickerTrack').innerHTML = html + html;
  }

  /* ---------------- Cardápio ---------------- */
  let activeCat = 'Todos';
  let query = '';

  function effPrice(p) { return p.promoPrice != null && p.promoPrice < p.price ? p.promoPrice : p.price; }
  SB.effPrice = effPrice;

  function productCard(p) {
    const out = !p.active || p.stock <= 0;
    const promo = p.promoPrice != null && p.promoPrice < p.price;
    const media = p.image ? `<img class="photo" src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" onerror="this.remove()">` : SB.cupSVG(p.color);
    const tag = !p.active ? '<span class="tag out">Indisponível</span>' : p.stock <= 0 ? '<span class="tag out">Esgotado</span>' : promo ? '<span class="tag promo">Promo</span>' : p.featured ? '<span class="tag">🔥 Top</span>' : '';
    const admin = SB.isAdmin ? `
      <div class="card-admin">
        <button data-act="edit" title="Editar">✏️</button>
        <span class="grow">Estoque</span>
        <button data-act="minus">−</button><b>${p.stock}</b><button data-act="plus">+</button>
        <button data-act="toggle" title="${p.active ? 'Desativar' : 'Ativar'}">${p.active ? '👁️' : '🚫'}</button>
      </div>` : '';
    return `
      <article class="card ${out ? 'off' : ''}" data-id="${esc(p.id)}" style="--c:${esc(p.color || '#ffd23f')}">
        <div class="card-media">${media}<span class="card-emoji">${esc(p.emoji || '')}</span>${tag}</div>
        <div class="card-body">
          <h3>${esc(p.name)}</h3>
          <p>${esc(p.description || '')}</p>
          ${p.needsIce ? '<span class="ice-note">🧊 Escolha o gelo de sabor</span>' : ''}
          ${p.active && p.stock > 0 && p.stock <= 5 ? `<span class="stock-low">⚠️ Últimas ${p.stock} unidades</span>` : ''}
          <div class="card-foot">
            <span class="price">${promo ? `<s>${BRL(p.price)}</s>` : ''}${BRL(effPrice(p))}</span>
            <button class="add-btn" data-act="add" ${out || !SB.store.settings.isOpen ? 'disabled' : ''}>${out ? 'Esgotado' : SB.store.settings.isOpen ? '+ Adicionar' : 'Fechado'}</button>
          </div>
        </div>
        ${admin}
      </article>`;
  }

  function visibleProducts() {
    return SB.store.products.filter((p) => SB.isAdmin || p.active);
  }

  function renderFeatured() {
    let list = visibleProducts().filter((p) => p.featured && p.active);
    if (list.length < 4) list = list.concat(visibleProducts().filter((p) => !list.includes(p) && p.active)).slice(0, 4);
    $('#featuredGrid').innerHTML = list.slice(0, 8).map(productCard).join('') || '<p class="empty">Em breve novidades 💨</p>';
  }

  function renderCats() {
    const cats = ['Todos', ...SB.store.categories.filter((c) => visibleProducts().some((p) => p.category === c))];
    if (!cats.includes(activeCat)) activeCat = 'Todos';
    $('#cats').innerHTML = cats.map((c) => `<button class="${c === activeCat ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  }

  function renderMenu() {
    renderCats();
    const q = query.trim().toLowerCase();
    let html = '';
    for (const c of SB.store.categories) {
      if (activeCat !== 'Todos' && c !== activeCat) continue;
      const list = visibleProducts().filter((p) => p.category === c && (!q || (p.name + ' ' + p.description).toLowerCase().includes(q)));
      if (!list.length) continue;
      html += `<section class="menu-cat"><h2>${esc(c)}</h2><div class="grid products">${list.map(productCard).join('')}</div></section>`;
    }
    $('#menuList').innerHTML = html || '<div class="empty">Nenhuma bebida encontrada 💨</div>';
    $('#flavorChips').innerHTML = SB.store.flavors.map((f) => `<span class="fchip ${f.active && f.stock > 0 ? '' : 'off'}" style="--fc:${esc(f.color)}"><i></i>${esc(f.name)}${f.price > 0 ? ` <small class="muted">+${BRL(f.price)}</small>` : ''}</span>`).join('');
    $('#menuAdminBar').classList.toggle('hidden', !SB.isAdmin);
  }

  // 💎 modo manutenção (ligado pelo dono): clientes veem a tela de aviso; a equipe continua usando o site
  function maintenanceScreen() {
    const mt = SB.store.settings && SB.store.settings.maintenance;
    let el = $('#mxMaint');
    if (mt && mt.on && !SB.isTeam && location.hash !== '#admin') {
      if (!el) { el = document.createElement('div'); el.id = 'mxMaint'; el.className = 'mx-maint'; document.body.appendChild(el); }
      el.innerHTML = `<div><img src="/img/logo-smoke.webp" alt="" /><h2>🛠️ Em manutenção</h2><p>${esc(mt.text || '')}</p><a href="#admin" class="muted small">🔐 Sou da equipe</a></div>`;
    } else if (el) el.remove();
  }

  window.addEventListener('hashchange', maintenanceScreen);
  SB.renderAll = function () {
    maintenanceScreen();
    applySettings();
    renderFeatured();
    renderMenu();
    renderCart();
    SB.listeners.store.forEach((fn) => fn());
  };

  $('#cats').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    activeCat = b.dataset.cat; renderMenu();
  });
  $('#search').addEventListener('input', (e) => { query = e.target.value; renderMenu(); });

  // Cliques nos cards (adicionar / ações admin)
  document.addEventListener('click', async (e) => {
    let btn = e.target.closest('[data-act]');
    if (!btn) {
      const c = e.target.closest('.card');
      if (!c || e.target.closest('.card-admin, a')) return;
      btn = c.querySelector('[data-act="add"]');
      if (!btn || btn.disabled) return;
    }
    const card = btn.closest('.card'); if (!card) return;
    const p = SB.store.products.find((x) => x.id === card.dataset.id); if (!p) return;
    const act = btn.dataset.act;
    if (act === 'add') return openProduct(p);
    if (!SB.isAdmin) return;
    if (act === 'edit') return SB.editProduct && SB.editProduct(p);
    try {
      if (act === 'plus' || act === 'minus') {
        const stock = Math.max(0, p.stock + (act === 'plus' ? 1 : -1));
        await SB.updateProduct(p.id, { stock });
      }
      if (act === 'toggle') { await SB.updateProduct(p.id, { active: !p.active }); SB.toast(p.active ? 'Produto ativado' : 'Produto desativado', 'ok'); }
    } catch (err) { SB.toast(err.message, 'bad'); }
  });

  SB.updateProduct = async function (id, patch) {
    const r = await SB.api('/api/admin/products/' + id, { method: 'PUT', body: patch });
    const i = SB.store.products.findIndex((x) => x.id === id);
    if (i >= 0) SB.store.products[i] = r.product;
    SB.renderAll();
    return r.product;
  };

  /* ---------------- Modal do produto (escolher gelo) ---------------- */
  function openProduct(p) {
    if (!SB.store.settings.isOpen) return SB.toast(`Estamos fechados 🌙 ${SB.store.settings.openText || ''}`, 'bad');
    const flavors = SB.store.flavors;
    let qty = 1;
    let flavorId = '';
    const iceHtml = p.needsIce ? `
      <h4>🧊 Escolha o gelo de sabor</h4>
      <div class="ice-grid">
        <label class="ice-opt sel" data-f=""><input type="radio" name="ice" value="" checked><i style="--fc:#dff6ff"></i><span>Gelo comum<small>sem sabor</small></span></label>
        ${flavors.map((f) => {
          const dis = !f.active || f.stock <= 0;
          return `<label class="ice-opt ${dis ? 'dis' : ''}" data-f="${esc(f.id)}"><input type="radio" name="ice" value="${esc(f.id)}" ${dis ? 'disabled' : ''}><i style="--fc:${esc(f.color)}"></i><span>${esc(f.name)}<small>${dis ? 'esgotado' : f.price > 0 ? '+ ' + BRL(f.price) : 'grátis'}</small></span></label>`;
        }).join('')}
      </div>` : '';
    const groups = p.options || [];
    const opts = groups.map(() => 0);
    const optHtml = groups.map((g, gi) => `
      <h4>${/copo|tamanho/i.test(g.name) ? '🥤' : '✨'} ${esc(g.name)}</h4>
      <div class="opt-grid">${g.choices.map((c, ci) => `<button type="button" class="opt-btn ${ci === 0 ? 'sel' : ''}" data-g="${gi}" data-c="${ci}"><b>${esc(c.label)}</b><small>${c.price > 0 ? '+ ' + BRL(c.price) : 'incluso'}</small></button>`).join('')}</div>`).join('');
    SB.openModal(`
      <div class="modal-head" style="--c:${esc(p.color)}">
        <button class="x" data-close aria-label="Fechar">✕</button>
        <div id="mCup">${p.image ? `<img src="${esc(p.image)}" alt="" style="max-height:150px;margin:0 auto 8px;border-radius:14px">` : SB.cupSVG(p.color)}</div>
        <h3>${esc(p.name)}</h3>
        <p>${esc(p.description || '')}</p>
      </div>
      <div class="modal-body">
        ${optHtml}
        ${iceHtml}
        <h4>📝 Observação</h4>
        <input id="mNote" maxlength="120" placeholder="Ex: pouco energético, com limão..." />
      </div>
      <div class="modal-foot">
        <div class="qty"><button data-q="-1">−</button><span id="mQty">1</span><button data-q="1">+</button></div>
        <button class="btn btn-yellow grow" id="mAdd">Adicionar • <span id="mTotal"></span></button>
      </div>`, (m) => {
      const upd = () => {
        const f = flavors.find((x) => x.id === flavorId);
        $('#mQty', m).textContent = qty;
        const extra = groups.reduce((a, g, gi) => a + ((g.choices[opts[gi]] || {}).price || 0), 0);
        $('#mTotal', m).textContent = BRL((effPrice(p) + (f ? f.price : 0) + extra) * qty);
        if (!p.image) $('#mCup', m).innerHTML = SB.cupSVG(p.color, f ? f.color : '#bfefff');
      };
      $$('.ice-opt', m).forEach((l) => l.addEventListener('click', () => {
        if (l.classList.contains('dis')) return;
        $$('.ice-opt', m).forEach((x) => x.classList.remove('sel'));
        l.classList.add('sel'); flavorId = l.dataset.f; upd();
      }));
      $$('.opt-btn', m).forEach((b) => b.addEventListener('click', () => {
        const gi = +b.dataset.g; opts[gi] = +b.dataset.c;
        $$(`.opt-btn[data-g="${gi}"]`, m).forEach((x) => x.classList.toggle('sel', x === b)); upd();
      }));
      $$('[data-q]', m).forEach((b) => b.addEventListener('click', () => {
        qty = Math.min(Math.max(1, qty + Number(b.dataset.q)), Math.min(50, p.stock));
        upd();
      }));
      $('#mAdd', m).addEventListener('click', () => {
        addToCart(p, flavorId, qty, $('#mNote', m).value.trim(), opts);
        SB.closeModal();
      });
      upd();
    });
  }

  /* ---------------- Carrinho ---------------- */
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem('smk_cart') || '[]'); } catch { cart = []; }
  let mode = 'entrega';
  const saveCart = () => localStorage.setItem('smk_cart', JSON.stringify(cart));

  function addToCart(p, flavorId, qty, note, opts) {
    opts = Array.isArray(opts) ? opts : [];
    const key = p.id + '|' + (flavorId || '') + '|' + opts.join('.') + '|' + note;
    const ex = cart.find((i) => i.key === key);
    if (ex) ex.qty += qty; else cart.push({ key, productId: p.id, flavorId: flavorId || '', opts, qty, note });
    saveCart(); renderCart();
    [$('#cartBtn'), $('#tabCart')].forEach((cb) => { cb.classList.remove('bump'); void cb.offsetWidth; cb.classList.add('bump'); });
    try { if (navigator.vibrate) navigator.vibrate(18); } catch {}
    SB.toast(`🥤 ${p.name} adicionado!`, 'ok');
  }

  function cartLines() {
    return cart.map((i) => {
      const p = SB.store.products.find((x) => x.id === i.productId);
      const f = SB.store.flavors.find((x) => x.id === i.flavorId);
      if (!p) return null;
      const chosen = (p.options || []).map((g, gi) => g.choices[(i.opts || [])[gi] || 0] || g.choices[0]).filter(Boolean);
      const unit = effPrice(p) + (f ? f.price : 0) + chosen.reduce((a, c) => a + (c.price || 0), 0);
      return { ...i, p, f, chosen, unit, total: unit * i.qty };
    }).filter(Boolean);
  }

  function renderCart() {
    // remove itens que sumiram do cardápio
    const before = cart.length;
    cart = cart.filter((i) => SB.store.products.some((p) => p.id === i.productId));
    if (cart.length !== before) saveCart();
    const lines = cartLines();
    const count = lines.reduce((a, l) => a + l.qty, 0);
    $('#cartCount').textContent = count;
    const tc = $('#tabCartCount'); tc.textContent = count; tc.classList.toggle('zero', !count);
    if (!lines.length) {
      $('#cartItems').innerHTML = `<div class="cart-empty"><div>🥤</div><p>Seu carrinho está vazio.<br>Bora escolher um copão?</p><a href="#cardapio" data-link class="btn btn-yellow" id="goMenu">Ver bebidas</a></div>`;
      $('#checkoutForm').classList.add('hidden');
      $('#totals').innerHTML = '';
      $('#sendOrder').disabled = true;
      return;
    }
    $('#cartItems').innerHTML = lines.map((l) => `
      <div class="ci" data-key="${esc(l.key)}">
        <div class="ci-ic" style="--c:${esc(l.p.color)}">${esc(l.p.emoji || '🥤')}</div>
        <div>
          <div class="ci-name">${esc(l.p.name)}</div>
          ${l.chosen.length ? `<div class="ci-sub">${l.chosen.map((c) => esc(c.label)).join(' • ')}</div>` : ''}
          ${l.p.needsIce ? `<div class="ci-sub">🧊 ${esc(l.f ? l.f.name : 'Gelo comum')}</div>` : ''}
          ${l.note ? `<div class="ci-note">📝 ${esc(l.note)}</div>` : ''}
        </div>
        <div class="ci-right">
          <b>${BRL(l.total)}</b>
          <div class="qty"><button data-cq="-1">−</button><span>${l.qty}</span><button data-cq="1">+</button></div>
        </div>
      </div>`).join('');
    $('#checkoutForm').classList.remove('hidden');
    const s = SB.store.settings;
    const sub = lines.reduce((a, l) => a + l.total, 0);
    const fee = mode === 'entrega' ? (s.deliveryFee || 0) : 0;
    $('#totals').innerHTML = `
      <div><span>Subtotal</span><span>${BRL(sub)}</span></div>
      ${mode === 'entrega' ? `<div><span>Entrega</span><span>${fee ? BRL(fee) : 'a combinar'}</span></div>${s.deliveryNote ? `<small>${esc(s.deliveryNote)}</small>` : ''}` : ''}
      <div class="grand"><span>Total</span><span>${BRL(sub + fee)}</span></div>`;
    const min = s.minOrder || 0;
    $('#sendOrder').disabled = !s.isOpen || sub < min;
    $('#coErr').textContent = !s.isOpen ? `Estamos fechados. ${s.openText || ''}.` : sub < min ? `Pedido mínimo: ${BRL(min)}` : '';
  }

  $('#cartItems').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cq]'); if (!b) return;
    const key = b.closest('.ci').dataset.key;
    const it = cart.find((i) => i.key === key); if (!it) return;
    it.qty += Number(b.dataset.cq);
    if (it.qty <= 0) cart = cart.filter((i) => i !== it);
    saveCart(); renderCart();
  });

  window.addEventListener('popstate', () => {
    if (ignorePop) { ignorePop = false; return; }
    if (!$('#modalBg').classList.contains('hidden')) SB.closeModal(true);
    else if ($('#drawer').classList.contains('open')) closeDrawer(true);
  });
  function openDrawer() { pushSheet(); $('#drawer').classList.add('open'); $('#drawerBg').classList.remove('hidden'); document.body.style.overflow = 'hidden'; $('#drawer').setAttribute('aria-hidden', 'false'); }
  function closeDrawer(raw) { if (!$('#drawer').classList.contains('open')) return; if (raw !== true) popSheet(); $('#drawer').classList.remove('open'); $('#drawerBg').classList.add('hidden'); if ($('#modalBg').classList.contains('hidden')) document.body.style.overflow = ''; $('#drawer').setAttribute('aria-hidden', 'true'); }
  $('#cartBtn').addEventListener('click', openDrawer);
  $('#tabCart').addEventListener('click', openDrawer);
  $('#closeDrawer').addEventListener('click', closeDrawer);
  $('#drawerBg').addEventListener('click', closeDrawer);
  $('#cartItems').addEventListener('click', (e) => { if (e.target.closest('#goMenu')) closeDrawer(); });

  /* ---------- localização fixa (GPS) do cliente para a entrega ---------- */
  let geo = null;
  function getLoc(timeout = 10000) {
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (p) => { geo = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; updLoc(); resolve(geo); },
        () => { updLoc(true); resolve(null); },
        { enableHighAccuracy: true, timeout, maximumAge: 60000 });
    });
  }
  function updLoc(fail) {
    const b = $('#coLoc'), t = $('#coLocTxt');
    b.classList.toggle('ok', !!geo);
    t.textContent = geo ? `✅ Localização pega (precisão de ~${Math.round(geo.acc)} m)` : fail ? '⚠️ Não deu pra pegar. Libere a localização do navegador e toque de novo.' : 'Ajuda o entregador a chegar certinho';
  }
  $('#coLoc').addEventListener('click', () => { $('#coLocTxt').textContent = '⏳ Pegando sua localização…'; getLoc(); });

  $('#modeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]'); if (!b) return;
    mode = b.dataset.mode;
    $$('#modeSeg button').forEach((x) => x.classList.toggle('active', x === b));
    $('#coAddress').classList.toggle('hidden', mode !== 'entrega');
    $('#coLoc').classList.toggle('hidden', mode !== 'entrega');
    renderCart();
  });
  $('#coPay').addEventListener('change', (e) => $('#coChange').classList.toggle('hidden', e.target.value !== 'Dinheiro'));
  // lembra o nome/endereço do cliente
  ['coName', 'coPhone', 'coStreet', 'coNum', 'coBairro', 'coRef'].forEach((id) => {
    const el = $('#' + id); el.value = localStorage.getItem('sb_' + id) || '';
    el.addEventListener('change', () => localStorage.setItem('sb_' + id, el.value));
  });

  $('#sendOrder').addEventListener('click', async () => {
    const name = $('#coName').value.trim();
    const street = $('#coStreet').value.trim(), num = $('#coNum').value.trim(), bairro = $('#coBairro').value.trim(), ref = $('#coRef').value.trim();
    const address = [street, num ? 'nº ' + num : '', bairro ? 'Bairro ' + bairro : ''].filter(Boolean).join(', ') + (ref ? ' — Ref.: ' + ref : '');
    const err = $('#coErr');
    err.textContent = '';
    if (!name) { err.textContent = 'Informe seu nome.'; $('#coName').focus(); return; }
    const phone = $('#coPhone').value.replace(/\D/g, '');
    if (phone.length < 10) { err.textContent = 'Informe seu WhatsApp com DDD.'; $('#coPhone').focus(); return; }
    if (mode === 'entrega') {
      if (street.length < 3) { err.textContent = 'Informe o nome da rua.'; $('#coStreet').focus(); return; }
      if (!num) { err.textContent = 'Informe o número da casa (ou "s/n").'; $('#coNum').focus(); return; }
      if (bairro.length < 3) { err.textContent = 'Informe o bairro.'; $('#coBairro').focus(); return; }
    }
    if (!$('#coAge').checked) { err.textContent = 'Confirme que você tem 18 anos ou mais.'; return; }
    const lines = cartLines();
    const payment = $('#coPay').value;
    const change = $('#coChange').value.trim();
    const note = $('#coNote').value.trim();
    // abre a janela já (evita bloqueio de pop-up no celular)
    const win = window.open('about:blank', '_blank');
    const btn = $('#sendOrder'); btn.disabled = true; btn.textContent = 'Enviando...';
    let order;
    // entrega: tenta pegar a localização fixa do cliente (se ele ainda não mandou)
    if (mode === 'entrega' && !geo) { btn.textContent = '📍 Pegando localização…'; await getLoc(8000); }
    try {
      const r = await SB.api('/api/orders', { method: 'POST', body: { ...(mode === 'entrega' && geo ? { lat: geo.lat, lng: geo.lng, acc: geo.acc } : {}), name, phone, mode, address, payment, change, note, items: lines.map((l) => ({ productId: l.productId, flavorId: l.flavorId, opts: l.opts || [], qty: l.qty, note: l.note })) } });
      order = r.order;
    } catch (e2) {
      if (win) win.close();
      err.textContent = e2.message;
      btn.disabled = false; btn.textContent = 'Enviar pedido no WhatsApp';
      return;
    }
    const s = SB.store.settings;
    const msg = [
      `💨 *NOVO PEDIDO — ${(s.storeName || 'SMOKE').toUpperCase()}*`,
      `Pedido: *#${order.id}*`,
      '',
      ...order.items.map((i) => `▪️ ${i.qty}x *${i.name}*${(i.options || []).length ? `\n    ${i.options.map((o) => o.group + ': ' + o.label).join(' • ')}` : ''}${i.flavor ? `\n    🧊 Gelo: ${i.flavor}` : ''}${i.note ? `\n    📝 ${i.note}` : ''}\n    ${BRL(i.unit * i.qty)}`),
      '',
      `Subtotal: ${BRL(order.subtotal)}`,
      order.mode === 'entrega' ? `Entrega: ${order.fee ? BRL(order.fee) : 'a combinar'}` : null,
      `*TOTAL: ${BRL(order.total)}*`,
      '',
      `👤 Nome: ${order.customer}`,
      order.phone ? `📱 WhatsApp: ${order.phone}` : null,
      order.mode === 'entrega' ? `🛵 Entrega em: ${order.address}` : '🏪 Vou retirar na loja',
      order.mode === 'entrega' && order.loc ? `📍 Localização: https://maps.google.com/?q=${order.loc.lat},${order.loc.lng}` : null,
      `💳 Pagamento: ${order.payment}${order.payment === 'Dinheiro' && order.change ? ` (troco p/ ${order.change})` : ''}`,
      order.note ? `📝 Obs: ${order.note}` : null,
      '',
      '✅ Confirmo que sou maior de 18 anos.'
    ].filter((x) => x !== null).join('\n');
    const url = wppLink(msg);
    if (win) win.location.href = url; else location.href = url;
    cart = []; saveCart(); renderCart(); closeDrawer(true);
    $('#coNote').value = '';
    btn.textContent = 'Enviar pedido no WhatsApp';
    SB.openModal(`
      <div class="modal-body" style="text-align:center;padding:30px 24px">
        <div style="font-size:3.5rem">🥤✅</div>
        <h3 style="margin:10px 0">Pedido #${esc(order.id)} montado!</h3>
        <p class="muted">Abrimos o WhatsApp com seu pedido. É só <b>enviar a mensagem</b> por lá para confirmar. 💨</p>
        <a class="btn btn-wpp btn-block" href="${esc(url)}" target="_blank" rel="noopener">Abrir WhatsApp novamente</a>
        <button class="btn btn-ghost btn-block" style="margin-top:8px" data-close>Fechar</button>
      </div>`);
  });

  /* ---------------- Rotas (abas) ---------------- */
  const VIEWS = ['inicio', 'cardapio', 'sobre', 'contato', 'chat', 'admin', 'pedidos'];
  function route() {
    let v = (location.hash || '#inicio').slice(1);
    if (v === 'destaques') { v = 'inicio'; }
    if (!VIEWS.includes(v)) v = 'inicio';
    if (v === 'pedidos' && !SB.isTeam) v = 'admin';
    $$('.view').forEach((el) => el.classList.toggle('active', el.id === 'view-' + v));
    $$('.nav-links a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + v));
    $$('#tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.v === v));
    document.body.className = document.body.className.replace(/\bv-\S+/g, '').trim() + ' v-' + v;
    $('#navLinks').classList.remove('open');
    if ($('#drawer').classList.contains('open')) closeDrawer(true);
    if (!$('#modalBg').classList.contains('hidden')) SB.closeModal(true);
    if (v === 'contato') { const mf = $('#mapFrame'); if (mf.dataset.src && mf.src !== mf.dataset.src) mf.src = mf.dataset.src; }
    if (location.hash === '#destaques') setTimeout(() => $('#destaques').scrollIntoView({ behavior: 'smooth' }), 50);
    else window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    document.dispatchEvent(new CustomEvent('sb:route', { detail: v }));
  }
  window.addEventListener('hashchange', route);
  $('#burger').addEventListener('click', () => $('#navLinks').classList.toggle('open'));
  // deslogar da conta da equipe (admin ou funcionário)
  $('#navLogout').addEventListener('click', async (e) => {
    e.preventDefault(); $('#navLinks').classList.remove('open');
    if (!(await SB.confirm('Sair da conta da equipe neste aparelho?', 'Sair', false))) return;
    SB.setAdmin(''); location.hash = '#inicio'; SB.toast('Você saiu da conta 👋', 'ok');
  });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href="#destaques"]');
    if (a && location.hash === '' ) { e.preventDefault(); $('#destaques').scrollIntoView({ behavior: 'smooth' }); }
  });

  /* ---------------- Admin state ---------------- */
  // equipe: role "admin" (karen, juninho, madsondanilo) edita tudo; "staff" (smoke) só recebe pedidos
  SB.setAdmin = function (token, info) {
    SB.adminToken = token || '';
    if (token) localStorage.setItem('sb_admin', token); else localStorage.removeItem('sb_admin');
    if (token && info) localStorage.setItem('sb_team', JSON.stringify({ role: info.role, name: info.name, user: info.user, owner: !!info.owner }));
    if (!token) localStorage.removeItem('sb_team');
    let t = {}; try { t = JSON.parse(localStorage.getItem('sb_team') || '{}'); } catch {}
    SB.team = token ? t : null;
    SB.isTeam = !!token;
    SB.isAdmin = !!token && t.role === 'admin';
    SB.isOwner = SB.isAdmin && !!t.owner; // 💎 dono do site
    $('#navAdmin').classList.toggle('hidden', !SB.isAdmin);
    $('#navOrders').classList.toggle('hidden', !SB.isTeam);
    $('#navTeam').classList.toggle('hidden', SB.isTeam);
    $('#navLogout').classList.toggle('hidden', !SB.isTeam);
    $('#navLogout').textContent = SB.isTeam ? `🚪 Sair (${String(t.name || t.user || 'equipe').replace(/\s*\(.*\)/, '')})` : '🚪 Sair da conta';
    SB.listeners.admin.forEach((fn) => fn(SB.isAdmin));
    SB.renderAll();
  };

  /* ---------------- Inicialização ---------------- */
  async function loadStore() {
    try {
      SB.store = await SB.api('/api/store');
      SB.renderAll();
    } catch (e) {
      SB.toast('Não foi possível carregar o cardápio. Tente recarregar.', 'bad');
    }
  }

  function liveStore() {
    if (!window.EventSource) return;
    const es = new EventSource('/api/store/stream');
    es.addEventListener('store', (ev) => {
      try { SB.store = JSON.parse(ev.data); SB.renderAll(); } catch {}
    });
    // 💎 avisos do dono para todo mundo que está com o site aberto
    es.addEventListener('notice', (ev) => {
      try {
        const d = JSON.parse(ev.data);
        SB.openModal(`<div class="modal-body mx-notice"><div class="mx-notice-ico">📢</div><h3>Aviso da Smoke</h3><p>${esc(d.text)}</p><button class="btn btn-yellow btn-block" data-close>Entendi</button></div>`);
      } catch {}
    });
    es.addEventListener('reload', () => { setTimeout(() => location.reload(), 300 + Math.random() * 2500); });
  }

  /* Altura real visível (barra do navegador e teclado mudam isso no celular) */
  (function viewport() {
    const vv = window.visualViewport;
    let base = window.innerHeight;
    const set = () => {
      const h = vv ? vv.height : window.innerHeight;
      document.documentElement.style.setProperty('--app-h', h + 'px');
      // iPhone: com o teclado aberto a parte visível "anda" pra baixo; o chat acompanha
      document.documentElement.style.setProperty('--vv-top', (vv ? Math.max(0, vv.offsetTop) : 0) + 'px');
      const focused = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (!focused) base = Math.max(base, window.innerHeight);
      document.body.classList.toggle('kb-open', !!(focused && h < base * 0.78));
      if (document.body.classList.contains('v-chat')) {
        if (window.scrollY) window.scrollTo(0, 0);
        // só quando o teclado ABRE, mostra a última mensagem (depois deixa a pessoa rolar à vontade)
        const kb = document.body.classList.contains('kb-open');
        if (kb && !set.kb) { const box = document.getElementById('chatMsgs'); if (box) box.scrollTop = box.scrollHeight; }
        set.kb = kb;
      }
    };
    (vv || window).addEventListener('resize', set);
    if (vv) vv.addEventListener('scroll', set);
    window.addEventListener('orientationchange', () => { base = 0; setTimeout(set, 300); });
    document.addEventListener('focusin', () => setTimeout(set, 250));
    document.addEventListener('focusout', () => setTimeout(set, 250));
    set();
  })();

  /* Fundo: fotos da Smoke trocando, cada uma entra "piscando" como luz neon (loop) */
  (function bgSlides() {
    const A = $('#bgA'), B = $('#bgB'), flash = $('#bgFlash');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const pics = [8, 10, 5, 3, 2, 7, 6, 4, 9].map((n) => `/img/fotos/foto-${n}.webp`);
    let k = 0;
    const set = (o) => { B.style.opacity = o; };
    const load = (src) => new Promise((r) => { const im = new Image(); im.onload = im.onerror = () => r(); im.src = src; });
    async function flicker() {
      B.classList.add('instant');
      const seq = [[1, 60], [0, 120], [0.9, 45], [0, 200], [1, 70], [0.15, 60], [1, 40], [0, 340], [1, 0]];
      for (const [o, t] of seq) {
        set(o);
        if (o > 0.8) { flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go'); }
        await wait(t);
      }
      B.classList.remove('instant');
    }
    async function loop() {
      if (reduce) return;
      await wait(4500);
      for (;;) {
        if (document.hidden) { await wait(1500); continue; }
        const src = pics[k++ % pics.length];
        await load(src); B.src = src;
        await flicker();                              // foto nova entra piscando
        await wait(6500);                             // fica
        A.src = src; set(0);                          // vira a de baixo, pronta pra próxima
        await wait(400);
      }
    }
    loop();
  })();

  /* Tela de abertura some quando o fundo carrega */
  (function splash() {
    const sp = $('#splash'); if (!sp) return;
    const img = document.querySelector('.bg-a');
    let done = false;
    const hide = () => { if (done) return; done = true; document.dispatchEvent(new Event('smk:enter')); sp.classList.add('out'); document.body.classList.add('loaded'); setTimeout(() => sp.remove(), 900); };
    // 1ª visita: abertura completa (dá tempo da tragada). Depois, entra rapidinho.
    let seen = false; try { seen = !!sessionStorage.getItem('smk_seen'); sessionStorage.setItem('smk_seen', '1'); } catch {}
    if (seen) sp.classList.add('quick');
    const t0 = Date.now(), go = () => setTimeout(hide, Math.max(300, (seen ? 900 : 4300) - (Date.now() - t0)));
    if (img.complete) go(); else { img.addEventListener('load', go); img.addEventListener('error', go); }
    setTimeout(hide, seen ? 2500 : 6500);
  })();

  /* Elementos aparecem suavemente ao rolar */
  (function reveal() {
    if (!('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver((ents) => ents.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    const scan = () => $$('.section-head, .step, .split-text, .chat-preview, .about-text, .about-logo, .c-card, .map-wrap, .flavors-box, .menu-cat > h2').forEach((el) => {
      if (!el.classList.contains('rv')) { el.classList.add('rv'); io.observe(el); }
    });
    scan();
    document.addEventListener('sb:route', () => setTimeout(scan, 30));
  })();

  /* Escurece o fundo conforme a pessoa desce na página inicial */
  (function overlay() {
    const root = document.documentElement;
    const upd = () => {
      const home = document.body.classList.contains('v-inicio');
      const k = home ? Math.min(1, window.scrollY / (window.innerHeight * 0.8)) : 1;
      root.style.setProperty('--ov', (0.18 + k * 0.5).toFixed(3));
    };
    window.addEventListener('scroll', upd, { passive: true });
    document.addEventListener('sb:route', upd);
    upd();
  })();

  $('#year').textContent = new Date().getFullYear();
  (async function init() {
    await loadStore();
    if (SB.adminToken) {
      try { const r = await SB.api('/api/admin/check'); SB.setAdmin(SB.adminToken, r); }
      catch { SB.setAdmin(''); }
    }
    route();
    liveStore();
  })();
})();
