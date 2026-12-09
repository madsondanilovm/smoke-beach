/* =========================================================
   SMOKE — 💎 Poder MDx: aba exclusiva do dono do site (madsondanilo)
   O servidor confere em toda ação se é mesmo o dono.
   ========================================================= */
(function () {
  'use strict';
  const SB = window.SB;
  const { $, esc, BRL } = SB;
  const box = () => $('#ownerBox');
  const when = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const STATUS = ['novo', 'aceito', 'saiu p/ entrega', 'pronto p/ retirada', 'concluído', 'recusado'];
  let liveTimer = null, ordersCache = [];

  function toggleTab() {
    const btn = $('#ownerTabBtn'); if (!btn) return;
    btn.classList.toggle('hidden', !SB.isOwner);
    if (!SB.isOwner && btn.classList.contains('active')) $('#adminTabs [data-tab="dash"]').click();
  }
  SB.listeners.admin.push(toggleTab);
  toggleTab();

  document.addEventListener('sb:admintab', (e) => {
    clearInterval(liveTimer);
    if (e.detail !== 'dono' || !SB.isOwner) return;
    render();
    liveTimer = setInterval(() => { if (location.hash === '#admin' && !$('#tab-dono').classList.contains('hidden')) loadOverview(); }, 15000);
  });

  async function render() {
    box().innerHTML = `
      <div class="mx-hero"><h2>💎 Poder MDx</h2><p>Só você (dono do site) vê esta aba. Aqui você controla a equipe, o site inteiro e vê tudo o que acontece.</p></div>
      <div id="mxOverview"><p class="muted">Carregando…</p></div>
      <div class="mx-grid" style="margin-top:16px">
        <div class="adm-card mx-card"><h3>📢 Falar com todo mundo agora</h3>
          <form class="mx-form" id="mxNotice">
            <textarea name="text" rows="3" maxlength="300" placeholder="Ex.: Copão em dobro até meia-noite! 🔥" required></textarea>
            <button class="btn btn-yellow btn-sm">Mostrar na tela de quem está no site</button>
          </form>
          <p class="muted small" style="margin-top:10px">Aparece como janela na hora pra todo mundo que está com o site aberto.</p>
          <button class="btn btn-outline btn-sm" id="mxReload" style="margin-top:6px">🔄 Recarregar o site de todo mundo</button>
        </div>
        <div class="adm-card mx-card"><h3>🛠️ Modo manutenção</h3>
          <form class="mx-form" id="mxMaintForm">
            <label class="check"><input type="checkbox" name="on" /> Site em manutenção (clientes não conseguem pedir)</label>
            <textarea name="text" rows="2" maxlength="300" placeholder="Mensagem que os clientes vão ver"></textarea>
            <button class="btn btn-yellow btn-sm">Salvar</button>
          </form>
          <p class="muted small" style="margin-top:10px">A equipe logada continua usando o site normalmente.</p>
        </div>
      </div>
      <div class="adm-card mx-card" style="margin-top:16px"><h3>👥 Equipe (logins do painel)</h3>
        <ul class="adm-list mx-team" id="mxTeam"><li class="none">Carregando…</li></ul>
        <form class="row-gap" id="mxNewUser" style="margin-top:12px;flex-wrap:wrap">
          <input name="user" placeholder="login" maxlength="30" required style="flex:1;min-width:110px" />
          <input name="name" placeholder="nome" maxlength="40" style="flex:1;min-width:110px" />
          <input name="password" type="password" placeholder="senha (mín. 6)" minlength="6" required style="flex:1;min-width:110px" autocomplete="new-password" />
          <select name="role"><option value="staff">Funcionário</option><option value="admin">Admin</option></select>
          <button class="btn btn-yellow btn-sm">+ Criar login</button>
        </form>
        <button class="btn btn-ghost btn-sm" id="mxLogoutAll" style="margin-top:10px">🚪 Derrubar todo mundo da equipe (menos você)</button>
      </div>
      <div class="adm-card mx-card"><h3>🧾 Controle total dos pedidos</h3>
        <p class="muted small">Mude qualquer pedido para qualquer status ou apague um pedido.</p>
        <div class="table-wrap"><table class="mx-table" id="mxOrders"></table></div>
      </div>
      <div class="adm-card mx-card"><h3>🕵️ Registro de atividades da equipe</h3>
        <p class="muted small">Quem entrou no painel, quem errou a senha e tudo o que cada um mudou.</p>
        <div class="mx-audit" id="mxAudit"></div>
        <button class="btn btn-ghost btn-sm" id="mxAuditClear" style="margin-top:8px">Limpar registro</button>
      </div>
      <div class="adm-card mx-card mx-danger"><h3>☢️ Zona de perigo</h3>
        <div class="row-gap" style="flex-wrap:wrap">
          <button class="btn btn-outline btn-sm" id="mxBackup">💾 Baixar backup completo</button>
          <label class="btn btn-ghost btn-sm">♻️ Restaurar backup<input type="file" id="mxRestore" accept="application/json" hidden /></label>
          <button class="btn btn-ghost btn-sm" id="mxChatReset">💬 Zerar bans, silenciados e moderadores do chat</button>
          <button class="btn btn-danger btn-sm" id="mxClearOrders">🗑️ Apagar TODO o histórico de pedidos</button>
        </div>
      </div>`;
    bind();
    loadOverview(); loadTeam(); loadOrders(); loadAudit();
  }

  async function loadOverview() {
    let d; try { d = await SB.api('/api/admin/owner/overview'); } catch (err) { $('#mxOverview').innerHTML = `<p class="err">${esc(err.message)}</p>`; return; }
    const k = (t, v, sub, cls = '') => `<div class="kpi ${cls}"><small>${t}</small><b>${v}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
    const st = d.today.status;
    const maxV = Math.max(1, ...d.days.map((x) => x.uniq));
    $('#mxOverview').innerHTML = `
      <div class="kpis">
        ${k('<span class="mx-live"><i></i>No site agora</span>', d.live.tabs, d.live.chat + ' no bate-papo', 'hl')}
        ${k('Visitantes hoje', d.today.uniq, d.today.views + ' acessos')}
        ${k('Pedidos hoje', d.today.orders, BRL(d.today.revenue) + ' vendidos')}
        ${k('Conversão hoje', d.today.uniq ? Math.round(d.today.orders / d.today.uniq * 1000) / 10 + '%' : '—', 'visitante → pedido')}
      </div>
      <div class="mx-grid">
        <div class="adm-card mx-card"><h3>🔻 Funil de hoje</h3><div class="mx-funnel">
          <div><span>👀 Pessoas que abriram o site</span><b>${d.today.uniq}</b></div>
          <div><span>🛒 Fizeram pedido</span><b>${d.today.orders}</b></div>
          <div><span>🆕 Esperando aceitar</span><b>${st['novo']}</b></div>
          <div><span>✅ Aceitos / a caminho / prontos</span><b>${st['aceito'] + st['saiu p/ entrega'] + st['pronto p/ retirada']}</b></div>
          <div><span>🏁 Concluídos</span><b>${st['concluído']}</b></div>
          <div><span>❌ Recusados</span><b>${st['recusado']}</b></div>
        </div></div>
        <div class="adm-card mx-card"><h3>📈 Visitantes x pedidos (14 dias)</h3>
          <div class="col-chart">${d.days.map((x) => `<div class="col" title="${x.day.slice(8, 10)}/${x.day.slice(5, 7)}: ${x.uniq} visitante(s), ${x.views} acessos, ${x.orders} pedido(s)"><i style="height:${Math.round(x.uniq / maxV * 100)}%"></i><small>${x.day.slice(8, 10)}</small></div>`).join('')}</div>
          <table class="mx-table" style="margin-top:10px"><tr><th>Dia</th><th>Visitantes</th><th>Acessos</th><th>Pedidos</th><th>Vendidos</th></tr>
            ${d.days.slice(-7).reverse().map((x) => `<tr><td>${x.day.slice(8, 10)}/${x.day.slice(5, 7)}</td><td>${x.uniq}</td><td>${x.views}</td><td>${x.orders}</td><td>${x.done}</td></tr>`).join('')}</table>
          <p class="muted small">A contagem de visitantes começou agora, com esta atualização.</p>
        </div>
        <div class="adm-card mx-card"><h3>🖥️ Servidor</h3>
          <div class="mx-funnel">
            <div><span>Ligado há</span><b>${d.server.uptimeMin >= 60 ? Math.floor(d.server.uptimeMin / 60) + 'h ' + (d.server.uptimeMin % 60) + 'min' : d.server.uptimeMin + ' min'}</b></div>
            <div><span>Memória</span><b>${d.server.memMB} MB</b></div>
            <div><span>Banco de dados</span><b>${esc(d.server.storage)} • ${d.server.dbKB} KB</b></div>
            <div><span>Versão</span><b>${esc(d.server.build)}</b></div>
            <div><span>Produtos / pedidos / equipe</span><b>${d.counts.products} / ${d.counts.orders} / ${d.counts.team}</b></div>
            <div><span>Banidos / msgs no chat</span><b>${d.counts.bans} / ${d.counts.chatMsgs}</b></div>
          </div>
        </div>
      </div>`;
    const f = $('#mxMaintForm');
    if (f && !f.contains(document.activeElement)) { f.on.checked = !!d.maintenance.on; f.text.value = d.maintenance.text || ''; }
  }

  async function loadTeam() {
    try {
      const { team } = await SB.api('/api/admin/owner/team');
      $('#mxTeam').innerHTML = team.map((u) => `
        <li data-u="${esc(u.user)}">
          <span>${u.role === 'admin' ? '👑' : '📋'} <b>${esc(u.name)}</b> <small>login: ${esc(u.user)}</small>
            ${u.owner ? '<span class="mx-tag own">💎 dono</span>' : `<span class="mx-tag">${u.role === 'admin' ? 'admin' : 'funcionário'}</span>`}${u.active ? '' : '<span class="mx-tag off">desativado</span>'}</span>
          <span class="row-actions">
            <button class="btn btn-sm btn-ghost" data-t="pw">🔑 Senha</button>
            <button class="btn btn-sm btn-ghost" data-t="name">✏️ Nome</button>
            ${u.owner ? '' : `
            <button class="btn btn-sm btn-ghost" data-t="role">${u.role === 'admin' ? '⬇️ Virar funcionário' : '⬆️ Virar admin'}</button>
            <button class="btn btn-sm btn-ghost" data-t="logout">🚪 Derrubar</button>
            <button class="btn btn-sm btn-ghost" data-t="active">${u.active ? '⛔ Desativar' : '✅ Ativar'}</button>
            <button class="btn btn-sm btn-danger" data-t="del">🗑️</button>`}
          </span>
        </li>`).join('');
      $('#mxTeam')._team = team;
    } catch (err) { $('#mxTeam').innerHTML = `<li class="none">${esc(err.message)}</li>`; }
  }

  async function loadOrders() {
    try {
      const { orders } = await SB.api('/api/admin/orders?all=1');
      ordersCache = orders.slice(0, 60);
      $('#mxOrders').innerHTML = `<tr><th>Pedido</th><th>Quando</th><th>Cliente</th><th>Total</th><th>Status</th><th></th></tr>` + (ordersCache.map((o) => `
        <tr data-o="${esc(o.id)}"><td>#${esc(o.id)}</td><td>${when(o.at)}</td><td>${esc(o.customer || '')}</td><td>${BRL(o.total)}</td>
        <td><select data-st>${STATUS.map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
        <td><button class="icon-btn danger" data-del title="Apagar pedido">🗑️</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">Nenhum pedido.</td></tr>');
    } catch (err) { $('#mxOrders').innerHTML = `<tr><td class="err">${esc(err.message)}</td></tr>`; }
  }

  async function loadAudit() {
    try {
      const { audit } = await SB.api('/api/admin/owner/audit');
      $('#mxAudit').innerHTML = audit.length ? audit.map((a) => `<div><b>${esc(a.who)}</b> ${esc(a.action)} <small>• ${when(a.at)}</small></div>`).join('') : '<p class="muted">Nada registrado ainda. A partir de agora tudo fica anotado aqui.</p>';
    } catch (err) { $('#mxAudit').innerHTML = `<p class="err">${esc(err.message)}</p>`; }
  }

  const ok = (m) => SB.toast(m, 'ok'), bad = (e) => SB.toast(e.message || e, 'bad');

  function bind() {
    $('#mxNotice').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { const r = await SB.api('/api/admin/owner/notice', { method: 'POST', body: { text: e.target.text.value } }); e.target.reset(); ok(`📢 Aviso enviado para ${r.sent} tela(s)`); } catch (err) { bad(err); }
    });
    $('#mxReload').addEventListener('click', async () => {
      if (!(await SB.confirm('Recarregar a página de todo mundo que está no site agora?', 'Recarregar', false))) return;
      try { const r = await SB.api('/api/admin/owner/reload', { method: 'POST' }); ok(`🔄 ${r.sent} tela(s) vão recarregar`); } catch (err) { bad(err); }
    });
    $('#mxMaintForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await SB.api('/api/admin/owner/maintenance', { method: 'PUT', body: { on: e.target.on.checked, text: e.target.text.value } });
        SB.store.settings.maintenance = r.maintenance; ok(r.maintenance.on ? '🛠️ Site em manutenção' : '🟢 Site liberado para os clientes');
      } catch (err) { bad(err); }
    });

    $('#mxNewUser').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      try { await SB.api('/api/admin/owner/team', { method: 'POST', body: { user: f.user.value, name: f.name.value, password: f.password.value, role: f.role.value } }); f.reset(); ok('👤 Login criado'); loadTeam(); } catch (err) { bad(err); }
    });
    $('#mxTeam').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-t]'); if (!b) return;
      const login = b.closest('[data-u]').dataset.u;
      const u = ($('#mxTeam')._team || []).find((x) => x.user === login); if (!u) return;
      const put = (body) => SB.api('/api/admin/owner/team/' + encodeURIComponent(login), { method: 'PUT', body });
      try {
        const t = b.dataset.t;
        if (t === 'pw') {
          const pw = prompt(`Nova senha para ${u.name} (mínimo 6):`); if (!pw) return;
          const r = await put({ password: pw }); if (r.token) SB.setAdmin(r.token, SB.team);
          ok('🔑 Senha trocada' + (u.owner ? '' : ' — a pessoa precisa entrar de novo'));
        }
        if (t === 'name') { const n = (prompt('Novo nome:', u.name) || '').trim(); if (!n) return; const r = await put({ name: n }); if (r.token) SB.setAdmin(r.token, Object.assign({}, SB.team, { name: n })); ok('Nome salvo'); }
        if (t === 'role') { await put({ role: u.role === 'admin' ? 'staff' : 'admin' }); ok('Cargo alterado'); }
        if (t === 'logout') { await put({ logout: true }); ok(`🚪 ${u.name} foi desconectado(a)`); }
        if (t === 'active') { await put({ active: !u.active }); ok(u.active ? '⛔ Login desativado' : '✅ Login ativado'); }
        if (t === 'del') {
          if (!(await SB.confirm(`Apagar o login "${u.user}" de vez?`, 'Apagar'))) return;
          await SB.api('/api/admin/owner/team/' + encodeURIComponent(login), { method: 'DELETE' }); ok('Login apagado');
        }
        loadTeam(); loadAudit();
      } catch (err) { bad(err); }
    });
    $('#mxLogoutAll').addEventListener('click', async () => {
      if (!(await SB.confirm('Desconectar todos da equipe (menos você)? Eles vão precisar entrar de novo.', 'Desconectar'))) return;
      try { await SB.api('/api/admin/owner/logout-all', { method: 'POST' }); ok('🚪 Todo mundo foi desconectado'); } catch (err) { bad(err); }
    });

    $('#mxOrders').addEventListener('change', async (e) => {
      const sel = e.target.closest('[data-st]'); if (!sel) return;
      const id = sel.closest('[data-o]').dataset.o;
      try { await SB.api('/api/admin/owner/orders/' + encodeURIComponent(id), { method: 'PUT', body: { status: sel.value } }); ok(`Pedido #${id}: ${sel.value}`); loadOverview(); } catch (err) { bad(err); loadOrders(); }
    });
    $('#mxOrders').addEventListener('click', async (e) => {
      if (!e.target.closest('[data-del]')) return;
      const id = e.target.closest('[data-o]').dataset.o;
      if (!(await SB.confirm(`Apagar o pedido #${id}?`, 'Apagar'))) return;
      try { await SB.api('/api/admin/owner/orders/' + encodeURIComponent(id), { method: 'DELETE' }); ok('Pedido apagado'); loadOrders(); loadOverview(); } catch (err) { bad(err); }
    });

    $('#mxAuditClear').addEventListener('click', async () => {
      if (!(await SB.confirm('Limpar o registro de atividades?', 'Limpar'))) return;
      try { await SB.api('/api/admin/owner/audit', { method: 'DELETE' }); loadAudit(); } catch (err) { bad(err); }
    });

    $('#mxBackup').addEventListener('click', () => $('#backupBtn').click());
    $('#mxRestore').addEventListener('change', (e) => {
      const r = $('#restoreInput'); const dt = new DataTransfer();
      if (e.target.files[0]) { dt.items.add(e.target.files[0]); r.files = dt.files; r.dispatchEvent(new Event('change')); }
      e.target.value = '';
    });
    $('#mxChatReset').addEventListener('click', async () => {
      if (!(await SB.confirm('Desbanir todo mundo, tirar todos os silenciados e remover todos os moderadores do chat?', 'Zerar'))) return;
      try { await SB.api('/api/admin/owner/chat-reset', { method: 'POST' }); ok('💬 Chat zerado'); } catch (err) { bad(err); }
    });
    $('#mxClearOrders').addEventListener('click', async () => {
      if (!(await SB.confirm('Apagar TODO o histórico de pedidos? Não dá pra desfazer (baixe um backup antes).', 'Apagar tudo'))) return;
      try { await SB.api('/api/admin/orders', { method: 'DELETE' }); ok('Histórico apagado'); loadOrders(); loadOverview(); } catch (err) { bad(err); }
    });
  }
})();
