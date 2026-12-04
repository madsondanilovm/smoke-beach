/* =========================================================
   SESSION BEACH — Painel admin
   ========================================================= */
(function () {
  'use strict';
  const SB = window.SB;
  const { $, $$, esc, BRL } = SB;

  /* ---------- Login ---------- */
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#loginErr').textContent = '';
    try {
      const r = await SB.api('/api/admin/login', { method: 'POST', body: { password: $('#adminPass').value } });
      $('#adminPass').value = '';
      SB.setAdmin(r.token);
      SB.toast('👑 Bem-vindo, admin!', 'ok');
    } catch (err) { $('#loginErr').textContent = err.message; }
  });
  $('#logoutBtn').addEventListener('click', () => { SB.setAdmin(''); SB.toast('Você saiu do modo admin'); });

  function showPanel() {
    $('#adminLogin').classList.toggle('hidden', SB.isAdmin);
    $('#adminPanel').classList.toggle('hidden', !SB.isAdmin);
    if (SB.isAdmin) renderPanel();
  }
  SB.listeners.admin.push(showPanel);
  SB.listeners.store.push(() => { if (SB.isAdmin && location.hash === '#admin') renderPanel(true); });
  document.addEventListener('sb:route', (e) => { if (e.detail === 'admin') { showPanel(); if (SB.isAdmin && currentTab === 'pedidos') loadOrders(); if (SB.isAdmin && currentTab === 'chatadm') loadChatAdm(); } });

  /* ---------- Abas ---------- */
  let currentTab = 'produtos';
  $('#adminTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    currentTab = b.dataset.tab;
    $$('#adminTabs button').forEach((x) => x.classList.toggle('active', x === b));
    $$('.tab-pane').forEach((p) => p.classList.toggle('hidden', p.id !== 'tab-' + currentTab));
    if (currentTab === 'pedidos') loadOrders();
    if (currentTab === 'chatadm') loadChatAdm();
    if (currentTab === 'loja') renderSettings();
  });

  function renderPanel(fromStore) {
    $('#openToggle').checked = !!SB.store.settings.isOpen;
    // não re-renderiza a tabela enquanto o admin digita nela
    const active = document.activeElement;
    const typing = fromStore && active && active.closest && active.closest('#prodTable, #flavorTable, #settingsForm');
    if (!typing) { renderProducts(); renderFlavors(); }
    if (!fromStore && currentTab === 'loja') renderSettings();
  }

  $('#openToggle').addEventListener('change', async (e) => {
    try { await saveSettings({ isOpen: e.target.checked }); SB.toast(e.target.checked ? '🟢 Loja ABERTA' : '🔴 Loja FECHADA', 'ok'); }
    catch (err) { SB.toast(err.message, 'bad'); }
  });

  /* ---------- Produtos ---------- */
  let admFilter = '';
  $('#admSearch').addEventListener('input', (e) => { admFilter = e.target.value.toLowerCase(); renderProducts(); });

  function renderProducts() {
    const cats = SB.store.categories;
    const list = SB.store.products.filter((p) => !admFilter || (p.name + ' ' + p.category).toLowerCase().includes(admFilter));
    $('#prodTable').innerHTML = `
      <thead><tr><th></th><th>Nome</th><th>Categoria</th><th>Preço (R$)</th><th>Promo (R$)</th><th>Estoque</th><th>Gelo?</th><th>Ativo</th><th>Destaque</th><th></th></tr></thead>
      <tbody>${list.map((p) => `
        <tr data-id="${esc(p.id)}" class="${p.active ? '' : 'off'}">
          <td class="thumb-cell"><div class="thumb" style="background:${esc(p.color)}33">${esc(p.emoji || '🥤')}</div></td>
          <td class="w-name full" data-label="Nome"><input data-f="name" value="${esc(p.name)}" maxlength="80" /></td>
          <td class="full" data-label="Categoria"><select data-f="category">${cats.map((c) => `<option ${c === p.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></td>
          <td data-label="Preço (R$)"><input class="w-num" data-f="price" type="number" inputmode="decimal" step="0.01" min="0" value="${p.price}" /></td>
          <td data-label="Promoção (R$)"><input class="w-num" data-f="promoPrice" inputmode="decimal" type="number" step="0.01" min="0" value="${p.promoPrice == null ? '' : p.promoPrice}" placeholder="—" /></td>
          <td class="full" data-label="Estoque"><div class="stock-ctrl"><button data-s="-1">−</button><input class="w-num" style="width:64px" data-f="stock" type="number" inputmode="numeric" min="0" value="${p.stock}" /><button data-s="1">+</button></div></td>
          <td class="chk" data-label="Escolhe gelo"><input type="checkbox" data-f="needsIce" ${p.needsIce ? 'checked' : ''} /></td>
          <td class="chk" data-label="Ativo"><input type="checkbox" data-f="active" ${p.active ? 'checked' : ''} /></td>
          <td class="chk" data-label="Destaque"><input type="checkbox" data-f="featured" ${p.featured ? 'checked' : ''} /></td>
          <td class="full"><div class="row-actions">
            <button class="icon-btn" data-a="up" title="Subir">↑</button>
            <button class="icon-btn" data-a="edit" title="Editar tudo">✏️</button>
            <button class="icon-btn danger" data-a="del" title="Remover">🗑️</button>
          </div></td>
        </tr>`).join('')}</tbody>`;
    if (!list.length) $('#prodTable').innerHTML += '<tbody><tr><td colspan="10" class="muted" style="text-align:center;padding:30px">Nenhum produto.</td></tr></tbody>';
  }

  // salvar ao alterar campo
  $('#prodTable').addEventListener('change', async (e) => {
    const el = e.target.closest('[data-f]'); if (!el) return;
    const id = el.closest('tr').dataset.id;
    const f = el.dataset.f;
    const val = el.type === 'checkbox' ? el.checked : el.value;
    try {
      await SB.updateProduct(id, { [f]: f === 'promoPrice' && val === '' ? null : val });
      SB.toast('Salvo ✅', 'ok');
    } catch (err) { SB.toast(err.message, 'bad'); }
  });
  $('#prodTable').addEventListener('click', async (e) => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const p = SB.store.products.find((x) => x.id === tr.dataset.id); if (!p) return;
    const s = e.target.closest('[data-s]');
    if (s) {
      try { await SB.updateProduct(p.id, { stock: Math.max(0, p.stock + Number(s.dataset.s)) }); } catch (err) { SB.toast(err.message, 'bad'); }
      return;
    }
    const a = e.target.closest('[data-a]'); if (!a) return;
    if (a.dataset.a === 'edit') return editProduct(p);
    if (a.dataset.a === 'del') {
      if (!(await SB.confirm(`Remover "${p.name}" do cardápio?`, 'Remover'))) return;
      try {
        await SB.api('/api/admin/products/' + p.id, { method: 'DELETE' });
        SB.store.products = SB.store.products.filter((x) => x.id !== p.id);
        SB.renderAll(); SB.toast('Produto removido', 'ok');
      } catch (err) { SB.toast(err.message, 'bad'); }
    }
    if (a.dataset.a === 'up') {
      const ids = SB.store.products.map((x) => x.id);
      const i = ids.indexOf(p.id); if (i <= 0) return;
      [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
      try {
        await SB.api('/api/admin/reorder', { method: 'POST', body: { ids } });
        SB.store.products = ids.map((id) => SB.store.products.find((x) => x.id === id));
        SB.renderAll();
      } catch (err) { SB.toast(err.message, 'bad'); }
    }
  });

  /* Editor completo de produto (também usado no card do cardápio) */
  function editProduct(p) {
    const isNew = !p;
    p = p || { name: '', category: SB.store.categories[0] || 'Copões', description: '', price: '', promoPrice: null, stock: 999, active: true, featured: false, needsIce: true, color: '#ffd23f', emoji: '🥤', image: '', options: [{ name: 'Tamanho do copo', choices: [{ label: '550 ml', price: 0 }, { label: '770 ml', price: 3 }] }] };
    const cats = SB.store.categories;
    SB.openModal(`
      <div class="modal-head" style="--c:${esc(p.color)}">
        <button class="x" data-close>✕</button>
        <div id="peCup">${SB.cupSVG(p.color)}</div>
        <h3>${isNew ? '➕ Novo produto' : '✏️ Editar produto'}</h3>
      </div>
      <form class="modal-body" id="peForm">
        <div class="form-grid">
          <label class="full">Nome *<input name="name" value="${esc(p.name)}" maxlength="80" required /></label>
          <label class="full">Descrição<textarea name="description" rows="2" maxlength="300">${esc(p.description)}</textarea></label>
          <label>Categoria<select name="category">${cats.map((c) => `<option ${c === p.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="__new">+ Nova categoria…</option></select></label>
          <label>Emoji<input name="emoji" value="${esc(p.emoji)}" maxlength="8" /></label>
          <label>Preço (R$) *<input name="price" type="number" step="0.01" min="0" value="${p.price}" required /></label>
          <label>Preço promocional<input name="promoPrice" type="number" step="0.01" min="0" value="${p.promoPrice == null ? '' : p.promoPrice}" placeholder="opcional" /></label>
          <label>Estoque<input name="stock" type="number" min="0" value="${p.stock}" /></label>
          <label>Cor do drink<input name="color" type="color" value="${esc(p.color)}" /></label>
          <label class="full">Foto (link da imagem, opcional)<input name="image" value="${esc(p.image)}" placeholder="https://..." /></label>
          <label class="full">Opções (uma por linha: <code>Grupo: Opção=preço extra | Opção=preço</code>)<textarea name="options" rows="3" maxlength="1200" placeholder="Tamanho do copo: 550 ml=0 | 770 ml=3">${esc((p.options || []).map((g) => g.name + ': ' + g.choices.map((c) => c.label + '=' + c.price).join(' | ')).join('\n'))}</textarea></label>
          <label class="check"><input type="checkbox" name="needsIce" ${p.needsIce ? 'checked' : ''} /> Cliente escolhe gelo de sabor</label>
          <label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''} /> Ativo no cardápio</label>
          <label class="check"><input type="checkbox" name="featured" ${p.featured ? 'checked' : ''} /> Destaque na página inicial</label>
        </div>
      </form>
      <div class="modal-foot">
        ${isNew ? '' : '<button class="btn btn-danger btn-sm" id="peDel">🗑️ Remover</button>'}
        <button class="btn btn-ghost grow" data-close>Cancelar</button>
        <button class="btn btn-yellow grow" id="peSave">Salvar</button>
      </div>`, (m) => {
      const form = $('#peForm', m);
      form.color.addEventListener('input', () => { $('#peCup', m).innerHTML = SB.cupSVG(form.color.value); $('.modal-head', m).style.setProperty('--c', form.color.value); });
      form.category.addEventListener('change', () => {
        if (form.category.value !== '__new') return;
        const n = (prompt('Nome da nova categoria:') || '').trim();
        if (!n) { form.category.selectedIndex = 0; return; }
        const o = document.createElement('option'); o.textContent = n; o.selected = true;
        form.category.insertBefore(o, form.category.lastElementChild);
      });
      const del = $('#peDel', m);
      if (del) del.addEventListener('click', async () => {
        if (!(await SB.confirm(`Remover "${p.name}"?`, 'Remover'))) return;
        try { await SB.api('/api/admin/products/' + p.id, { method: 'DELETE' }); SB.store.products = SB.store.products.filter((x) => x.id !== p.id); SB.renderAll(); SB.toast('Produto removido', 'ok'); }
        catch (err) { SB.toast(err.message, 'bad'); }
      });
      $('#peSave', m).addEventListener('click', async () => {
        if (!form.reportValidity()) return;
        const body = {
          name: form.name.value, description: form.description.value, category: form.category.value === '__new' ? cats[0] : form.category.value,
          emoji: form.emoji.value, price: form.price.value, promoPrice: form.promoPrice.value === '' ? null : form.promoPrice.value,
          stock: form.stock.value, color: form.color.value, image: form.image.value,
          needsIce: form.needsIce.checked, active: form.active.checked, featured: form.featured.checked, options: form.options.value
        };
        try {
          if (isNew) {
            const r = await SB.api('/api/admin/products', { method: 'POST', body });
            SB.store.products.push(r.product);
            if (!SB.store.categories.includes(r.product.category)) SB.store.categories.push(r.product.category);
            SB.renderAll();
          } else {
            await SB.updateProduct(p.id, body);
            if (!SB.store.categories.includes(body.category)) { SB.store.categories.push(body.category); SB.renderAll(); }
          }
          SB.closeModal();
          SB.toast(isNew ? 'Produto adicionado 🥤' : 'Produto atualizado ✅', 'ok');
        } catch (err) { SB.toast(err.message, 'bad'); }
      });
    });
  }
  SB.editProduct = editProduct;
  $('#addProduct').addEventListener('click', () => editProduct(null));
  $('#quickAddProduct').addEventListener('click', () => editProduct(null));

  /* Categorias */
  $('#editCats').addEventListener('click', () => {
    let cats = [...SB.store.categories];
    const draw = (m) => {
      $('#catList', m).innerHTML = cats.map((c, i) => `
        <li><span>${esc(c)} <small>${SB.store.products.filter((p) => p.category === c).length} produtos</small></span>
        <span class="row-actions"><button class="icon-btn" data-c="up" data-i="${i}">↑</button><button class="icon-btn" data-c="ren" data-i="${i}">✏️</button><button class="icon-btn danger" data-c="del" data-i="${i}">🗑️</button></span></li>`).join('');
    };
    SB.openModal(`
      <div class="modal-body" style="padding-top:24px">
        <h3>📂 Categorias</h3>
        <p class="muted small">Ao remover uma categoria, os produtos dela vão para a primeira categoria da lista.</p>
        <ul class="adm-list" id="catList"></ul>
        <div class="row-gap"><input id="newCat" placeholder="Nova categoria" maxlength="40" style="flex:1" /><button class="btn btn-yellow btn-sm" id="addCat">Adicionar</button></div>
      </div>
      <div class="modal-foot"><button class="btn btn-ghost grow" data-close>Fechar</button></div>`, (m) => {
      draw(m);
      const push = async (rename) => {
        try {
          const r = await SB.api('/api/admin/categories', { method: 'PUT', body: { categories: cats, rename } });
          SB.store.categories = r.categories; cats = [...r.categories];
          if (rename) SB.store.products.forEach((p) => { if (p.category === rename.from) p.category = rename.to; });
          SB.store.products.forEach((p) => { if (!cats.includes(p.category)) p.category = cats[0]; });
          SB.renderAll(); draw(m);
        } catch (err) { SB.toast(err.message, 'bad'); cats = [...SB.store.categories]; draw(m); }
      };
      $('#addCat', m).addEventListener('click', () => {
        const v = $('#newCat', m).value.trim(); if (!v || cats.includes(v)) return;
        cats.push(v); $('#newCat', m).value = ''; push();
      });
      $('#catList', m).addEventListener('click', (e) => {
        const b = e.target.closest('[data-c]'); if (!b) return;
        const i = Number(b.dataset.i);
        if (b.dataset.c === 'up' && i > 0) { [cats[i - 1], cats[i]] = [cats[i], cats[i - 1]]; push(); }
        if (b.dataset.c === 'del') { if (cats.length <= 1) return SB.toast('Precisa ter pelo menos uma categoria', 'bad'); cats.splice(i, 1); push(); }
        if (b.dataset.c === 'ren') {
          const to = (prompt('Novo nome da categoria:', cats[i]) || '').trim();
          if (!to || to === cats[i]) return;
          const from = cats[i]; cats[i] = to; push({ from, to });
        }
      });
    });
  });

  /* ---------- Gelos ---------- */
  function renderFlavors() {
    $('#flavorTable').innerHTML = `
      <thead><tr><th>Cor</th><th>Sabor</th><th>Adicional (R$)</th><th>Estoque</th><th>Ativo</th><th></th></tr></thead>
      <tbody>${SB.store.flavors.map((f) => `
        <tr data-id="${esc(f.id)}" class="${f.active ? '' : 'off'}">
          <td data-label="Cor"><input type="color" data-f="color" value="${esc(f.color)}" /></td>
          <td class="w-name" data-label="Sabor"><input data-f="name" value="${esc(f.name)}" maxlength="40" /></td>
          <td data-label="Adicional (R$)"><input class="w-num" inputmode="decimal" data-f="price" type="number" step="0.01" min="0" value="${f.price}" /></td>
          <td data-label="Estoque"><div class="stock-ctrl"><button data-s="-1">−</button><input class="w-num" style="width:64px" data-f="stock" type="number" inputmode="numeric" min="0" value="${f.stock}" /><button data-s="1">+</button></div></td>
          <td class="chk" data-label="Ativo"><input type="checkbox" data-f="active" ${f.active ? 'checked' : ''} /></td>
          <td style="text-align:right"><button class="icon-btn danger" data-a="del" title="Remover">🗑️</button></td>
        </tr>`).join('')}</tbody>`;
  }
  async function updateFlavor(id, patch) {
    const r = await SB.api('/api/admin/flavors/' + id, { method: 'PUT', body: patch });
    const i = SB.store.flavors.findIndex((x) => x.id === id);
    if (i >= 0) SB.store.flavors[i] = r.flavor;
    SB.renderAll();
  }
  $('#flavorTable').addEventListener('change', async (e) => {
    const el = e.target.closest('[data-f]'); if (!el) return;
    try { await updateFlavor(el.closest('tr').dataset.id, { [el.dataset.f]: el.type === 'checkbox' ? el.checked : el.value }); SB.toast('Salvo ✅', 'ok'); }
    catch (err) { SB.toast(err.message, 'bad'); }
  });
  $('#flavorTable').addEventListener('click', async (e) => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const f = SB.store.flavors.find((x) => x.id === tr.dataset.id); if (!f) return;
    const s = e.target.closest('[data-s]');
    if (s) { try { await updateFlavor(f.id, { stock: Math.max(0, f.stock + Number(s.dataset.s)) }); } catch (err) { SB.toast(err.message, 'bad'); } return; }
    if (e.target.closest('[data-a="del"]')) {
      if (!(await SB.confirm(`Remover o gelo de ${f.name}?`, 'Remover'))) return;
      try { await SB.api('/api/admin/flavors/' + f.id, { method: 'DELETE' }); SB.store.flavors = SB.store.flavors.filter((x) => x.id !== f.id); SB.renderAll(); }
      catch (err) { SB.toast(err.message, 'bad'); }
    }
  });
  $('#addFlavor').addEventListener('click', async () => {
    const name = (prompt('Nome do novo sabor de gelo:') || '').trim();
    if (!name) return;
    try { const r = await SB.api('/api/admin/flavors', { method: 'POST', body: { name, stock: 50 } }); SB.store.flavors.push(r.flavor); SB.renderAll(); SB.toast('Sabor adicionado 🧊', 'ok'); }
    catch (err) { SB.toast(err.message, 'bad'); }
  });

  /* ---------- Configurações da loja ---------- */
  async function saveSettings(patch) {
    const r = await SB.api('/api/admin/settings', { method: 'PUT', body: patch });
    SB.store.settings = r.settings;
    SB.renderAll();
  }
  function renderSettings() {
    const s = SB.store.settings;
    const f = (name, label, opts = {}) => {
      const v = s[name] == null ? '' : s[name];
      const input = opts.area
        ? `<textarea name="${name}" rows="${opts.rows || 3}">${esc(v)}</textarea>`
        : `<input name="${name}" value="${esc(v)}" ${opts.type ? `type="${opts.type}" step="0.01" min="0"` : ''} placeholder="${esc(opts.ph || '')}" />`;
      return `<label class="${opts.full ? 'full' : ''}">${label}${opts.hint ? `<span class="hint">${opts.hint}</span>` : ''}${input}</label>`;
    };
    $('#settingsForm').innerHTML = `
      ${f('storeName', 'Nome da loja')}
      ${f('slogan', 'Slogan')}
      ${f('whatsapp', 'WhatsApp que recebe os pedidos', { hint: 'Só números, com 55 + DDD. Ex: 5582999999999', ph: '5582999999999' })}
      ${f('phoneDisplay', 'Telefone exibido no site', { ph: '(82) 99999-9999' })}
      ${f('address', 'Endereço (rua e número)')}
      ${f('neighborhood', 'Bairro')}
      ${f('city', 'Cidade / UF')}
      ${f('mapsQuery', 'Busca do mapa', { hint: 'O que pesquisar no Google Maps (ex: nome da loja + cidade, ou endereço completo)' })}
      ${f('instagram', 'Instagram (sem @)')}
      ${f('announcement', 'Aviso na faixa do topo')}
      ${f('deliveryFee', 'Taxa de entrega (R$)', { type: 'number', hint: '0 = “a combinar”' })}
      ${f('minOrder', 'Pedido mínimo (R$)', { type: 'number', hint: '0 = sem mínimo' })}
      ${f('deliveryNote', 'Observação da entrega', { full: true })}
      ${f('hours', 'Horário de funcionamento', { area: true, full: true, rows: 3 })}
      ${f('about', 'Texto do “Sobre nós”', { area: true, full: true, rows: 7, hint: 'Deixe uma linha em branco para separar parágrafos.' })}
      <label class="check full"><input type="checkbox" name="isOpen" ${s.isOpen ? 'checked' : ''} /> Loja aberta (recebendo pedidos)</label>
      <label class="check full"><input type="checkbox" name="autoStock" ${s.autoStock ? 'checked' : ''} /> Baixar estoque automaticamente quando o cliente envia o pedido</label>
      <label class="check full"><input type="checkbox" name="musicOn" ${s.musicOn ? 'checked' : ''} /> Mostrar o player de música eletrônica no site</label>
      <div class="actions"><button class="btn btn-yellow" type="submit">💾 Salvar configurações</button></div>`;
  }
  $('#settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = Object.fromEntries(fd.entries());
    ['isOpen', 'autoStock', 'musicOn'].forEach((k) => { body[k] = e.target[k].checked; });
    try { await saveSettings(body); renderSettings(); SB.toast('Configurações salvas ✅', 'ok'); }
    catch (err) { SB.toast(err.message, 'bad'); }
  });

  /* ---------- Pedidos ---------- */
  async function loadOrders() {
    $('#ordersList').innerHTML = '<p class="muted">Carregando…</p>';
    try {
      const { orders } = await SB.api('/api/admin/orders');
      $('#ordersList').innerHTML = orders.length ? orders.map((o) => `
        <div class="order">
          <div class="order-head">#${esc(o.id)} — ${esc(o.customer)} <span>${new Date(o.at).toLocaleString('pt-BR')}</span></div>
          <ul>${o.items.map((i) => `<li>${i.qty}x ${esc(i.name)}${(i.options || []).length ? ' • ' + i.options.map((x) => esc(x.label)).join(' • ') : ''}${i.flavor ? ` • 🧊 ${esc(i.flavor)}` : ''}${i.note ? ` • 📝 ${esc(i.note)}` : ''} — ${BRL(i.unit * i.qty)}</li>`).join('')}</ul>
          <div class="meta">${o.mode === 'entrega' ? '🛵 ' + esc(o.address) : '🏪 Retirada'} • 💳 ${esc(o.payment)}${o.change ? ` (troco p/ ${esc(o.change)})` : ''}${o.note ? ` • 📝 ${esc(o.note)}` : ''}</div>
          <div class="order-head" style="margin:8px 0 0">Total: <span style="color:var(--yellow);font-weight:800">${BRL(o.total)}</span></div>
        </div>`).join('') : '<p class="muted">Nenhum pedido ainda.</p>';
    } catch (err) { $('#ordersList').innerHTML = `<p class="err">${esc(err.message)}</p>`; }
  }
  $('#reloadOrders').addEventListener('click', loadOrders);
  $('#clearOrders').addEventListener('click', async () => {
    if (!(await SB.confirm('Apagar o histórico de pedidos?', 'Apagar'))) return;
    try { await SB.api('/api/admin/orders', { method: 'DELETE' }); loadOrders(); } catch (err) { SB.toast(err.message, 'bad'); }
  });

  /* ---------- Chat (bans / mods / mutes) ---------- */
  async function loadChatAdm() {
    try {
      const d = await SB.api('/api/admin/chat');
      const none = '<li class="none">Ninguém</li>';
      $('#modList').innerHTML = d.mods.map((m) => `<li><span>🛡️ ${esc(m.nick)}</span><button class="btn btn-sm btn-ghost" data-ca="demote" data-uid="${esc(m.uid)}">Remover</button></li>`).join('') || none;
      $('#muteList').innerHTML = d.mutes.map((m) => `<li><span>🔇 ${esc(m.nick)}<small>${m.until === 0 ? 'permanente' : 'até ' + new Date(m.until).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} • por ${esc(m.by || '')}</small></span><button class="btn btn-sm btn-ghost" data-ca="unmute" data-uid="${esc(m.uid)}">Liberar</button></li>`).join('') || none;
      $('#banList').innerHTML = d.bans.map((b) => `<li><span>⛔ ${esc(b.nick)}<small>${new Date(b.at).toLocaleDateString('pt-BR')} • por ${esc(b.by || '')}${b.reason ? ' • ' + esc(b.reason) : ''}</small></span><button class="btn btn-sm btn-ghost" data-ca="unban" data-id="${esc(b.id)}">Desbanir</button></li>`).join('') || none;
    } catch (err) { SB.toast(err.message, 'bad'); }
  }
  $('#reloadChatAdm').addEventListener('click', loadChatAdm);
  $('#tab-chatadm').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ca]'); if (!b) return;
    try { await SB.api('/api/admin/chat', { method: 'POST', body: { action: b.dataset.ca, uid: b.dataset.uid, id: b.dataset.id } }); SB.toast('Feito ✅', 'ok'); loadChatAdm(); }
    catch (err) { SB.toast(err.message, 'bad'); }
  });

  /* ---------- Backup ---------- */
  $('#backupBtn').addEventListener('click', async () => {
    try {
      const r = await fetch('/api/admin/backup', { headers: { Authorization: 'Bearer ' + SB.adminToken } });
      if (!r.ok) throw new Error('Falha ao gerar backup');
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'smoke-beach-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (err) { SB.toast(err.message, 'bad'); }
  });
  $('#restoreInput').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    if (!(await SB.confirm('Restaurar este backup? Tudo atual será substituído.', 'Restaurar'))) { e.target.value = ''; return; }
    try {
      const data = JSON.parse(await file.text());
      await SB.api('/api/admin/restore', { method: 'POST', body: data });
      SB.store = await SB.api('/api/store'); SB.renderAll();
      SB.toast('Backup restaurado ✅', 'ok');
    } catch (err) { SB.toast(err.message || 'Arquivo inválido', 'bad'); }
    e.target.value = '';
  });

  showPanel();
})();
