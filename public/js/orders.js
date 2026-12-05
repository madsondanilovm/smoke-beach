/* =========================================================
   SMOKE — Pedidos dos clientes (tela da equipe)
   Atualiza sozinho, toca alarme e abre a janela de pedido novo
   até alguém ACEITAR ou RECUSAR. Aceitar dá baixa no estoque.
   ========================================================= */
(function () {
  'use strict';
  const SB = window.SB;
  const { $, $$, esc, BRL } = SB;

  let orders = [], filter = 'novo', timer = null, lastIds = null, busy = false;
  const ANDAMENTO = ['aceito', 'saiu p/ entrega', 'pronto p/ retirada'];
  const paraEntregar = (o) => o.mode === 'entrega' && (o.status === 'aceito' || o.status === 'saiu p/ entrega');
  const mapsUrl = (o) => o.loc ? `https://maps.google.com/?q=${o.loc.lat},${o.loc.lng}` : '';
  const ST = { novo: '🔔 Novo', aceito: '🍹 Aceito', 'saiu p/ entrega': '🛵 Saiu p/ entrega', 'pronto p/ retirada': '🏪 Pronto p/ retirada', 'concluído': '✅ Concluído', recusado: '❌ Recusado' };
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
  const wa = (phone, text) => 'https://wa.me/' + (String(phone).length <= 11 ? '55' : '') + phone + '?text=' + encodeURIComponent(text);
  const first = (n) => String(n || '').trim().split(/\s+/)[0] || '';

  /* ---------- som do alarme (precisa de um toque para liberar no celular) ---------- */
  let actx = null;
  const soundOn = () => localStorage.getItem('smk_sound') !== 'off';
  function unlock() {
    try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch {}
    updSoundBtn();
  }
  function beep() {
    if (!soundOn() || !actx) return;
    const t = actx.currentTime;
    [0, 0.22, 0.44].forEach((d, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'square'; o.frequency.value = i === 2 ? 1320 : 990;
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.35, t + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.18);
      o.connect(g); g.connect(actx.destination); o.start(t + d); o.stop(t + d + 0.2);
    });
    try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch {}
  }
  function updSoundBtn() {
    const b = $('#opSound'); if (!b) return;
    const ready = actx && actx.state === 'running';
    b.textContent = !soundOn() ? '🔕 Som desligado' : ready ? '🔔 Som ligado' : '🔔 Ativar som';
    b.classList.toggle('btn-yellow', soundOn() && !ready);
    b.classList.toggle('btn-ghost', !(soundOn() && !ready));
  }
  $('#opSound').addEventListener('click', () => {
    if (actx && actx.state === 'running' && soundOn()) localStorage.setItem('smk_sound', 'off');
    else { localStorage.setItem('smk_sound', 'on'); unlock(); beep(); }
    updSoundBtn();
  });
  ['click', 'touchend', 'keydown'].forEach((ev) => document.addEventListener(ev, () => { if (SB.isTeam && soundOn()) unlock(); }, { passive: true }));

  /* ---------- tela sempre acesa enquanto a tela de pedidos estiver aberta ---------- */
  let lock = null;
  async function keepAwake(on) {
    try {
      if (on && !lock && 'wakeLock' in navigator && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
      if (!on && lock) { await lock.release(); lock = null; }
    } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (location.hash === '#pedidos') keepAwake(true); if (!document.hidden) poll(); });

  /* ---------- busca os pedidos ---------- */
  async function poll() {
    if (!SB.isTeam || busy) return;
    busy = true;
    try {
      const r = await SB.api('/api/admin/orders');
      orders = r.orders || [];
      SB.couriers = r.couriers || '';
      const novos = orders.filter((o) => o.status === 'novo');
      const ids = novos.map((o) => o.id);
      if (lastIds && ids.some((id) => !lastIds.includes(id))) SB.toast(`🔔 Pedido novo! #${ids.filter((id) => !lastIds.includes(id)).join(', #')}`, 'ok');
      lastIds = ids;
      $('#navPend').textContent = novos.length; $('#navPend').classList.toggle('hidden', !novos.length);
      document.title = novos.length ? `(${novos.length}) 🔔 Pedido novo — Smoke` : `${(SB.store.settings && SB.store.settings.storeName) || 'Smoke'} • Adega & Copão`;
      render();
      alarm(novos);
    } catch (e) {
      if (/login/i.test(e.message)) { SB.setAdmin(''); }
    }
    busy = false;
  }
  function start() { clearInterval(timer); if (!SB.isTeam) { alarm([]); return; } poll(); timer = setInterval(poll, 5000); }
  SB.listeners.admin.push(start);

  /* ---------- lista ---------- */
  function counts() {
    $('#cNovo').textContent = orders.filter((o) => o.status === 'novo').length;
    $('#cAnd').textContent = orders.filter((o) => ANDAMENTO.includes(o.status)).length;
    $('#cFeito').textContent = orders.filter((o) => o.status === 'concluído').length;
    $('#cEnt').textContent = orders.filter(paraEntregar).length;
  }
  function itemsHtml(o) {
    return o.items.map((i) => `<li><b>${i.qty}x</b> ${esc(i.name)}${(i.options || []).length ? ` <span class="op-opt">${i.options.map((x) => esc(x.label)).join(' • ')}</span>` : ''}${i.flavor ? ` <span class="op-opt">🧊 ${esc(i.flavor)}</span>` : ''}${i.note ? `<br><small>📝 ${esc(i.note)}</small>` : ''}<em>${BRL(i.unit * i.qty)}</em></li>`).join('');
  }
  function card(o) {
    const s = o.status, ent = o.mode === 'entrega';
    const btns = s === 'novo'
      ? `<button class="btn btn-accept" data-act="aceitar">✅ ACEITAR</button><button class="btn btn-danger" data-act="recusar">❌ Recusar</button>`
      : ANDAMENTO.includes(s)
        ? `${s === 'aceito' ? (ent ? '<button class="btn btn-yellow" data-act="saiu">🛵 Saiu p/ entrega</button>' : '<button class="btn btn-yellow" data-act="pronto">🏪 Pronto p/ retirada</button>') : ''}<button class="btn btn-wpp" data-act="concluir">✅ Concluir</button>${s === 'aceito' ? '<button class="btn btn-ghost btn-sm" data-act="recusar">Recusar</button>' : ''}`
        : '';
    const msg = s === 'novo' || s === 'aceito' ? `Olá, ${first(o.customer)}! Aqui é da Smoke! 💨 Seu pedido #${o.id} foi aceito e já está sendo preparado!`
      : s === 'saiu p/ entrega' ? `Olá, ${first(o.customer)}! Seu pedido #${o.id} da Smoke saiu para entrega 🛵`
        : s === 'pronto p/ retirada' ? `Olá, ${first(o.customer)}! Seu pedido #${o.id} está pronto para retirar na Smoke 💨`
          : `Olá, ${first(o.customer)}! Aqui é da Smoke! 💨 Sobre o seu pedido #${o.id}:`;
    return `
      <article class="op-card st-${esc(s.replace(/[^a-z]/g, ''))}" data-id="${esc(o.id)}">
        <div class="op-top"><b>#${esc(o.id)}</b><span class="op-st">${ST[s] || esc(s)}</span><small>${ago(o.at)}</small></div>
        <div class="op-cust"><b>👤 ${esc(o.customer)}</b>${o.phone ? ` • <a href="${esc(wa(o.phone, msg))}" target="_blank" rel="noopener">📱 ${esc(o.phone)}</a>` : ''}</div>
        <div class="op-mode ${ent ? 'ent' : 'ret'}">${ent ? '🛵 ENTREGA — ' + esc(o.address) : '🏪 RETIRADA NA LOJA'}</div>
        ${ent ? (o.loc ? `<a class="op-loc" href="${esc(mapsUrl(o))}" target="_blank" rel="noopener">📍 Ver localização fixa no mapa <small>(precisão ~${o.loc.acc || '?'} m)</small></a>` : '<small class="muted">📍 Cliente não enviou a localização</small>') : ''}
        <ul class="op-items">${itemsHtml(o)}</ul>
        ${o.note ? `<div class="op-note">📝 ${esc(o.note)}</div>` : ''}
        <div class="op-total"><span>💳 ${esc(o.payment)}${o.change ? ` (troco p/ ${esc(o.change)})` : ''}</span><b>${BRL(o.total)}</b></div>
        ${o.acceptedBy ? `<small class="muted">Aceito por ${esc(o.acceptedBy)}${o.updatedBy && o.updatedBy !== o.acceptedBy ? ` • atualizado por ${esc(o.updatedBy)}` : ''}</small>` : ''}
        ${o.refusedBy ? `<small class="muted">Recusado por ${esc(o.refusedBy)}${o.refuseReason ? ' — ' + esc(o.refuseReason) : ''}</small>` : ''}
        ${btns ? `<div class="op-btns">${btns}</div>` : ''}
        ${s !== 'novo' && s !== 'recusado' ? `<div class="op-notes"><button class="btn btn-ghost btn-sm" data-act="nota-conta">🧾 Nota contabilidade</button>${ent ? '<button class="btn btn-ghost btn-sm" data-act="nota-entregador">🛵 Nota entregador</button>' : ''}</div>` : ''}
        ${paraEntregar(o) ? '<button class="btn btn-courier" data-act="entregador">🛵 ENVIAR DADOS DO CLIENTE PARA O ENTREGADOR</button>' : ''}
      </article>`;
  }
  let opQ = '';
  const fold = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const matches = (o) => {
    if (!opQ) return true;
    const hay = fold([o.id, o.customer, o.phone, o.address, o.payment, o.note, ...o.items.map((i) => [i.name, i.flavor, i.note, ...(i.options || []).map((x) => x.label)].join(' '))].join(' '));
    return opQ.split(/\s+/).every((w) => hay.includes(w));
  };
  $('#opSearch').addEventListener('input', (e) => { opQ = fold(e.target.value.trim()); render(); });
  function render() {
    counts();
    // com busca: procura em todos os pedidos (qualquer status)
    if (opQ) {
      const found = orders.filter(matches);
      $('#opList').innerHTML = found.length ? `<p class="muted small op-found">🔍 ${found.length} pedido(s) encontrado(s) em todas as abas</p>` + found.map(card).join('') : '<div class="empty">Nenhum pedido com essa busca.</div>';
      return;
    }
    const list = orders.filter((o) => filter === 'novo' ? o.status === 'novo' : filter === 'andamento' ? ANDAMENTO.includes(o.status) : filter === 'feitos' ? o.status === 'concluído' : filter === 'entregador' ? paraEntregar(o) : o.status === 'recusado');
    const empty = { novo: '🙌 Nenhum pedido esperando. Assim que chegar, o alarme toca.', andamento: 'Nenhum pedido em andamento.', feitos: 'Nenhum pedido concluído ainda.', entregador: '🛵 Nenhuma entrega para mandar agora. Pedidos de entrega aceitos aparecem aqui.', recusado: 'Nenhum pedido recusado.' }[filter];
    $('#opList').innerHTML = list.length ? list.map(card).join('') : `<div class="empty">${empty}</div>`;
  }
  $('#opTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    filter = b.dataset.f; $$('#opTabs button').forEach((x) => x.classList.toggle('active', x === b)); render();
  });

  /* ---------- ações ---------- */
  /* ---------- enviar os dados do cliente para o entregador (pelo WhatsApp da Smoke) ---------- */
  function courierText(o) {
    return [
      `🛵 *ENTREGA — SMOKE*`,
      `Pedido: *#${o.id}*`,
      '',
      `👤 *Cliente:* ${o.customer}`,
      o.phone ? `📱 *WhatsApp do cliente:* ${o.phone}` : null,
      '',
      `🧾 *Pedido:*`,
      ...o.items.map((i) => `▪️ ${i.qty}x ${i.name}${(i.options || []).length ? ' (' + i.options.map((x) => x.label).join(' • ') + ')' : ''}${i.flavor ? ' • ' + (/^gelo/i.test(i.flavor) ? i.flavor : 'gelo ' + i.flavor) : ''}${i.note ? ' — obs: ' + i.note : ''}`),
      '',
      `📝 *Observação:* ${o.note || 'nenhuma'}`,
      `💳 *Pagamento:* ${o.payment}${o.change ? ` (levar troco para ${o.change})` : ''}`,
      `💰 *Total a receber:* ${BRL(o.total)}`,
      '',
      `🏠 *Endereço:* ${o.address}`,
      o.loc ? `📍 *Localização fixa:* ${mapsUrl(o)}` : '📍 Localização: o cliente não enviou (use o endereço)'
    ].filter((x) => x !== null).join('\n');
  }
  function parseCouriers() {
    return String(SB.couriers || '').split(/\n+/).map((l) => { const m = l.match(/^(.*?)[\s:–-]*([+\d][\d\s().-]{7,})\s*$/); if (!m) return null; const n = m[2].replace(/\D/g, ''); return n.length >= 10 ? { name: m[1].trim() || 'Entregador', phone: n.length <= 11 ? '55' + n : n } : null; }).filter(Boolean);
  }
  function openCourier(o) {
    const text = courierText(o), list = parseCouriers();
    const link = (phone) => 'https://wa.me/' + phone + '?text=' + encodeURIComponent(text);
    SB.openModal(`
      <div class="modal-body courier-box">
        <h3>🛵 Enviar para o entregador</h3>
        <p class="muted small">Abre o WhatsApp da Smoke com tudo pronto: cliente, pedido, observação, pagamento, endereço e localização.</p>
        <pre class="courier-prev">${esc(text)}</pre>
        ${list.length ? list.map((c) => `<a class="btn btn-wpp btn-block" href="${esc(link(c.phone))}" target="_blank" rel="noopener" data-sent>📲 Enviar para ${esc(c.name)}</a>`).join('') : '<p class="muted small">Nenhum entregador cadastrado ainda (os admins cadastram em 👑 Admin → 🏪 Loja).</p>'}
        <div class="courier-other"><input id="cxNum" inputmode="tel" placeholder="Outro número com DDD" /><button class="btn btn-yellow" id="cxGo">Enviar</button></div>
        <a class="btn btn-ghost btn-block" href="${esc('https://wa.me/?text=' + encodeURIComponent(text))}" target="_blank" rel="noopener" data-sent>Escolher o contato no WhatsApp</a>
        <button class="btn btn-ghost btn-block" data-copy>📋 Copiar mensagem</button>
        <button class="btn btn-ghost btn-block" data-close>Fechar</button>
      </div>`, (m) => {
      $('#cxGo', m).addEventListener('click', () => {
        let n = $('#cxNum', m).value.replace(/\D/g, ''); if (n.length < 10) { SB.toast('Digite o número com DDD', 'bad'); return; }
        if (n.length <= 11) n = '55' + n; window.open(link(n), '_blank'); sent();
      });
      m.querySelector('[data-copy]').addEventListener('click', async () => { try { await navigator.clipboard.writeText(text); SB.toast('Mensagem copiada ✅', 'ok'); } catch { prompt('Copie a mensagem:', text); } });
      $$('[data-sent]', m).forEach((a) => a.addEventListener('click', sent));
      // ao mandar pro entregador, o pedido passa a "saiu p/ entrega"
      function sent() { if (o.status === 'aceito') setTimeout(() => act(o.id, 'saiu', true), 400); SB.closeModal(); }
    });
  }

  async function act(id, action, quiet) {
    const o = orders.find((x) => x.id === id); if (!o) return;
    if (action === 'entregador') return openCourier(o);
    if (action === 'nota-conta') return SB.printNotes(o, 'conta');
    if (action === 'nota-entregador') return SB.printNotes(o, 'entregador');
    let reason;
    if (action === 'recusar') { reason = prompt(`Recusar o pedido #${id}? Diga o motivo (o cliente vai ver):`, 'Produto em falta'); if (reason === null) return; }
    try {
      const r = await SB.api('/api/admin/orders/' + id, { method: 'POST', body: { action, reason } });
      const i = orders.findIndex((x) => x.id === id); if (i >= 0) orders[i] = r.order;
      if (!quiet) SB.toast({ aceitar: '✅ Pedido aceito! Estoque atualizado.', recusar: 'Pedido recusado', saiu: '🛵 Saiu para entrega', pronto: '🏪 Pronto para retirada', concluir: '✅ Pedido concluído' }[action], 'ok');
      lastIds = orders.filter((x) => x.status === 'novo').map((x) => x.id);
      render(); alarm(orders.filter((x) => x.status === 'novo'));
      // avisa o cliente pelo WhatsApp (abre a conversa pronta)
      const no = r.order, ent = no.mode === 'entrega';
      if (action === 'aceitar' || (action === 'recusar' && no.phone)) {
        const text = action === 'aceitar'
          ? `Olá, ${first(no.customer)}! Aqui é da Smoke! 💨 Seu pedido #${id} foi ACEITO e já está sendo preparado! Total: ${BRL(no.total)}.`
          : `Olá, ${first(no.customer)}! Aqui é da Smoke. Infelizmente não conseguimos aceitar o seu pedido #${id}${reason ? ` (${reason})` : ''}. Desculpe! 🙏`;
        SB.openModal(`<div class="modal-body" style="text-align:center;padding:26px 20px">
          <div style="font-size:2.6rem">${action === 'aceitar' ? '✅' : '❌'}</div>
          <h3 style="margin:8px 0">Pedido #${esc(id)} ${action === 'aceitar' ? 'aceito' : 'recusado'}</h3>
          ${action === 'aceitar' ? `
            <p class="muted small" style="margin:0 0 8px">${ent ? 'Imprima as 2 notas: a da <b>contabilidade</b> (fica na loja) e a do <b>entregador</b> (vai com o pedido).' : 'Imprima a nota da <b>contabilidade</b> (fica na loja).'}</p>
            <button class="btn btn-yellow btn-block" data-nota="ambas">🖨️ ${ent ? 'Imprimir as 2 notas' : 'Imprimir nota'}</button>
            ${ent ? `<div class="op-notes" style="margin-top:6px"><button class="btn btn-ghost btn-sm" data-nota="conta">🧾 Só contabilidade</button><button class="btn btn-ghost btn-sm" data-nota="entregador">🛵 Só entregador</button></div>` : ''}
            ${no.phone ? '<p class="muted" style="margin:14px 0 6px">Quer avisar o cliente no WhatsApp?</p>' : ''}` : '<p class="muted">Quer avisar o cliente no WhatsApp?</p>'}
          ${no.phone ? `<a class="btn btn-wpp btn-block" href="${esc(wa(no.phone, text))}" target="_blank" rel="noopener">📱 Avisar ${esc(first(no.customer))}</a>` : ''}
          <button class="btn btn-ghost btn-block" style="margin-top:8px" data-close>${action === 'aceitar' ? 'Fechar' : 'Agora não'}</button></div>`, (m) => {
          m.querySelectorAll('[data-nota]').forEach((b) => b.addEventListener('click', () => SB.printNotes(no, b.dataset.nota)));
          const w = m.querySelector('.btn-wpp'); if (w) w.addEventListener('click', () => { if (action === 'recusar') SB.closeModal(); });
        });
      }
    } catch (e) { SB.toast(e.message, 'bad'); poll(); }
  }
  $('#opList').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) act(b.closest('.op-card').dataset.id, b.dataset.act); });

  /* ---------- alarme: janela por cima de tudo até aceitar ou recusar ---------- */
  let ringT = null, shown = '';
  const box = document.createElement('div'); box.className = 'alarm hidden'; box.id = 'alarm'; document.body.appendChild(box);
  function alarm(novos) {
    if (!SB.isTeam || !novos.length) { clearInterval(ringT); ringT = null; shown = ''; box.classList.add('hidden'); document.body.classList.remove('alarming'); return; }
    const o = novos[novos.length - 1]; // o mais antigo primeiro
    if (!ringT) { beep(); ringT = setInterval(beep, 2600); }
    document.body.classList.add('alarming');
    if (shown === o.id + ':' + novos.length && !box.classList.contains('hidden')) return;
    if (box.dataset.later === o.id) return;
    shown = o.id + ':' + novos.length;
    box.innerHTML = `
      <div class="alarm-card">
        <div class="alarm-bell">🔔</div>
        <h2>PEDIDO NOVO!</h2>
        <div class="alarm-sub">#${esc(o.id)} • ${o.mode === 'entrega' ? '🛵 ENTREGA' : '🏪 RETIRADA'}${novos.length > 1 ? ` • <b>${novos.length} esperando</b>` : ''}</div>
        <div class="alarm-cust"><b>${esc(o.customer)}</b>${o.phone ? ' • ' + esc(o.phone) : ''}${o.mode === 'entrega' ? `<br><small>${esc(o.address)}</small>` : ''}</div>
        <ul class="op-items">${itemsHtml(o)}</ul>
        ${o.note ? `<div class="op-note">📝 ${esc(o.note)}</div>` : ''}
        <div class="alarm-total">TOTAL ${BRL(o.total)} <small>• ${esc(o.payment)}${o.change ? ` (troco p/ ${esc(o.change)})` : ''}</small></div>
        <div class="alarm-btns"><button class="btn btn-accept" data-al="aceitar">✅ ACEITAR</button><button class="btn btn-danger" data-al="recusar">❌ RECUSAR</button></div>
        <button class="btn btn-ghost btn-sm" data-al="depois" style="margin-top:10px">Ver depois (o alarme continua)</button>
      </div>`;
    box.dataset.id = o.id; box.classList.remove('hidden');
  }
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-al]'); if (!b) return;
    const id = box.dataset.id;
    if (b.dataset.al === 'depois') { box.dataset.later = id; box.classList.add('hidden'); if (location.hash !== '#pedidos') location.hash = '#pedidos'; return; }
    box.classList.add('hidden'); shown = ''; act(id, b.dataset.al);
  });

  /* ---------- quando abre a tela ---------- */
  document.addEventListener('sb:route', (e) => {
    const on = e.detail === 'pedidos';
    keepAwake(on);
    if (on) {
      updSoundBtn();
      $('#opWho').textContent = SB.team ? `Logado como ${SB.team.name} • deixe esta tela aberta: o alarme toca quando chegar pedido novo.` : '';
      $('#opOpenWrap').classList.toggle('hidden', !SB.isAdmin);
      $('#opOpen').checked = !!(SB.store.settings && SB.store.settings.isOpen);
      poll();
    }
  });
  $('#opOpen').addEventListener('change', async (e) => {
    try { await SB.api('/api/admin/settings', { method: 'PUT', body: { isOpen: e.target.checked } }); SB.toast(e.target.checked ? '🟢 Loja ABERTA' : '🔴 Loja FECHADA', 'ok'); }
    catch (err) { SB.toast(err.message, 'bad'); e.target.checked = !e.target.checked; }
  });
  /* ---------- 📱 robô do WhatsApp: QR Code para conectar o número da Smoke ---------- */
  let botT = null;
  const BOT_ST = { conectado: '🟢 Conectado e respondendo', 'aguardando QR': '🟡 Esperando ler o QR Code', conectando: '🟡 Conectando…', reconectando: '🟡 Reconectando…', desconectado: '🔴 Desconectado', erro: '🔴 Erro' };
  async function botLoad(m, action) {
    const st = $('#botSt', m); if (!st) { clearInterval(botT); return; }
    try {
      const d = await SB.api('/api/admin/whatsapp' + (action ? '/' + action : ''), action ? { method: 'POST', body: {} } : {});
      if (!d.configured) { st.textContent = '⚙️ Robô ainda não configurado no servidor.'; return; }
      st.textContent = BOT_ST[d.status] || d.status;
      $('#botMe', m).textContent = d.me ? `Número: ${String(d.me.id || '').split(':')[0].split('@')[0]}${d.me.name ? ' (' + d.me.name + ')' : ''}` : '';
      $('#botQr', m).innerHTML = d.qr ? `<img src="${esc(d.qr)}" alt="QR Code do WhatsApp" />` : d.status === 'conectado' ? '<div class="bot-ok">✅</div>' : '';
      $('#botStats', m).textContent = d.stats ? `Respondeu ${d.stats.replies || 0} cliente(s) desde que ligou` : '';
      $('#botErr', m).textContent = d.lastError && d.status !== 'conectado' ? d.lastError : '';
      $('#botHow', m).classList.toggle('hidden', !d.qr);
    } catch (e) { st.textContent = '⏳ ' + e.message; }
  }
  $('#opBot').addEventListener('click', () => {
    SB.openModal(`
      <div class="modal-body bot-box">
        <h3>📱 Robô do WhatsApp da Smoke</h3>
        <p class="muted small">Quando um cliente chama o WhatsApp da Smoke, o robô responde sozinho com uma mensagem simpática e o link do cardápio.</p>
        <div class="bot-st" id="botSt">⏳ Verificando…</div>
        <small class="muted" id="botMe"></small>
        <div class="bot-qr" id="botQr"></div>
        <ol class="bot-how hidden" id="botHow">
          <li>No celular da Smoke, abra o <b>WhatsApp</b>.</li>
          <li>Toque nos <b>3 pontinhos</b> (Android) ou em <b>Configurações</b> (iPhone) → <b>Dispositivos conectados</b> → <b>Conectar dispositivo</b>.</li>
          <li>Aponte a câmera para o QR Code acima.</li>
        </ol>
        <p class="err" id="botErr"></p>
        <small class="muted" id="botStats"></small>
        <div class="bot-btns">
          <button class="btn btn-wpp" data-b="connect">🔌 Conectar</button>
          <button class="btn btn-ghost" data-b="restart">↻ Reconectar</button>
          <button class="btn btn-ghost" data-b="newqr">🆕 Gerar QR novo</button>
        </div>
        <details class="bot-safe"><summary>🛡️ Como o robô evita bloqueio</summary>
          <ul>
            <li>Responde só quem <b>chamou primeiro</b> — nunca manda mensagem em massa.</li>
            <li>Cada cliente recebe o cardápio <b>1 vez a cada 24 h</b> (ou se pedir "cardápio").</li>
            <li>Espera alguns segundos, marca como lida e aparece <b>"digitando…"</b> antes de responder, como uma pessoa.</li>
            <li>Sorteia entre <b>4 mensagens diferentes</b>, então o texto não sai sempre igual.</li>
            <li>Se alguém da Smoke responder a conversa pelo celular, o robô <b>fica quieto</b> com aquele cliente por 2 horas.</li>
            <li>Tem limite de respostas por hora e por dia.</li>
          </ul>
        </details>
        <button class="btn btn-ghost btn-block" data-close>Fechar</button>
      </div>`, (m) => {
      m.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-b]'); if (!b) return;
        if (b.dataset.b === 'newqr' && !(await SB.confirm('Gerar um QR novo desconecta o WhatsApp atual do robô. Continuar?', 'Gerar QR', false))) return;
        $('#botSt', m).textContent = '⏳ Aguarde…'; botLoad(m, b.dataset.b);
      });
      botLoad(m); clearInterval(botT); botT = setInterval(() => { if (!document.hidden) botLoad(m); }, 5000);
    });
  });

  $('#opLogout').addEventListener('click', () => { SB.setAdmin(''); location.hash = '#admin'; SB.toast('Você saiu da conta da equipe'); });
})();
