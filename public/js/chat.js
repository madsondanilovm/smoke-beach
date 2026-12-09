/* =========================================================
   SMOKE — Bate-papo global (SSE)
   Coroas: 👑 ouro = admin (equipe logada) • prata = moderador (silencia e bane) • bronze = sub-moderador (só silencia)
   ========================================================= */
(function () {
  'use strict';
  const { $, $$, esc } = window.SB;
  const SB = window.SB;

  // identificador fixo do navegador (usado para ban/silenciar/poder)
  let myUid = localStorage.getItem('sb_uid');
  if (!myUid || !/^[a-z0-9]{8,40}$/i.test(myUid)) {
    myUid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('sb_uid', myUid);
  }

  const state = { sid: sessionStorage.getItem('sb_sid') || '', me: null, es: null, online: [], retry: 0, muted: null };
  const COLORS = ['#ffd23f', '#19d3c5', '#ff7eb6', '#7fb7ff', '#ff9a3c', '#8bd450', '#c79bff', '#ff6b6b'];
  const colorOf = (n) => { let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
  const fmtTime = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const roleIcon = (r) => (r === 'admin' ? '<span class="crown c-gold" title="Admin">👑</span>' : r === 'mod' ? '<span class="crown c-silver" title="Moderador">👑</span>' : r === 'submod' ? '<span class="crown c-bronze" title="Sub-moderador">👑</span>' : '');
  const RANK = { user: 0, submod: 1, mod: 2, admin: 3 };
  // loja oficial (login smoke): nome colorido + selo
  // 💻 selo PROGRAMADOR: o criador do site (nome branco brilhando)
  const nickHtml = (nick, official, dev) => dev ? `<span class="dev-wrap"><span class="nick-dev">${esc(nick)}</span><span class="badge-dev" title="Programador e criador do site">programador do site</span></span>` : official ? `<span class="nick-official">${esc(nick)}</span><span class="badge-official" title="Conta oficial da loja">✔ OFICIAL</span>` : esc(nick);
  const roleTxt = (r) => { const n = state.me ? state.me.nick : ''; return state.me && state.me.dev ? '👑 ' + n + ' • 💻 programador' : r === 'admin' ? '👑 ' + n + ' • equipe' : r === 'mod' ? '🥈 ' + n + ' • moderador' : r === 'submod' ? '🥉 ' + n + ' • sub-mod' : 'você é ' + n; };
  function staffUi() {
    const r = state.me ? state.me.role : 'user';
    $('#clearChat').classList.toggle('hidden', r !== 'admin');
    $('#announceWrap').classList.toggle('hidden', r !== 'admin');
    $('#chatLists').classList.toggle('hidden', !RANK[r]);
  }

  $('#nickInput').value = localStorage.getItem('sb_nick') || '';

  function updateAdminHint() {
    $('#joinAdminHint').innerHTML = SB.isTeam
      ? '👑 Você entra com a coroa de admin, sem precisar digitar nome.'
      : 'É da equipe? <a href="#admin" style="color:var(--yellow)">Entre com seu login 🔐</a>';
    // equipe não digita nome: entra direto com o nome dela
    const names = { karen: 'Karen', juninho: 'Juninho', madsondanilo: 'Madson Danilo', smoke: 'Smoke' };
    const nm = SB.isTeam && SB.team ? (names[SB.team.user] || SB.team.name) : '';
    $('#teamJoin').classList.toggle('hidden', !SB.isTeam);
    $('#joinForm').classList.toggle('hidden', !!SB.isTeam);
    $('#teamJoin').textContent = `👑 Entrar no chat como ${nm}`;
  }
  SB.listeners.admin.push(() => {
    updateAdminHint();
    // se logou/deslogou como admin com o chat aberto, reconecta com o novo cargo
    if (state.me && ((SB.isTeam && state.me.role !== 'admin') || (!SB.isTeam && state.me.role === 'admin'))) {
      rejoin();
    }
  });
  updateAdminHint();

  /* ---------- Entrar ---------- */
  async function join(nick) {
    const err = $('#joinErr'); err.textContent = '';
    try {
      const r = await SB.api('/api/chat/join', { method: 'POST', body: { nick, uid: myUid, adminToken: SB.adminToken || undefined } });
      state.sid = r.sid;
      sessionStorage.setItem('sb_sid', r.sid);
      localStorage.setItem('sb_nick', r.nick);
      connect();
      return true;
    } catch (e) {
      err.textContent = e.message;
      return false;
    }
  }
  async function rejoin() {
    const nick = (state.me && state.me.nick) || localStorage.getItem('sb_nick');
    disconnect(true);
    if (nick) await join(nick);
  }

  // ao tocar no campo, a página não pode rolar (só o teclado sobe)
  $('#chatText').addEventListener('focus', () => { [0, 120, 350].forEach((t) => setTimeout(() => { if (window.scrollY) window.scrollTo(0, 0); }, t)); });
  $('#teamJoin').addEventListener('click', async () => { const b = $('#teamJoin'); b.disabled = true; await join('equipe'); b.disabled = false; });
  $('#joinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nick = $('#nickInput').value.trim();
    if (nick.length < 3) { $('#joinErr').textContent = 'O nickname precisa ter pelo menos 3 caracteres.'; return; }
    const btn = e.submitter || $('#joinForm button'); btn.disabled = true;
    await join(nick);
    btn.disabled = false;
  });

  /* ---------- Conexão ---------- */
  function connect() {
    if (state.es) state.es.close();
    $('#chatStatus').textContent = 'conectando…';
    const es = new EventSource('/api/chat/stream?sid=' + encodeURIComponent(state.sid));
    state.es = es;

    es.addEventListener('init', (ev) => {
      const d = JSON.parse(ev.data);
      state.me = d.me; state.retry = 0;
      localStorage.setItem('smk_in_chat', '1');
      setMuted(d.me.muted);
      $('#chatJoin').classList.add('hidden');
      $('#chatRoom').classList.remove('hidden');
      $('#chatStatus').textContent = roleTxt(d.me.role);
      staffUi();
      $('#chatMsgs').innerHTML = '';
      d.history.forEach((m) => addMsg(m, false));
      renderUsers(d.online);
      scrollBottom(true);
    });
    es.addEventListener('message', (ev) => addMsg(JSON.parse(ev.data), true));
    es.addEventListener('presence', (ev) => renderUsers(JSON.parse(ev.data)));
    es.addEventListener('deleted', (ev) => { const { id } = JSON.parse(ev.data); const el = document.querySelector(`[data-mid="${CSS.escape(id)}"]`); if (el) el.remove(); });
    es.addEventListener('cleared', () => { $('#chatMsgs').innerHTML = ''; });
    es.addEventListener('me', (ev) => {
      const d = JSON.parse(ev.data);
      if ('muted' in d) setMuted(d.muted);
      if (d.role) {
        state.me.role = d.role;
        $('#chatStatus').textContent = roleTxt(d.role); staffUi();
        if (d.role === 'mod') SB.toast('🥈 Você agora é MODERADOR do bate-papo!', 'ok');
        if (d.role === 'submod') SB.toast('🥉 Você agora é SUB-MODERADOR do bate-papo!', 'ok');
        if (d.role === 'user') SB.toast('Seu poder no bate-papo foi removido.');
      }
    });
    es.addEventListener('kicked', (ev) => {
      const { reason } = JSON.parse(ev.data);
      disconnect(false);
      $('#joinErr').textContent = reason;
      SB.toast(reason, 'bad');
    });
    es.onerror = () => {
      if (!state.sid) return;
      $('#chatStatus').textContent = 'reconectando…';
      // se a sessão expirou (servidor reiniciou), entra de novo automaticamente
      if (es.readyState === EventSource.CLOSED) {
        state.retry++;
        if (state.retry > 5) { disconnect(false); $('#joinErr').textContent = 'Conexão perdida. Entre novamente.'; return; }
        setTimeout(() => { if (state.sid) rejoin(); }, 1500 * state.retry);
      }
    };
  }

  function disconnect(silent) {
    if (state.es) { state.es.close(); state.es = null; }
    if (state.sid && !silent) navigator.sendBeacon && navigator.sendBeacon('/api/chat/leave', new Blob([JSON.stringify({ sid: state.sid })], { type: 'application/json' }));
    state.sid = ''; state.me = null;
    sessionStorage.removeItem('sb_sid');
    $('#chatRoom').classList.add('hidden');
    $('#chatJoin').classList.remove('hidden');
  }

  // só sai do chat quem tocar em "Sair"; minimizar ou trocar de app não tira ninguém
  $('#leaveChat').addEventListener('click', () => { localStorage.removeItem('smk_in_chat'); disconnect(false); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !state.sid) return;
    if (!state.es || state.es.readyState === 2) connect(); // voltou pro site: reconecta na hora
  });

  // reconecta automaticamente se já tinha entrado nesta aba
  document.addEventListener('sb:route', (e) => {
    if (e.detail === 'chat' && !state.es) {
      if (state.sid) connect();
      else if (localStorage.getItem('smk_in_chat') && (SB.isTeam || localStorage.getItem('sb_nick'))) join(SB.isTeam ? 'equipe' : localStorage.getItem('sb_nick'));
    }
  });

  /* ---------- Mensagens ---------- */
  function scrollBottom(force) {
    const box = $('#chatMsgs');
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    if (force || near) box.scrollTop = box.scrollHeight;
  }

  function linkify(text) {
    return esc(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener nofollow" style="color:var(--aqua);text-decoration:underline">$1</a>');
  }

  function addMsg(m, live) {
    const box = $('#chatMsgs');
    const el = document.createElement('div');
    el.dataset.mid = m.id;
    if (m.type === 'system') {
      el.className = 'sys';
      el.textContent = m.text;
      // junta "entrou/saiu" repetidos da mesma pessoa numa linha só
      const pm = /^(?:[👑🥈🥉] )?(.+) (entrou no|saiu do) bate-papo$/u.exec(m.text);
      if (pm) {
        let prev = box.lastElementChild;
        while (prev && prev.classList.contains('sys')) {
          const before = prev.previousElementSibling;
          const q = /^(?:[👑🥈🥉] )?(.+) (entrou no|saiu do) bate-papo$/u.exec(prev.textContent);
          if (q && q[1] === pm[1]) prev.remove();
          prev = before;
        }
      }
    } else {
      const mine = state.me && m.sid === state.me.sid;
      const canDel = state.me && (state.me.role === 'admin' || (state.me.role === 'mod' && (RANK[m.role] || 0) < RANK.mod));
      el.className = m.type === 'announce' ? 'announce' : `msg ${mine ? 'mine' : ''} r-${m.role}-msg${m.official ? ' official-msg' : ''}${m.dev ? ' dev-msg' : ''}`;
      el.innerHTML = `
        <span class="who r-${esc(m.role)}" data-sid="${esc(m.sid)}" data-nick="${esc(m.nick)}">${roleIcon(m.role)}${m.type === 'announce' ? '📢 ' : ''}${nickHtml(m.nick, m.official, m.dev)}</span><span class="time">${fmtTime(m.at)}</span>
        <div class="txt">${linkify(m.text)}</div>
        ${canDel ? '<button class="del" title="Apagar mensagem">🗑️</button>' : ''}`;
    }
    box.appendChild(el);
    while (box.children.length > 200) box.firstChild.remove();
    scrollBottom(!live || (state.me && m.sid === state.me.sid));
  }

  $('#chatMsgs').addEventListener('click', async (e) => {
    const del = e.target.closest('.del');
    if (del) {
      const id = del.closest('[data-mid]').dataset.mid;
      try { await mod('delete', null, { messageId: id }); } catch (err) { SB.toast(err.message, 'bad'); }
      return;
    }
    const who = e.target.closest('.who');
    if (who) openUser(who.dataset.sid, who.dataset.nick);
  });

  $('#chatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = $('#chatText');
    const text = inp.value.trim();
    if (!text || !state.sid) return;
    inp.value = '';
    $('#emojiPop').classList.add('hidden');
    try {
      await SB.api('/api/chat/send', { method: 'POST', body: { sid: state.sid, text, announce: $('#announceChk').checked } });
      $('#announceChk').checked = false;
    } catch (err) {
      inp.value = text;
      SB.toast(err.message, 'bad');
      if (/Sessão expirada/.test(err.message)) rejoin();
    }
  });

  /* ---------- Emojis ---------- */
  const EMOJIS = ['😎', '🔥', '💨', '🚬', '💀', '🌙', '🥤', '🍹', '🥃', '🍺', '🧊', '🍉', '🥥', '🍓', '🍋', '🚤', '🛥️', '🏄', '🎧', '🎶', '💃', '🕺', '😂', '🤣', '😍', '🥰', '😜', '🤙', '👊', '🙌', '👑', '💯'];
  $('#emojiPop').innerHTML = EMOJIS.map((e) => `<button type="button">${e}</button>`).join('');
  $('#emojiBtn').addEventListener('click', () => $('#emojiPop').classList.toggle('hidden'));
  $('#emojiPop').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const inp = $('#chatText'); inp.value += b.textContent; inp.focus();
  });

  /* ---------- Usuários online ---------- */
  function renderUsers(list) {
    state.online = list;
    $('#onlineCount').textContent = list.length;
    $('#onlineCount2').textContent = list.length;
    $('#onlineStrip').innerHTML = `<span class="os-count"><i></i>${list.length} online</span>` + list.map((u) => `
      <button type="button" class="os-chip ${state.me && u.sid === state.me.sid ? 'me' : ''} ${u.official ? 'off' : ''} ${u.dev ? 'dev' : ''}" data-sid="${esc(u.sid)}" data-nick="${esc(u.nick)}">
        ${u.official ? '' : `<span class="av" style="background:${colorOf(u.nick)}">${esc(u.nick.slice(0, 1).toUpperCase())}</span>`}${roleIcon(u.role)}${nickHtml(u.nick, u.official, u.dev)}${u.muted ? ' 🔇' : ''}
      </button>`).join('');
    $('#userList').innerHTML = list.map((u) => `
      <li data-sid="${esc(u.sid)}" data-nick="${esc(u.nick)}" class="${state.me && u.sid === state.me.sid ? 'me' : ''}">
        <span class="av" style="background:${colorOf(u.nick)}">${esc(u.nick.slice(0, 2).toUpperCase())}</span>
        <span class="nm">${roleIcon(u.role)} ${nickHtml(u.nick, u.official, u.dev)}</span>
        ${u.muted ? '<span title="Silenciado">🔇</span>' : ''}
      </li>`).join('');
  }
  $('#onlineStrip').addEventListener('click', (e) => { const c = e.target.closest('.os-chip'); if (c) openUser(c.dataset.sid, c.dataset.nick); });
  $('#userList').addEventListener('click', (e) => {
    const li = e.target.closest('li'); if (!li) return;
    openUser(li.dataset.sid, li.dataset.nick);
  });
  // lista de quem está online (no celular abre por cima, com fundo escurecido)
  const usersOpen = (on) => { $('#chatUsers').classList.toggle('open', on); $('#usersBg').classList.toggle('on', on); };
  $('#toggleUsers').addEventListener('click', () => usersOpen(!$('#chatUsers').classList.contains('open')));
  $('#closeUsers').addEventListener('click', () => usersOpen(false));
  $('#usersBg').addEventListener('click', () => usersOpen(false));
  $('#userList').addEventListener('click', () => { if (innerWidth <= 760) usersOpen(false); });

  /* ---------- Silenciado ---------- */
  let muteTimer;
  function setMuted(m) {
    state.muted = m;
    clearTimeout(muteTimer);
    const b = $('#muteBanner');
    if (!m) { b.classList.add('hidden'); $('#chatText').disabled = false; $('#chatText').placeholder = 'Digite sua mensagem…'; return; }
    b.classList.remove('hidden');
    b.textContent = m.until === 0 ? '🔇 Você foi silenciado no bate-papo.' : `🔇 Você está silenciado até ${fmtTime(m.until)}.`;
    $('#chatText').disabled = true;
    $('#chatText').placeholder = 'Você está silenciado';
    if (m.until) muteTimer = setTimeout(() => setMuted(null), Math.max(0, m.until - Date.now()) + 500);
  }

  /* ---------- Moderação ---------- */
  async function mod(action, target, extra = {}) {
    return SB.api('/api/chat/mod', { method: 'POST', body: Object.assign({ sid: state.sid, action, target }, extra) });
  }

  function openUser(sid, nick) {
    const u = state.online.find((x) => x.sid === sid);
    const me = state.me;
    const isMe = me && sid === me.sid;
    const myRank = me ? RANK[me.role] || 0 : 0;
    const role = u ? u.role : null;
    let actions = '';
    if (!u) actions = '<p class="muted" style="text-align:center">Esse usuário não está mais online.</p>';
    else if (isMe) actions = '<p class="muted" style="text-align:center">Esse é você 😎</p>';
    else if (myRank > 0 && myRank > (RANK[role] || 0)) {
      actions = `
        <input id="umReason" maxlength="120" placeholder="Motivo (opcional)" />
        <h4 style="margin:6px 0 0">🔇 Silenciar</h4>
        <div class="mute-opts">
          ${u.muted ? '<button class="btn btn-sm btn-ghost" data-a="unmute">🔊 Tirar silêncio</button>' : ''}
          <button class="btn btn-sm btn-ghost" data-a="mute" data-min="5">5 min</button>
          <button class="btn btn-sm btn-ghost" data-a="mute" data-min="30">30 min</button>
          <button class="btn btn-sm btn-ghost" data-a="mute" data-min="120">2 horas</button>
          <button class="btn btn-sm btn-ghost" data-a="mute" data-min="0">Permanente</button>
        </div>
        ${myRank >= RANK.mod ? `<button class="btn btn-ghost" data-a="kick">👢 Expulsar do chat</button>
        <button class="btn btn-danger" data-a="ban">⛔ Banir do bate-papo</button>` : '<p class="muted small" style="text-align:center">🥉 Sub-moderador pode só silenciar.</p>'}
        ${me.role === 'admin' ? `<h4 style="margin:8px 0 0">👑 Dar poder</h4>
        <div class="mute-opts">
          ${role !== 'mod' ? '<button class="btn btn-sm btn-ghost pw-silver" data-a="promote"><i class="crown c-silver">👑</i> Moderador</button>' : ''}
          ${role !== 'submod' ? '<button class="btn btn-sm btn-ghost pw-bronze" data-a="promote_sub"><i class="crown c-bronze">👑</i> Sub-moderador</button>' : ''}
          ${role === 'mod' || role === 'submod' ? '<button class="btn btn-sm btn-outline" data-a="demote">Tirar o poder</button>' : ''}
        </div>
        <p class="muted small">Moderador (coroa prata): silencia, expulsa e bane. Sub-moderador (coroa bronze): só silencia.</p>` : ''}`;
    } else if (u && u.dev) actions = '<p class="muted" style="text-align:center">💻 Programador e criador do site da Smoke</p>';
    else if (role === 'admin') actions = '<p class="muted" style="text-align:center">👑 Administrador da Smoke</p>';
    else if (role === 'mod') actions = '<p class="muted" style="text-align:center">🥈 Moderador do bate-papo</p>';
    else if (role === 'submod') actions = '<p class="muted" style="text-align:center">🥉 Sub-moderador do bate-papo</p>';

    SB.openModal(`
      <div class="user-menu">
        <div class="um-head">
          <div class="av" style="width:64px;height:64px;border-radius:50%;margin:0 auto 10px;display:grid;place-items:center;font-weight:800;font-size:1.3rem;color:#1a1100;background:${colorOf(nick || '?')}">${esc((nick || '?').slice(0, 2).toUpperCase())}</div>
          <b>${roleIcon(role)} ${nickHtml(nick, u && u.official, u && u.dev)}</b>
        </div>
        ${actions}
        <button class="btn btn-ghost" data-close>Fechar</button>
      </div>`, (m) => {
      $$('[data-a]', m).forEach((b) => b.addEventListener('click', async () => {
        const a = b.dataset.a;
        const reason = ($('#umReason', m) || {}).value || '';
        if (a === 'ban' && !(await SB.confirm(`Banir ${nick} do bate-papo?`, 'Banir'))) return;
        try {
          await mod(a, sid, { reason, minutes: b.dataset.min });
          SB.closeModal();
          SB.toast('Feito ✅', 'ok');
        } catch (err) { SB.toast(err.message, 'bad'); }
      }));
    });
  }

  /* ---------- lista de banidos e silenciados (admin, moderador e sub-moderador) ---------- */
  async function openLists() {
    let d; try { d = await SB.api('/api/chat/lists', { method: 'POST', body: { sid: state.sid } }); } catch (e) { SB.toast(e.message, 'bad'); return; }
    const r = RANK[state.me.role] || 0;
    const until = (m) => (m.until === 0 ? 'permanente' : 'até ' + fmtTime(m.until));
    SB.openModal(`
      <div class="modal-body chat-lists">
        <h3>🔇 Silenciados (${d.mutes.length})</h3>
        <ul class="adm-list">${d.mutes.map((m) => `<li><span><b>${esc(m.nick)}</b><small>${until(m)} • por ${esc(m.by || '—')}${m.reason ? ' • ' + esc(m.reason) : ''}</small></span><button class="btn btn-sm btn-ghost" data-um="${esc(m.uid)}">🔊 Liberar</button></li>`).join('') || '<li class="muted">Ninguém silenciado.</li>'}</ul>
        <h3>⛔ Banidos (${d.bans.length})</h3>
        <ul class="adm-list">${d.bans.map((b) => `<li><span><b>${esc(b.nick)}</b><small>por ${esc(b.by || '—')}${b.reason ? ' • ' + esc(b.reason) : ''} • ${new Date(b.at).toLocaleDateString('pt-BR')}</small></span>${r >= RANK.mod ? `<button class="btn btn-sm btn-ghost" data-ub="${esc(b.id)}">Desbanir</button>` : ''}</li>`).join('') || '<li class="muted">Ninguém banido.</li>'}</ul>
        <h3>👑 Equipe do chat</h3>
        <ul class="adm-list">${d.mods.map((x) => `<li><span>${roleIcon(x.level)} <b>${esc(x.nick)}</b><small>${x.level === 'mod' ? 'Moderador' : 'Sub-moderador'}</small></span></li>`).join('') || '<li class="muted">Nenhum moderador ainda.</li>'}</ul>
        <button class="btn btn-ghost btn-block" data-close>Fechar</button>
      </div>`, (m) => {
      m.addEventListener('click', async (e) => {
        const um = e.target.closest('[data-um]'), ub = e.target.closest('[data-ub]'); if (!um && !ub) return;
        try {
          if (um) await mod('unmute', undefined, { uid: um.dataset.um });
          else await mod('unban', undefined, { banId: ub.dataset.ub });
          SB.toast('Feito ✅', 'ok'); SB.closeModal(); openLists();
        } catch (err) { SB.toast(err.message, 'bad'); }
      });
    });
  }
  $('#chatLists').addEventListener('click', openLists);

  $('#clearChat').addEventListener('click', async () => {
    if (!(await SB.confirm('Apagar todas as mensagens do bate-papo?', 'Limpar'))) return;
    try { await mod('clear'); } catch (err) { SB.toast(err.message, 'bad'); }
  });

  /* contador de online na home */
  SB.chatOnline = () => state.online.length;
})();
