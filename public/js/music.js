/* =========================================================
   SMOKE RADIO — faixa de entrada (Deep by Nature) + reggae e eletrônica gerados ao vivo
   (Web Audio API: bateria, baixo, pads e lead sintetizados;
    nada de arquivo de áudio, nada de direito autoral)
   ========================================================= */
(function () {
  'use strict';

  const STATIONS = [
    // música de entrada: "Deep by Nature" (LATP Audio), arquivo já cortado para começar no 0:28 da original; repete sem parar
    { name: '🎵 Deep by Nature', file: '/audio/deep-by-nature.mp3' },
    // reggae na entrada: one drop (bumbo + aro no 3º tempo), guitarra no contratempo, órgão "bubble" e baixo redondo
    // reggae raiz (pegada clássica jamaicana, anos 70): one drop lento, menor, melódica e metais
    { name: '🦁 Roots Reggae', style: 'reggae', bpm: 72, seed: 7, scale: [0, 3, 5, 7, 10], root: 57, horns: true,
      chords: [[57, 60, 64], [62, 66, 69], [57, 60, 64], [64, 67, 71]] },
    // reggae brasileiro (pegada praiana/maranhense): maior, mais pra cima, bumbo em todos os tempos
    { name: '🇧🇷 Reggae Brasileiro', style: 'reggae', bpm: 84, seed: 31, scale: [0, 2, 4, 7, 9], root: 60, steppers: true,
      chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]] },
    { name: '🟡 Smoke Reggae', style: 'reggae', bpm: 76, seed: 11, scale: [0, 2, 4, 7, 9], root: 55,
      chords: [[55, 59, 62], [60, 64, 67], [62, 66, 69], [60, 64, 67]] },
    { name: '🌿 Roots do Vergel', style: 'reggae', bpm: 70, seed: 23, scale: [0, 3, 5, 7, 10], root: 57, horns: true,
      chords: [[57, 60, 64], [62, 65, 69], [57, 60, 64], [64, 68, 71]] },
    { name: '🔥 Smoke Party', bpm: 128, wave: 'sawtooth', lead: 'saw', seed: 77, energy: true,
      chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], rhythm: '1.1.1..11.1.1.1.' },
    { name: '⚡ Vergel Festival', bpm: 130, wave: 'sawtooth', lead: 'square', seed: 314, energy: true,
      chords: [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]], rhythm: '1..1.1.11..1.1.1' },
    { name: '🌆 Night House', bpm: 120, wave: 'triangle', lead: 'marimba', seed: 7,
      chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], rhythm: '1.1..1.1.1..1.1.' },
    { name: '🏍️ Night Drive', bpm: 126, wave: 'sawtooth', lead: 'saw', seed: 21,
      chords: [[53, 56, 60], [49, 53, 56], [56, 60, 63], [51, 55, 58]], rhythm: '1..1..1.1..1..1.' },
    { name: '🥃 Copão Night', bpm: 112, wave: 'triangle', lead: 'bell', seed: 3,
      chords: [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55]], rhythm: '1...1.1...1.1.1.' },
    { name: '💨 Smoke Rave', bpm: 128, wave: 'sawtooth', lead: 'square', seed: 42,
      chords: [[52, 55, 59], [48, 52, 55], [55, 59, 62], [50, 54, 57]], rhythm: '1.11.1.1.11.1.1.' }
  ];

  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

  let ctx, master, comp, analyser, sideBus, dryBus, reverb, revSend, delay, delaySend, noiseBuf;
  let playing = false, stationIdx = 0, timer = null, nextTime = 0, step = 0, melody = [], vol = 0.35;
  let audioEl = null, audioSrcNode = null;
  const FADE_IN = 9; // segundos até chegar no volume escolhido (entrada gradativa)

  function initAudio() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0;
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    analyser = ctx.createAnalyser(); analyser.fftSize = 64;
    master.connect(comp); comp.connect(analyser); analyser.connect(ctx.destination);

    dryBus = ctx.createGain(); dryBus.connect(master);               // bateria
    sideBus = ctx.createGain(); sideBus.connect(master);             // baixo + pads (com "sidechain")

    // reverb com impulso gerado
    reverb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.4, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
    reverb.buffer = ir;
    revSend = ctx.createGain(); revSend.gain.value = 0.35; revSend.connect(reverb); reverb.connect(master);

    delay = ctx.createDelay(1); const fb = ctx.createGain(); fb.gain.value = 0.32;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 3000;
    delay.connect(dlp); dlp.connect(fb); fb.connect(delay); dlp.connect(master);
    delaySend = ctx.createGain(); delaySend.gain.value = 0.22; delaySend.connect(delay);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  }

  /* ---------------- Instrumentos ---------------- */
  function kick(t) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(1.1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    o.connect(g); g.connect(dryBus); o.start(t); o.stop(t + 0.45);
    // sidechain: abaixa baixo/pad no kick
    sideBus.gain.cancelScheduledValues(t);
    sideBus.gain.setValueAtTime(0.25, t);
    sideBus.gain.setTargetAtTime(1, t + 0.02, 0.09);
  }
  function noise(t, dur, type, freq, gain, q = 1, dest = dryBus) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
    return g;
  }
  const hat = (t, open) => noise(t, open ? 0.22 : 0.05, 'highpass', 7500, open ? 0.22 : 0.16);
  function clap(t) {
    for (let i = 0; i < 3; i++) noise(t + i * 0.011, 0.14, 'bandpass', 1400, 0.5, 0.9);
    const g = noise(t, 0.3, 'bandpass', 1200, 0.18, 0.7, revSend); return g;
  }
  function bass(t, midi, dur, st) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o2.type = 'sine';
    o.frequency.value = mtof(midi); o2.frequency.value = mtof(midi - 12);
    f.type = 'lowpass'; f.Q.value = 6;
    f.frequency.setValueAtTime(st.bpm > 124 ? 900 : 600, t); f.frequency.exponentialRampToValueAtTime(180, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f); o2.connect(g); f.connect(g); g.connect(sideBus);
    o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }
  function pad(t, chord, dur, st) {
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(1600, t + dur * 0.5); f.frequency.linearRampToValueAtTime(800, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.07, t + 0.25); g.gain.setValueAtTime(0.07, t + dur - 0.2); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    f.connect(g); g.connect(sideBus); g.connect(revSend);
    chord.forEach((m) => {
      [-7, 7].forEach((det) => {
        const o = ctx.createOscillator(); o.type = st.wave; o.frequency.value = mtof(m); o.detune.value = det;
        o.connect(f); o.start(t); o.stop(t + dur + 0.05);
      });
    });
  }
  function lead(t, midi, st, len) {
    const g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    const o = ctx.createOscillator();
    let dur = 0.25, peak = 0.13;
    if (st.lead === 'marimba') { o.type = 'sine'; dur = 0.35; peak = 0.22; f.frequency.value = 4000;
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = mtof(midi) * 4; const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.06, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.05); o2.connect(g2); g2.connect(g); o2.start(t); o2.stop(t + 0.06); }
    else if (st.lead === 'bell') { o.type = 'triangle'; dur = 0.6; peak = 0.16; f.frequency.value = 5000; }
    else if (st.lead === 'square') { o.type = 'square'; dur = len; peak = 0.07; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(600, t + dur); }
    else { o.type = 'sawtooth'; dur = len * 1.4; peak = 0.075; f.frequency.setValueAtTime(4200, t); f.frequency.exponentialRampToValueAtTime(900, t + dur); f.Q.value = 4; }
    o.frequency.value = mtof(midi);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f); f.connect(g); g.connect(master); g.connect(revSend); g.connect(delaySend);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function stab(t, chord, st) {
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3;
    f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(700, t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.005); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    f.connect(g); g.connect(sideBus); g.connect(revSend); g.connect(delaySend);
    chord.forEach((m) => [-12, 0, 12].forEach((det) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m + 12); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + 0.22);
    }));
  }
  function riser(t, dur) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(8000, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + dur);
    g.gain.setValueAtTime(0.0001, t + dur + 0.01);
    s.connect(f); f.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.05);
  }

  /* ---------------- Reggae ---------------- */
  function skank(t, chord) { // guitarra curta e brilhante no contratempo
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.11, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    f.connect(g); g.connect(master); g.connect(revSend); g.connect(delaySend);
    chord.forEach((m) => [-6, 6].forEach((det) => { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = mtof(m + 12); o.detune.value = det; o.connect(f); o.start(t); o.stop(t + 0.15); }));
  }
  function bubble(t, chord) { // órgão abafado
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1300;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    f.connect(g); g.connect(master);
    chord.forEach((m) => { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(m); o.connect(f); o.start(t); o.stop(t + 0.13); });
  }
  function rim(t) { noise(t, 0.06, 'bandpass', 2600, 0.45, 2); noise(t, 0.25, 'bandpass', 1800, 0.08, 1, revSend); }
  function dub(t, midi, dur) { // baixo redondo (seno + um pouco de triângulo)
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = 'sine'; o2.type = 'triangle'; o.frequency.value = mtof(midi); o2.frequency.value = mtof(midi);
    f.type = 'lowpass'; f.frequency.value = 420;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.02); g.gain.setValueAtTime(0.42, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o2.connect(f); f.connect(g); o.connect(g); g.connect(master);
    o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }
  const BASS_LINE = [[0, 0, 5], [6, 7, 2], [8, 0, 3], [11, 12, 1], [12, 7, 2], [14, 4, 2]]; // [passo, intervalo, duração em 16 avos]
  const BASS_BR = [[0, 0, 3], [3, 0, 1], [4, 7, 2], [8, 0, 3], [11, 4, 1], [12, 7, 2], [14, 12, 2]];
  function melodica(t, midi, dur) { // melódica/órgão "de boca": dois osciladores, vibrato e filtro suave
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o2.type = 'square'; o.frequency.value = mtof(midi); o2.frequency.value = mtof(midi); o2.detune.value = 6;
    lfo.frequency.value = 5.2; lg.gain.value = 7; lfo.connect(lg); lg.connect(o.detune); lg.connect(o2.detune);
    f.type = 'lowpass'; f.frequency.value = 1900; f.Q.value = 1.2;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06, t + 0.06); g.gain.setValueAtTime(0.055, t + Math.max(0.08, dur - 0.08)); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(master); g.connect(revSend); g.connect(delaySend);
    [o, o2, lfo].forEach((x) => { x.start(t); x.stop(t + dur + 0.05); });
  }
  function horns(t, chord) { // metais curtos (trompete + sax) respondendo no fim do compasso
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    f.connect(g); g.connect(master); g.connect(revSend);
    [chord[0] + 12, chord[2] + 12].forEach((m) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.connect(f); o.start(t); o.stop(t + 0.4); });
  }
  let rMel = [];
  function buildReggaeMelody(st) { // frase original de 4 compassos, só com notas da escala (nada copiado de música existente)
    const r = rng(st.seed), sc = st.scale || [0, 3, 5, 7, 10], base = (st.root || 57) + 12;
    const pool = []; for (let o = 0; o < 2; o++) for (const iv of sc) pool.push(base + iv + o * 12);
    let idx = 3; rMel = [];
    for (let bar = 0; bar < 4; bar++) {
      const notes = Array(16).fill(null);
      const spots = bar % 2 === 0 ? [0, 3, 6, 10, 12] : [2, 6, 8, 14];
      for (const sp of spots) {
        if (r() < 0.22) continue;
        idx = Math.max(0, Math.min(pool.length - 1, idx + Math.round((r() - 0.5) * 3)));
        notes[sp] = pool[idx];
      }
      rMel.push(notes);
    }
  }
  function scheduleReggae(st, t) {
    const six = 60 / st.bpm / 4, bar = Math.floor(step / 16) % 16, s = step % 16, chord = st.chords[bar % 4];
    const intro = bar < 2, outro = bar === 15;
    if (s === 4 || s === 12) skank(t, chord);                          // contratempo (2 e 4)
    if (!intro && (s === 6 || s === 14)) bubble(t, chord);             // órgão
    if (!intro && s % 2 === 0) noise(t, s % 4 === 2 ? 0.05 : 0.03, 'highpass', 8000, s % 4 === 2 ? 0.09 : 0.05);
    if (st.steppers) { if (!intro && s % 4 === 0) kick(t); if (!intro && s === 8) rim(t); }   // brasileiro: bumbo em todo tempo
    else if (!intro && s === 8) { kick(t); rim(t); }                    // one drop
    if (!intro && bar % 4 === 3 && s >= 12 && s % 2 === 0) rim(t);     // virada
    if (!outro) for (const [ps, iv, len] of (st.steppers ? BASS_BR : BASS_LINE)) if (ps === s && (!intro || ps === 0 || ps === 8)) dub(t, chord[0] - 24 + iv, six * len * 0.95);
    // melódica a partir do 4º compasso (pausa no meio pra respirar), metais no fim de alguns compassos
    if (bar >= 4 && bar !== 8 && bar !== 9 && rMel.length) {
      const row = rMel[bar % 4], n = row[s];
      if (n != null) { let k = s + 1; while (k < 16 && row[k] == null) k++; melodica(t, n, six * Math.min(6, k - s) * 0.95); }
    }
    if (st.horns && (bar === 7 || bar === 11 || bar === 15) && (s === 12 || s === 14)) horns(t, chord);
    if (!intro && s === 0 && bar % 2 === 0) pad(t, chord, six * 32, { wave: 'triangle' });
  }

  /* ---------------- Composição ---------------- */
  function buildMelody(st) {
    const r = rng(st.seed);
    melody = [];
    for (let bar = 0; bar < 4; bar++) {
      const chord = st.chords[bar];
      const notes = [];
      for (let s = 0; s < 16; s++) {
        if (st.rhythm[s] !== '1') { notes.push(null); continue; }
        const tone = chord[Math.floor(r() * 3)] + 12;
        notes.push(r() < 0.15 ? tone + 12 : tone);
      }
      melody.push(notes);
    }
  }

  // loop de 16 compassos: intro(4) • drop(8) • break(2) • build(2)
  function scheduleStep(st, t) {
    const sixteenth = 60 / st.bpm / 4;
    const bar = Math.floor(step / 16) % 16;
    const s = step % 16;
    const chord = st.chords[bar % 4];
    const intro = bar < 4, drop = bar >= 4 && bar < 12, brk = bar === 12 || bar === 13, build = bar >= 14;

    if (st.energy) {
      if (drop && s % 2 === 1) hat(t, false);
      if (drop && (s % 4 === 2)) stab(t, chord, st);
      if (drop && (s % 4 === 1 || s % 4 === 3)) bass(t, chord[0] - 12 + (s % 8 === 7 ? 12 : 0), sixteenth * 0.9, st);
      if (intro && bar >= 2 && s % 4 === 2) bass(t, chord[0] - 12, sixteenth, st);
    }
    if (!brk && !build && s % 4 === 0) kick(t);
    if (build && s % 4 === 0 && bar === 14) kick(t);
    if (!brk && s % 4 === 2) hat(t, drop);
    if (drop && s % 2 === 1) hat(t, false);
    if ((drop || bar === 3) && (s === 4 || s === 12)) clap(t);
    if (build) {
      const roll = bar === 14 ? (s % 4 === 0) : (bar === 15 && s < 8 ? s % 2 === 0 : true);
      if (roll) noise(t, 0.08, 'bandpass', 1800, 0.15 + (s / 16) * 0.25, 0.8);
      if (bar === 14 && s === 0) riser(t, sixteenth * 32);
    }
    if (!brk && !build && !intro && s % 4 === 2) bass(t, chord[0] - 12, sixteenth * 2, st);
    if (st.bpm >= 124 && drop && s % 4 === 3) bass(t, chord[0] - 12, sixteenth, st);
    if (s === 0 && !build) pad(t, chord, sixteenth * 16, st);
    if ((drop || brk) && melody[bar % 4][s] != null) {
      const up = bar >= 8 && bar < 12 && st.lead === 'marimba' ? 12 : 0;
      lead(t, melody[bar % 4][s] + (st.lead === 'bell' ? 12 : 0) + up, st, sixteenth * 1.8);
    }
  }

  function scheduler() {
    const st = STATIONS[stationIdx];
    const sixteenth = 60 / st.bpm / 4;
    while (nextTime < ctx.currentTime + 0.15) {
      if (st.style === 'reggae') scheduleReggae(st, nextTime); else scheduleStep(st, nextTime);
      nextTime += sixteenth;
      step++;
      // troca de estação automática a cada 3 ciclos completos
      if (step >= 16 * 16 * 3) { nextStation(true); return; }
    }
  }

  function stopFile() { if (audioEl) { audioEl.pause(); } }
  function startFile(st) {
    if (!audioEl) {
      audioEl = new Audio();
      audioEl.loop = true;
      audioEl.preload = 'auto';
      audioEl.setAttribute('playsinline', '');
      audioSrcNode = ctx.createMediaElementSource(audioEl);
      const g = ctx.createGain(); g.gain.value = 0.9;
      audioSrcNode.connect(g); g.connect(master);
    }
    if (!audioEl.src.endsWith(st.file)) audioEl.src = st.file;
    audioEl.play().catch(() => {});
  }

  /* ---------- faixa do YouTube (player oficial, pequeno e visível no canto) ---------- */
  let yt = null, ytReady = false, ytWant = false, ytApi = null;
  const ytBox = document.createElement('div');
  ytBox.className = 'yt-box hidden'; ytBox.innerHTML = '<div id="ytPlayer"></div>';
  function loadYT() {
    if (ytApi) return ytApi;
    ytApi = new Promise((resolve) => {
      if (window.YT && window.YT.Player) return resolve();
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) try { prev(); } catch {} resolve(); };
      const sc = document.createElement('script'); sc.src = 'https://www.youtube.com/iframe_api'; sc.async = true;
      document.head.appendChild(sc);
    });
    return ytApi;
  }
  function makeYT(st) {
    if (yt) return;
    yt = new window.YT.Player('ytPlayer', {
      width: 160, height: 90, videoId: st.yt,
      playerVars: { start: st.start || 0, playsinline: 1, controls: 0, modestbranding: 1, rel: 0, disablekb: 1, fs: 0, iv_load_policy: 3 },
      events: {
        onReady: () => { ytReady = true; yt.setVolume(Math.round(vol * 100)); if (ytWant) { yt.seekTo(st.start || 0, true); yt.playVideo(); } },
        onStateChange: (e) => {
          const S = window.YT.PlayerState;
          if (e.data === S.ENDED) { yt.seekTo(STATIONS[stationIdx].start || 0, true); yt.playVideo(); } // repete a música
          if (e.data === S.PLAYING) { ui.player.classList.remove('attn'); }
        }
      }
    });
  }
  function startYT(st) {
    ytWant = true;
    ytBox.classList.remove('hidden');
    if (yt && ytReady) {
      const cur = yt.getCurrentTime ? yt.getCurrentTime() : 0;
      if (!cur || cur < (st.start || 0)) yt.seekTo(st.start || 0, true);
      yt.setVolume(Math.round(vol * 100)); yt.playVideo();
    } else loadYT().then(() => makeYT(st));
  }
  function stopYT(hide) { ytWant = false; if (yt && ytReady) yt.pauseVideo(); if (hide) ytBox.classList.add('hidden'); }

  function startLoop() {
    const st0 = STATIONS[stationIdx];
    clearInterval(timer);
    ui.track.textContent = st0.name;
    if (st0.yt) { stopFile(); startYT(st0); return; }
    stopYT(true);
    if (st0.file) { startFile(st0); return; }
    stopFile();
    step = st0.energy ? 16 * 2 : 0;
    nextTime = ctx.currentTime + 0.08;
    if (!st0.style) buildMelody(STATIONS[stationIdx]); else buildReggaeMelody(st0);
    clearInterval(timer);
    timer = setInterval(scheduler, 25);
    ui.track.textContent = STATIONS[stationIdx].name;
  }

  /* ---------------- Controles ---------------- */
  function play() {
    initAudio();
    if (ctx.state === 'suspended') ctx.resume();
    playing = true;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
    master.gain.linearRampToValueAtTime(vol * 0.15, now + 1.5);
    master.gain.linearRampToValueAtTime(vol * 0.8, now + FADE_IN);
    startLoop();
    ui.play.textContent = '❚❚';
    ui.play.setAttribute('aria-label', 'Pausar música');
    ui.player.classList.remove('attn');
    localStorage.setItem('sb_music', 'on');
    viz();
  }
  function pause() {
    playing = false;
    if (ctx) master.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
    stopYT(false);
    setTimeout(() => { if (!playing) { clearInterval(timer); stopFile(); if (ctx) ctx.suspend(); } }, 400);
    ui.play.textContent = '▶';
    ui.play.setAttribute('aria-label', 'Tocar música');
    localStorage.setItem('sb_music', 'off');
  }
  function nextStation(auto) {
    stationIdx = (stationIdx + 1) % STATIONS.length;
    if (playing) {
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0.0001, now + 0.6);
      setTimeout(() => {
        if (!playing) return;
        startLoop();
        const t = ctx.currentTime;
        master.gain.linearRampToValueAtTime(vol * 0.8, t + 4);
      }, 650);
    } else ui.track.textContent = STATIONS[stationIdx].name;
    if (!auto) localStorage.setItem('sb_station', stationIdx);
  }

  let rafId;
  function viz() {
    cancelAnimationFrame(rafId);
    const bars = ui.eq.children;
    const data = new Uint8Array(analyser.frequencyBinCount);
    const loop = () => {
      if (!playing) { for (const b of bars) b.style.height = '20%'; return; }
      analyser.getByteFrequencyData(data);
      for (let i = 0; i < bars.length; i++) {
        const v = data[1 + i * 3] / 255;
        bars[i].style.height = Math.max(12, v * 100) + '%';
      }
      rafId = requestAnimationFrame(loop);
    };
    loop();
  }

  const ui = {
    player: document.getElementById('player'),
    play: document.getElementById('plPlay'),
    next: document.getElementById('plNext'),
    vol: document.getElementById('plVol'),
    track: document.getElementById('plTrack'),
    eq: document.getElementById('plEq'),
    min: document.getElementById('plMin')
  };
  stationIdx = Math.min(STATIONS.length - 1, 0);
  ui.player.appendChild(ytBox);
  // deixa o player do YouTube pronto logo depois da abertura, pra música entrar no 1º toque
  document.addEventListener('smk:enter', () => setTimeout(() => { if (STATIONS[stationIdx].yt && (!window.SB || !SB.store || !SB.store.settings || SB.store.settings.musicOn !== false)) loadYT().then(() => makeYT(STATIONS[stationIdx])); }, 300), { once: true });
  vol = Number(localStorage.getItem('sb_vol') || 35) / 100;
  ui.vol.value = Math.round(vol * 100);
  if (localStorage.getItem('sb_player_min') === '1') ui.player.classList.add('min');

  ui.play.addEventListener('click', (e) => { e.stopPropagation(); playing ? pause() : play(); });
  ui.next.addEventListener('click', (e) => { e.stopPropagation(); nextStation(false); });
  ui.vol.addEventListener('input', () => {
    vol = ui.vol.value / 100;
    localStorage.setItem('sb_vol', ui.vol.value);
    if (ctx && playing) master.gain.setTargetAtTime(vol * 0.8, ctx.currentTime, 0.05);
    if (yt && ytReady) yt.setVolume(Math.round(vol * 100));
  });
  ui.min.addEventListener('click', (e) => {
    e.stopPropagation();
    ui.player.classList.toggle('min');
    localStorage.setItem('sb_player_min', ui.player.classList.contains('min') ? '1' : '0');
  });

  // Navegadores só deixam tocar som após um toque/clique do visitante:
  // a música começa na primeira interação (a não ser que a pessoa tenha pausado antes).
  if (localStorage.getItem('sb_music') !== 'off') ui.player.classList.add('attn');
  const firstGesture = (e) => {
    if (ui.player.contains(e.target)) return;
    ['touchend', 'click', 'keydown'].forEach((ev) => window.removeEventListener(ev, firstGesture, true));
    const enabled = !window.SB || !window.SB.store || !window.SB.store.settings || window.SB.store.settings.musicOn !== false;
    if (enabled && !playing && localStorage.getItem('sb_music') !== 'off') play();
  };
  ['touchend', 'click', 'keydown'].forEach((ev) => window.addEventListener(ev, firstGesture, true));

  // o admin pode esconder o player nas configurações
  window.SBMusic = {
    setEnabled(on) {
      ui.player.classList.toggle('hidden', !on);
      if (!on && playing) { pause(); localStorage.removeItem('sb_music'); }
    }
  };
  document.addEventListener('visibilitychange', () => {
    // mantém tocando em segundo plano; só reajusta o relógio se o navegador congelou
    if (!document.hidden && playing && ctx) {
      if (ctx.state !== 'running') ctx.resume();
      if (nextTime < ctx.currentTime) nextTime = ctx.currentTime + 0.05;
    }
  });
})();
