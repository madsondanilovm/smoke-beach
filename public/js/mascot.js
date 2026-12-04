/* =========================================================
   MASCOTE DA SMOKE — a caveira passa pela tela de vez em quando,
   dá as boas-vindas, pega o copão, bebe... e vaza tudo pelo pescoço 💀
   Tocou nela? Ela se desmancha em pedaços e some.
   ========================================================= */
(function () {
  'use strict';
  const SKEL = '/img/mascote/caveira.webp';
  const CUP = '/img/mascote/copao.webp';
  const RATIO = 183 / 440;           // largura / altura do boneco
  const CUP_RATIO = 99 / 220;
  // pontos do desenho (frações da largura/altura do boneco)
  const P = { hand: [0.17, 0.315], mouth: [0.54, 0.235], neck: [0.56, 0.31] };
  const COOLDOWN_H = 3;              // no mínimo 3 h entre uma aparição e outra
  const CHANCE = 0.55;               // e mesmo assim só aparece em ~metade das visitas
  const OK_VIEWS = ['inicio', 'cardapio', 'sobre', 'contato'];
  const COLORS = ['#ff2e93', '#ff4fb0', '#2ee6ff', '#38c6ff', '#ffb02e', '#9dff3a', '#ff2e93', '#2ee6ff'];

  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const force = /[?&]mascote=1\b/.test(location.search);
  if (reduce && !force) return;

  let el = null, dead = false, busy = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const view = () => (location.hash || '#inicio').slice(1);
  const blocked = () => document.querySelector('.drawer.open') || document.querySelector('.modal-bg:not(.hidden)') || document.body.classList.contains('kb-open');

  function size() {
    const mob = innerWidth < 761;
    const H = mob ? Math.round(Math.min(118, Math.max(96, innerHeight * 0.15))) : Math.round(Math.min(158, Math.max(128, innerHeight * 0.18)));
    return { H, W: Math.round(H * RATIO), mob };
  }

  function build() {
    const { H, W, mob } = size();
    el = document.createElement('div');
    el.className = 'smk-masc';
    el.style.setProperty('--mh', H + 'px');
    el.style.setProperty('--mw', W + 'px');
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', 'Mascote da Smoke (toque para desmontar)');
    el.innerHTML = `
      <div class="sm-puddle"></div>
      <div class="sm-body">
        <img class="sm-cup" src="${CUP}" alt="" draggable="false">
        <img class="sm-skel" src="${SKEL}" alt="" draggable="false">
        <div class="sm-drops"></div>
      </div>
      <div class="sm-bubble"><span></span></div>`;
    document.body.appendChild(el);
    el.dataset.mob = mob ? '1' : '0';
    el.addEventListener('click', (e) => { e.stopPropagation(); breakApart(); });
    el._H = H; el._W = W;
    // copo começa escondido na mão
    const cup = el.querySelector('.sm-cup');
    const cH = Math.round(H * 0.36), cW = Math.round(cH * CUP_RATIO);
    cup.style.width = cW + 'px'; cup.style.height = cH + 'px';
    el._cup = { cW, cH };
    placeCup('hand', 0, false);
    return el;
  }

  function cupPose(where) {
    const { _H: H, _W: W } = el, { cW, cH } = el._cup;
    if (where === 'hand') return { x: W * P.hand[0] - cW * 0.62, y: H * P.hand[1] - cH * 0.72, r: -8 };
    if (where === 'mouth') return { x: W * P.mouth[0] - cW * 1.0, y: H * P.mouth[1] - cH * 0.28, r: 42 };
    if (where === 'drop') return { x: W * 0.05, y: H - cH, r: -95 };
    return { x: 0, y: 0, r: 0 };
  }
  function placeCup(where, ms, front) {
    const cup = el.querySelector('.sm-cup');
    const p = cupPose(where);
    cup.style.zIndex = 3; void front;
    const tf = `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg)`;
    if (!ms) { cup.style.transform = tf; return Promise.resolve(); }
    const a = cup.animate([{ transform: getComputedStyle(cup).transform }, { transform: tf }], { duration: ms, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'forwards' });
    return a.finished.then(() => { cup.style.transform = tf; a.cancel(); });
  }

  let x = 0;
  function moveTo(nx, ms) {
    el.classList.add('walking');
    const a = el.animate([{ transform: `translateX(${x}px)` }, { transform: `translateX(${nx}px)` }], { duration: ms, easing: 'linear', fill: 'forwards' });
    return a.finished.then(() => { x = nx; el.style.transform = `translateX(${nx}px)`; a.cancel(); el.classList.remove('walking'); }).catch(() => {});
  }

  async function say(text, ms) {
    if (dead) return;
    const b = el.querySelector('.sm-bubble'), s = b.querySelector('span');
    s.textContent = '';
    b.classList.add('on');
    for (const ch of text) { if (dead) return; s.textContent += ch; await sleep(ch === ' ' ? 18 : 34); }
    await sleep(ms);
    b.classList.remove('on');
    await sleep(200);
  }

  function leak(ms) {
    const box = el.querySelector('.sm-drops'), pud = el.querySelector('.sm-puddle');
    const { _H: H, _W: W } = el;
    const nx = W * P.neck[0], ny = H * P.neck[1];
    const end = Date.now() + ms;
    pud.classList.add('on');
    let n = 0;
    const tick = () => {
      if (dead || Date.now() > end) return;
      const d = document.createElement('i');
      const c = COLORS[(Math.random() * COLORS.length) | 0];
      const sz = rnd(3, 6.5);
      d.style.cssText = `left:${nx + rnd(-W * 0.08, W * 0.06)}px;top:${ny + rnd(-2, 4)}px;width:${sz}px;height:${sz * 1.35}px;background:${c};box-shadow:0 0 6px ${c}`;
      box.appendChild(d);
      const fall = H - ny - rnd(0, 4);
      d.animate([
        { transform: 'translate(0,0) scale(.6)', opacity: 1 },
        { transform: `translate(${rnd(-6, 6)}px, ${fall * 0.25}px) scale(1)`, opacity: 1, offset: 0.25 },
        { transform: `translate(${rnd(-10, 10)}px, ${fall}px) scale(1, 1.2)`, opacity: 1, offset: 0.92 },
        { transform: `translate(${rnd(-14, 14)}px, ${fall}px) scale(2.2, .35)`, opacity: 0 }
      ], { duration: rnd(650, 900), easing: 'cubic-bezier(.5,0,.9,.6)' }).finished.then(() => d.remove());
      n++;
      pud.style.setProperty('--pk', Math.min(1, n / 34).toFixed(2));
      setTimeout(tick, rnd(35, 75));
    };
    tick();
    // jatinho saindo também pela costela (é um esqueleto, né?)
    setTimeout(() => { if (!dead) el.classList.add('leaking'); }, 150);
    setTimeout(() => el && el.classList.remove('leaking'), ms);
  }

  async function show() {
    if (busy || el) return;
    busy = true; dead = false;
    build();
    const { W, mob } = { W: el._W, mob: el.dataset.mob === '1' };
    x = -W - 30;
    el.style.transform = `translateX(${x}px)`;
    await sleep(60);
    el.classList.add('in');
    const stop = Math.round(Math.min(innerWidth * (mob ? 0.2 : 0.16), 260));
    const speed = mob ? 70 : 95; // px por segundo
    await moveTo(stop, ((stop - x) / speed) * 1000);
    if (dead) return;
    await say('Seja bem-vindo à Smoke! 💨', 1300);
    if (dead) return;
    // pega o copão
    const cup = el.querySelector('.sm-cup');
    cup.classList.add('on');
    cup.animate([{ opacity: 0, filter: 'brightness(2.2)' }, { opacity: 1, filter: 'brightness(1)' }], { duration: 420, fill: 'forwards' });
    el.querySelector('.sm-body').classList.add('sparkle');
    await say('Olha o copão de 770 ml! 😎', 900);
    if (dead) return;
    // leva até a boca e bebe
    await placeCup('mouth', 650, true);
    if (dead) return;
    el.classList.add('drinking');
    const bub = el.querySelector('.sm-bubble');
    bub.classList.add('on', 'small'); bub.querySelector('span').textContent = 'glub glub glub…';
    await sleep(500);
    leak(2600);
    await sleep(2300);
    el.classList.remove('drinking');
    bub.classList.remove('on', 'small');
    if (dead) return;
    await placeCup('hand', 500, false);
    if (dead) return;
    el.classList.add('shock');
    await say('Ué… vazou tudo! 💀😂', 1500);
    el.classList.remove('shock');
    if (dead) return;
    await say('Pede o seu aí que eu não consigo! 🍹', 1200);
    if (dead) return;
    // vai embora andando
    // a poça fica no chão onde ele bebeu e seca devagar
    const pud = el.querySelector('.sm-puddle');
    const r = pud.getBoundingClientRect();
    const left = document.createElement('div');
    left.className = 'sm-puddle on sm-puddle-left';
    left.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;right:auto;bottom:auto;--pk:1;z-index:63`;
    document.body.appendChild(left);
    pud.remove();
    setTimeout(() => { left.style.transition = 'opacity 2.5s'; left.style.opacity = '0'; setTimeout(() => left.remove(), 2600); }, 3500);
    window.addEventListener('scroll', () => left.remove(), { once: true, passive: true });
    const out = innerWidth + 40;
    await moveTo(out, ((out - x) / speed) * 1000);
    finish();
  }

  function finish() {
    if (el) { const e = el; setTimeout(() => e.remove(), 400); }
    el = null; busy = false;
  }

  function breakApart() {
    if (!el || dead) return;
    dead = true;
    const root = el;
    root.getAnimations().forEach((a) => a.pause());
    root.classList.remove('walking', 'drinking', 'shock', 'leaking');
    root.classList.add('broken');
    const body = root.querySelector('.sm-body');
    const skel = root.querySelector('.sm-skel');
    const cup = root.querySelector('.sm-cup');
    root.querySelector('.sm-bubble').classList.remove('on');
    const H = root._H, W = root._W;
    const cols = 4, rows = 8, pw = W / cols, ph = H / rows;
    skel.style.visibility = 'hidden';
    const frag = document.createDocumentFragment();
    const pieces = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const p = document.createElement('b');
      p.className = 'sm-piece';
      p.style.cssText = `left:${c * pw}px;top:${r * ph}px;width:${pw + 1}px;height:${ph + 1}px;background-image:url(${SKEL});background-size:${W}px ${H}px;background-position:-${c * pw}px -${r * ph}px`;
      frag.appendChild(p); pieces.push([p, r, c]);
    }
    body.appendChild(frag);
    // "puf" de fumaça
    for (let i = 0; i < 7; i++) {
      const s = document.createElement('u');
      s.className = 'sm-puff';
      s.style.cssText = `left:${rnd(0.1, 0.9) * W}px;top:${rnd(0.1, 0.8) * H}px`;
      body.appendChild(s);
      s.animate([{ transform: 'scale(.2)', opacity: 0.9 }, { transform: `translate(${rnd(-30, 30)}px, ${rnd(-50, -10)}px) scale(${rnd(1.6, 2.6)})`, opacity: 0 }], { duration: rnd(700, 1100), easing: 'ease-out', fill: 'forwards' });
    }
    pieces.forEach(([p, r, c]) => {
      const groundY = H - (r + 0.5) * ph;                 // até o chão
      const dx = (c - (cols - 1) / 2) * rnd(10, 26) + rnd(-18, 18);
      const rot = rnd(-260, 260);
      const delay = (rows - r) * 18 + rnd(0, 60);
      p.animate([
        { transform: 'translate(0,0) rotate(0)', opacity: 1 },
        { transform: `translate(${dx * 0.35}px, ${-rnd(8, 34)}px) rotate(${rot * 0.25}deg)`, opacity: 1, offset: 0.22 },
        { transform: `translate(${dx}px, ${groundY}px) rotate(${rot}deg)`, opacity: 1, offset: 0.62 },
        { transform: `translate(${dx * 1.15}px, ${groundY - rnd(4, 12)}px) rotate(${rot * 1.08}deg)`, opacity: 1, offset: 0.72 },
        { transform: `translate(${dx * 1.2}px, ${groundY}px) rotate(${rot * 1.1}deg)`, opacity: 1, offset: 0.8 },
        { transform: `translate(${dx * 1.2}px, ${groundY + 4}px) rotate(${rot * 1.1}deg) scale(.6)`, opacity: 0 }
      ], { duration: 1500, delay, easing: 'cubic-bezier(.35,.1,.6,1)', fill: 'forwards' });
    });
    if (cup.classList.contains('on')) {
      const p = cupPose('drop');
      cup.animate([{ transform: getComputedStyle(cup).transform }, { transform: `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg)`, offset: 0.7 }, { transform: `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg)`, opacity: 0 }],
        { duration: 1500, easing: 'cubic-bezier(.4,0,.9,.6)', fill: 'forwards' });
      root.querySelector('.sm-puddle').classList.add('on');
      root.querySelector('.sm-puddle').style.setProperty('--pk', '1');
    }
    bones();
    setTimeout(() => { root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' }); }, 1700);
    setTimeout(() => { root.remove(); if (el === root) { el = null; busy = false; } }, 2250);
  }

  // barulhinho de ossos caindo (bem baixinho)
  function bones() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const ctx = bones.ctx || (bones.ctx = new AC());
      if (ctx.state === 'suspended') ctx.resume();
      for (let i = 0; i < 9; i++) {
        const t = ctx.currentTime + 0.25 + i * rnd(0.05, 0.11);
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'square'; o.frequency.setValueAtTime(rnd(900, 1800), t); o.frequency.exponentialRampToValueAtTime(rnd(300, 600), t + 0.05);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.035, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
        o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.08);
      }
    } catch {}
  }

  // de vez em quando: no máximo 1 vez a cada 3 h, e só em ~metade das visitas
  function maybe() {
    let last = 0; try { last = Number(localStorage.getItem('smk_masc_at') || 0); } catch {}
    if (!force && (Date.now() - last < COOLDOWN_H * 3600e3 || Math.random() > CHANCE)) return;
    const tryShow = (tries) => {
      if (!OK_VIEWS.includes(view()) || blocked() || document.hidden) { if (tries < 12) setTimeout(() => tryShow(tries + 1), 8000); return; }
      try { localStorage.setItem('smk_masc_at', String(Date.now())); } catch {}
      show();
    };
    setTimeout(() => tryShow(0), force ? 1500 : rnd(12000, 35000));
  }
  // se a pessoa abrir o carrinho/chat no meio, ele sai de fininho
  window.addEventListener('hashchange', () => { if (el && !dead && !OK_VIEWS.includes(view())) { dead = true; el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }); const e = el; setTimeout(() => e.remove(), 320); el = null; busy = false; } });

  // pré-carrega as imagens só quando for aparecer, pra não pesar a abertura
  document.addEventListener('smk:enter', maybe, { once: true });
  if (document.body.classList.contains('loaded')) maybe();
  window.SMKMascot = { show: () => { dead = false; show(); } };
})();
