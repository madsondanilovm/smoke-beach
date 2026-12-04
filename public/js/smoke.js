/* =========================================================
   SMOKE — fumaça na entrada do site e fumaça leve no fundo
   (canvas puro, sem biblioteca; pausa quando a aba está escondida)
   ========================================================= */
(function () {
  'use strict';
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DPR = Math.min(window.devicePixelRatio || 1, 1.5);
  const small = Math.min(window.innerWidth, window.innerHeight) < 700;

  // "nuvem" de fumaça pronta (desenhada uma vez e reaproveitada)
  function makeSprite(size, tint) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d'), h = size / 2;
    for (let i = 0; i < 9; i++) {
      const x = h + (Math.random() - 0.5) * size * 0.32, y = h + (Math.random() - 0.5) * size * 0.32, r = size * (0.22 + Math.random() * 0.22);
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, `rgba(${tint},0.34)`); rg.addColorStop(0.5, `rgba(${tint},0.14)`); rg.addColorStop(1, `rgba(${tint},0)`);
      g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    return c;
  }
  const sprites = [makeSprite(256, '235,232,226'), makeSprite(256, '210,206,200'), makeSprite(256, '255,236,170')];

  function setup(cv) {
    const ctx = cv.getContext('2d');
    const fit = () => { cv.width = Math.round(innerWidth * DPR); cv.height = Math.round(innerHeight * DPR); cv.style.width = innerWidth + 'px'; cv.style.height = innerHeight + 'px'; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); };
    fit(); addEventListener('resize', fit);
    return ctx;
  }
  function draw(ctx, p) {
    ctx.save(); ctx.globalAlpha = Math.max(0, p.a); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.drawImage(p.s, -p.r, -p.r, p.r * 2, p.r * 2); ctx.restore();
  }

  /* ---------- fumaça da entrada ---------- */
  const ic = document.getElementById('smokeIntro');
  if (ic && !reduce) {
    const ctx = setup(ic);
    const parts = [];
    let burst = false, t0 = performance.now(), endAt = 0;
    const cx = () => innerWidth / 2, cy = () => innerHeight * 0.46;
    // enquanto carrega: fumaça subindo do charuto da logo
    function puff(strong) {
      const ang = strong ? Math.random() * Math.PI * 2 : -Math.PI / 2 + (Math.random() - 0.5) * 0.9;
      const sp = strong ? 2.2 + Math.random() * 4.2 : 0.4 + Math.random() * 0.8;
      parts.push({
        x: cx() + (strong ? (Math.random() - 0.5) * 80 : Math.min(innerWidth * 0.74, 340) * 0.2 + Math.random() * 12), y: cy() + (strong ? (Math.random() - 0.5) * 60 : Math.min(innerWidth * 0.74, 340) * 0.09),
        vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - (strong ? 0.4 : 0.2),
        r: strong ? 60 + Math.random() * 90 : 18 + Math.random() * 16, gr: strong ? 1.6 + Math.random() * 1.4 : 0.55,
        a: strong ? 0.5 : 0.5, fa: strong ? 0.009 + Math.random() * 0.006 : 0.006,
        rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.02, s: sprites[Math.random() < 0.18 ? 2 : Math.random() < 0.5 ? 0 : 1]
      });
    }
    // quando a tela de abertura some: a fumaça explode pra fora e revela o site
    document.addEventListener('smk:enter', () => {
      if (burst) return; burst = true; endAt = performance.now() + 4200;
      const n = small ? 46 : 70; for (let i = 0; i < n; i++) puff(true);
    }, { once: true });
    function frame(now) {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.x += p.vx; p.y += p.vy; p.vx *= 0.985; p.vy = p.vy * 0.985 - 0.012; p.r += p.gr; p.a -= p.fa; p.rot += p.vr;
        if (p.a <= 0) parts.splice(i, 1); else draw(ctx, p);
      }
      if (burst && (now > endAt || !parts.length)) { ic.remove(); return; }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  } else if (ic) ic.remove();

  /* ---------- logo: piscada, brilho nos óculos, tragada no charuto e baforada ---------- */
  function decorate(el) {
    if (!el || el.dataset.ok) return; el.dataset.ok = '1';
    const puffs = [['70%', '74%', '0s', '-30%'], ['70%', '74%', '.25s', '40%'], ['71%', '75%', '.5s', '-80%'], ['50%', '73%', '.15s', '-120%'], ['52%', '74%', '.45s', '60%'], ['50%', '74%', '.8s', '-20%']];
    el.insertAdjacentHTML('beforeend', '<i class="glint"></i><i class="ember"></i>' + puffs.map(([l, t, d, x]) => `<i class="puff" style="left:${l};top:${t};--d:${d};--x:${x}"></i>`).join(''));
  }
  function play(el) { if (!el || reduce) return; decorate(el); el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); }
  window.SMK = { play };
  play(document.getElementById('splashAnim'));
  // no topo do site a caveira dá uma tragada de vez em quando
  const hero = document.getElementById('heroAnim');
  if (hero && !reduce) {
    document.addEventListener('smk:enter', () => setTimeout(() => play(hero), 2600), { once: true });
    setInterval(() => { if (!document.hidden && hero.getBoundingClientRect().bottom > 0) play(hero); }, 12000);
  }

  /* ---------- fumaça leve no fundo (sempre subindo) ---------- */
  const bc = document.getElementById('smokeBg');
  if (bc && !reduce) {
    const ctx = setup(bc);
    const N = small ? 12 : 20, parts = [];
    const spawn = (init) => ({
      x: Math.random() * innerWidth, y: init ? Math.random() * innerHeight : innerHeight + 120,
      vx: (Math.random() - 0.5) * 0.25, vy: -(0.25 + Math.random() * 0.45),
      r: 110 + Math.random() * 170, gr: 0.08, a: 0, max: 0.16 + Math.random() * 0.14, life: 0,
      rot: Math.random() * 6.3, vr: (Math.random() - 0.5) * 0.003, s: sprites[Math.random() < 0.15 ? 2 : Math.random() < 0.5 ? 0 : 1]
    });
    for (let i = 0; i < N; i++) parts.push(spawn(true));
    let last = 0;
    function frame(now) {
      requestAnimationFrame(frame);
      if (document.hidden || now - last < 33) return; // ~30 fps é suficiente pra fumaça
      last = now;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        p.x += p.vx + Math.sin((now / 2600) + i) * 0.15; p.y += p.vy; p.r += p.gr; p.rot += p.vr; p.life++;
        const top = p.y / innerHeight; // some ao chegar no alto da tela
        p.a = Math.min(p.max, p.life / 160 * p.max) * Math.max(0, Math.min(1, top * 1.6));
        if (p.y < -p.r || p.a <= 0 && p.life > 200) parts[i] = spawn(false);
        else draw(ctx, p);
      }
    }
    requestAnimationFrame(frame);
  } else if (bc) bc.remove();
})();
