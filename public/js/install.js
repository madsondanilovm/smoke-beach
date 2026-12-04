/* =========================================================
   SMOKE — instalar o app no celular (Android e iPhone)
   Android/computador: botão "Instalar" de verdade (prompt do Chrome/Edge/Samsung)
   iPhone/iPad: passo a passo do Safari (Compartilhar → Adicionar à Tela de Início)
   Dentro do Instagram/Facebook/WhatsApp: ensina a abrir no navegador
   ========================================================= */
(function () {
  'use strict';
  const SB = window.SB;
  const { $, $$ } = SB;
  const ua = navigator.userAgent || '';
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(ua);
  const inApp = /FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|Snapchat|Twitter|WhatsApp|; wv\)/i.test(ua);
  const iosOtherBrowser = isIOS && /CriOS|FxiOS|EdgiOS|OPiOS|GSA/i.test(ua);
  const standalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  let deferred = null;

  // service worker: necessário para o Android oferecer "Instalar app"
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

  function canShow() { return !standalone(); }
  function refresh() {
    const show = canShow();
    document.documentElement.classList.toggle('is-app', standalone());
    $$('[data-install]').forEach((b) => b.classList.toggle('hidden', !show));
    $('#navInstall').classList.toggle('hidden', !show);
    $('#appPromo').classList.toggle('hidden', !show);
  }

  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; refresh(); maybeBar(); });
  window.addEventListener('appinstalled', () => {
    deferred = null; hideBar(); refresh();
    try { localStorage.setItem('smk_installed', '1'); } catch {}
    SB.toast('📲 App da Smoke instalado! Procure o ícone na tela do celular.', 'ok');
  });

  /* ---------- botão instalar ---------- */
  async function install() {
    if (deferred) {
      deferred.prompt();
      const r = await deferred.userChoice.catch(() => null);
      deferred = null;
      if (r && r.outcome === 'accepted') hideBar();
      return;
    }
    guide();
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-install], #navInstall');
    if (!b) return;
    e.preventDefault();
    $('#navLinks').classList.remove('open');
    install();
  });

  /* ---------- passo a passo (iPhone, navegador de app, ou quando o Chrome ainda não liberou o botão) ---------- */
  const SHARE_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 2 7.8 6.2l1.4 1.4L11 5.8V15h2V5.8l1.8 1.8 1.4-1.4L12 2Zm-7 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9h-2v9H7v-9H5Z"/></svg>';
  const ADD_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 2v14h14V5H5Zm6 3h2v3h3v2h-3v3h-2v-3H8v-2h3V8Z"/></svg>';
  function guide() {
    let steps, title;
    if (inApp) {
      title = 'Abra no navegador para instalar';
      steps = [
        ['⋯', `Toque nos <b>três pontinhos</b> (ou no ícone de compartilhar) no canto da tela.`],
        ['🌐', `Escolha <b>${isIOS ? 'Abrir no Safari' : 'Abrir no navegador / Chrome'}</b>.`],
        ['📲', 'Lá, toque de novo em <b>Baixar app</b> aqui no site.']
      ];
    } else if (isIOS && iosOtherBrowser) {
      title = 'No iPhone, instale pelo Safari';
      steps = [
        ['🧭', 'Copie o endereço e abra o site no <b>Safari</b> (o navegador da bússola).'],
        [SHARE_SVG, 'Toque em <b>Compartilhar</b> (o quadrado com a seta para cima).'],
        [ADD_SVG, 'Escolha <b>Adicionar à Tela de Início</b> e toque em <b>Adicionar</b>.']
      ];
    } else if (isIOS) {
      title = 'Instale no iPhone em 3 toques';
      steps = [
        [SHARE_SVG, 'Toque em <b>Compartilhar</b> — o quadrado com a seta para cima, na barra do Safari (embaixo ou em cima).'],
        [ADD_SVG, 'Role a lista e toque em <b>Adicionar à Tela de Início</b>.'],
        ['✅', 'Toque em <b>Adicionar</b>. Pronto: a caveira da Smoke aparece na sua tela!']
      ];
    } else if (isAndroid) {
      title = 'Instale no Android';
      steps = [
        ['⋮', 'Toque nos <b>três pontinhos</b> do Chrome, no canto de cima.'],
        ['📲', 'Escolha <b>Instalar app</b> (ou <b>Adicionar à tela inicial</b>).'],
        ['✅', 'Confirme em <b>Instalar</b>. O ícone da Smoke aparece junto dos seus apps.']
      ];
    } else {
      title = 'Instale no computador';
      steps = [
        ['⊕', 'Na barra de endereço do Chrome ou Edge, clique no ícone de <b>instalar</b> (monitor com seta).'],
        ['✅', 'Clique em <b>Instalar</b>. A Smoke abre como um programa, em janela própria.']
      ];
    }
    SB.openModal(`
      <div class="modal-body install-guide">
        <div class="ig-head"><img src="/img/icon-192.png" alt="" /><div><b>App da Smoke</b><small>Abre num toque, sem ocupar espaço</small></div></div>
        <h3>${title}</h3>
        <ol class="ig-steps">${steps.map(([ic, t], i) => `<li><span class="ig-n">${i + 1}</span><span class="ig-ic">${ic}</span><span>${t}</span></li>`).join('')}</ol>
        ${inApp || iosOtherBrowser ? '<button class="btn btn-yellow btn-block" data-copylink>📋 Copiar endereço do site</button>' : ''}
        ${isIOS && !inApp && !iosOtherBrowser ? '<div class="ig-arrow" aria-hidden="true">⬇</div>' : ''}
        <button class="btn btn-ghost btn-block" data-close>Entendi</button>
      </div>`, (m) => {
      const c = m.querySelector('[data-copylink]');
      if (c) c.addEventListener('click', async () => { try { await navigator.clipboard.writeText(location.origin); SB.toast('Endereço copiado ✅', 'ok'); } catch { prompt('Copie o endereço:', location.origin); } });
    });
  }

  /* ---------- faixa "Baixe o app" que aparece sozinha (uma vez por semana, se não fechar) ---------- */
  const bar = document.createElement('div');
  bar.className = 'install-bar hidden'; bar.id = 'installBar';
  bar.innerHTML = `<img src="/img/icon-192.png" alt="" /><div><b>App da Smoke</b><small>${isIOS ? 'Adicione à tela de início' : 'Instale e peça num toque'}</small></div><button class="btn btn-yellow btn-sm" data-install>Instalar</button><button class="ib-x" aria-label="Fechar">✕</button>`;
  document.body.appendChild(bar);
  bar.querySelector('.ib-x').addEventListener('click', () => { hideBar(); try { localStorage.setItem('smk_bar_off', String(Date.now())); } catch {} });
  function hideBar() { bar.classList.add('hidden'); document.body.classList.remove('has-ibar'); }
  let shown = false;
  function maybeBar() {
    if (shown || !canShow() || SB.isTeam) return;
    let off = 0; try { off = Number(localStorage.getItem('smk_bar_off') || 0); } catch {}
    if (Date.now() - off < 7 * 864e5) return;
    if (!deferred && !isIOS) return; // Android sem o botão pronto: não mostra a faixa (fica o botão no menu)
    shown = true;
    setTimeout(() => { if (canShow() && !/#(chat|pedidos|admin)/.test(location.hash)) { bar.classList.remove('hidden'); document.body.classList.add('has-ibar'); } }, 9000);
  }
  document.addEventListener('sb:route', (e) => { if (/chat|pedidos|admin/.test(e.detail)) hideBar(); });

  refresh();
  if (isIOS) maybeBar();
})();
