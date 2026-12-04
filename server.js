/*
 * SMOKE — Adega & Copão (Vergel do Lago, Maceió)
 * Servidor Node.js SEM dependências externas (só módulos nativos).
 * - Serve o site (pasta /public)
 * - API do cardápio (produtos, gelos de sabor, configurações da loja)
 * - Painel admin (login por senha via variável ADMIN_PASSWORD)
 * - Bate-papo global em tempo real (Server-Sent Events)
 * - Persistência: arquivo JSON local OU Upstash Redis (recomendado no Render Free)
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update('smoke-beach::' + ADMIN_PASSWORD).digest('hex');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SEED_FILE = path.join(__dirname, 'seed.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
// versão dos arquivos: muda a cada deploy, obrigando o navegador a baixar CSS/JS novos
const BUILD = (process.env.RENDER_GIT_COMMIT || String(Date.now())).slice(0, 10);
let indexCache = null;
const UPSTASH_URL = (process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/$/, '');
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || '';
const UPSTASH_KEY = process.env.UPSTASH_KEY || 'smokebeach:db';
const USE_REDIS = !!(UPSTASH_URL && UPSTASH_TOKEN);

if (!ADMIN_PASSWORD) {
  console.warn('⚠️  ADMIN_PASSWORD não definida — o login de admin fica DESATIVADO até você configurar essa variável.');
}

/* ------------------------------------------------------------------ */
/* Banco de dados (JSON em memória + salvamento)                       */
/* ------------------------------------------------------------------ */
let db = null;
let saveTimer = null;

function seedData() {
  return JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
}

function normalizeDb(d) {
  const seed = seedData();
  d = d && typeof d === 'object' ? d : {};
  d.settings = Object.assign({}, seed.settings, d.settings || {});
  // virou a SMOKE (adega no Vergel do Lago): troca marca, dados da loja e cardápio uma única vez
  if (d.brand !== 'smoke-v1') {
    const keep = ['isOpen', 'autoStock', 'musicOn', 'minOrder'];
    const kept = {}; for (const k of keep) if (k in d.settings) kept[k] = d.settings[k];
    d.settings = Object.assign({}, seed.settings, kept);
    d.categories = seed.categories; d.products = seed.products; d.flavors = seed.flavors; d.orders = [];
    d.brand = 'smoke-v1';
  }
  if (d.settings.instagram === 'smokeheadshopp') d.settings.instagram = 'adegassmoke';
  if (!Array.isArray(d.categories)) d.categories = seed.categories;
  if (!Array.isArray(d.products)) d.products = seed.products;
  if (!Array.isArray(d.flavors)) d.flavors = seed.flavors;
  if (!Array.isArray(d.orders)) d.orders = [];
  d.chat = d.chat || {};
  if (!Array.isArray(d.chat.messages)) d.chat.messages = [];
  if (!Array.isArray(d.chat.bans)) d.chat.bans = [];
  if (!d.chat.mutes || typeof d.chat.mutes !== 'object') d.chat.mutes = {};
  if (!d.chat.mods || typeof d.chat.mods !== 'object') d.chat.mods = {};
  return d;
}

async function redisCmd(args) {
  const r = await fetch(UPSTASH_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + UPSTASH_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  });
  if (!r.ok) throw new Error('Upstash HTTP ' + r.status);
  const j = await r.json();
  if (j.error) throw new Error('Upstash: ' + j.error);
  return j.result;
}

async function loadDb() {
  if (USE_REDIS) {
    try {
      const raw = await redisCmd(['GET', UPSTASH_KEY]);
      db = normalizeDb(raw ? JSON.parse(raw) : null);
      console.log('💾 Dados carregados do Upstash Redis');
      if (!raw) await persist();
      return;
    } catch (e) {
      console.error('Falha ao ler Upstash, usando arquivo local:', e.message);
    }
  }
  try {
    db = normalizeDb(JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
    console.log('💾 Dados carregados de', DB_FILE);
  } catch {
    db = normalizeDb(null);
    console.log('💾 Banco novo criado a partir do seed.json');
    await persist();
  }
}

async function persist() {
  const json = JSON.stringify(db);
  if (USE_REDIS) {
    try { await redisCmd(['SET', UPSTASH_KEY, json]); }
    catch (e) { console.error('Erro ao salvar no Upstash:', e.message); }
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, json);
    fs.renameSync(tmp, DB_FILE);
  } catch (e) {
    if (!USE_REDIS) console.error('Erro ao salvar arquivo:', e.message);
  }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 400);
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                           */
/* ------------------------------------------------------------------ */
const uid = (p = '') => p + crypto.randomBytes(6).toString('hex');
const now = () => Date.now();
const str = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const strMulti = (v, max = 2000) => String(v == null ? '' : v).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max);
const num = (v, def = 0) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : def; };
const money = (v) => Math.max(0, Math.round(num(v) * 100) / 100);
const int = (v, def = 0) => Math.max(0, Math.floor(num(v, def)));

function clientIp(req) {
  const xf = req.headers['x-forwarded-for'];
  return (xf ? String(xf).split(',')[0] : req.socket.remoteAddress || '').trim();
}

function send(res, status, data, headers = {}) {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  res.writeHead(status, Object.assign({
    'Content-Type': typeof data === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  }, headers));
  res.end(body);
}

function readBody(req, limit = 100 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Corpo muito grande'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('JSON inválido'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

/* Rate limit simples em memória */
const buckets = new Map();
function limited(key, max, windowMs) {
  const t = now();
  let b = buckets.get(key);
  if (!b || t > b.reset) { b = { n: 0, reset: t + windowMs }; buckets.set(key, b); }
  b.n++;
  return b.n > max;
}
setInterval(() => { const t = now(); for (const [k, b] of buckets) if (t > b.reset) buckets.delete(k); }, 60000).unref();

/* ------------------------------------------------------------------ */
/* Autenticação admin (token assinado HMAC, válido por 7 dias)          */
/* ------------------------------------------------------------------ */
function signToken() {
  const payload = Buffer.from(JSON.stringify({ r: 'admin', exp: now() + 7 * 864e5 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}
function verifyToken(tok) {
  if (!ADMIN_PASSWORD || !tok || typeof tok !== 'string') return false;
  const [payload, sig] = tok.split('.');
  if (!payload || !sig) return false;
  const expect = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try { const p = JSON.parse(Buffer.from(payload, 'base64url').toString()); return p.r === 'admin' && p.exp > now(); }
  catch { return false; }
}
function isAdminReq(req) {
  const h = req.headers.authorization || '';
  return verifyToken(h.startsWith('Bearer ') ? h.slice(7) : '');
}
function checkPassword(pw) {
  if (!ADMIN_PASSWORD) return false;
  const a = crypto.createHash('sha256').update(String(pw || '')).digest();
  const b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

/* ------------------------------------------------------------------ */
/* Cardápio                                                             */
/* ------------------------------------------------------------------ */
function publicStore() {
  return {
    settings: db.settings,
    categories: db.categories,
    products: db.products,
    flavors: db.flavors
  };
}

function cleanProduct(input, base = {}) {
  const p = Object.assign({}, base);
  if ('name' in input) p.name = str(input.name, 80) || p.name || 'Produto';
  if ('category' in input) p.category = str(input.category, 40) || 'Outros';
  if ('description' in input) p.description = str(input.description, 300);
  if ('price' in input) p.price = money(input.price);
  if ('promoPrice' in input) p.promoPrice = input.promoPrice === '' || input.promoPrice == null ? null : money(input.promoPrice);
  if ('stock' in input) p.stock = int(input.stock);
  if ('active' in input) p.active = !!input.active;
  if ('featured' in input) p.featured = !!input.featured;
  if ('needsIce' in input) p.needsIce = !!input.needsIce;
  if ('color' in input) p.color = /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : (p.color || '#f5c400');
  if ('emoji' in input) p.emoji = str(input.emoji, 8);
  if ('image' in input) { const u = str(input.image, 500); p.image = /^https?:\/\//i.test(u) || u.startsWith('/img/') ? u : ''; }
  if ('options' in input) p.options = cleanOptions(input.options);
  if (!Array.isArray(p.options)) p.options = [];
  return p;
}

// opções do produto (ex.: tamanho do copo, sabor): cada grupo escolhe 1 opção; aceita lista ou texto "Grupo: A=0 | B=3"
function cleanOptions(v) {
  let groups = v;
  if (typeof v === 'string') {
    groups = v.split(/\n+/).map((line) => {
      const m = line.match(/^\s*([^:]+):(.+)$/); if (!m) return null;
      return { name: m[1], choices: m[2].split('|').map((c) => { const [label, price] = c.split('='); return { label, price: price || 0 }; }) };
    }).filter(Boolean);
  }
  if (!Array.isArray(groups)) return [];
  return groups.slice(0, 6).map((g) => ({
    name: str(g && g.name, 40) || 'Opção',
    choices: (Array.isArray(g && g.choices) ? g.choices : []).slice(0, 20).map((c) => ({ label: str(c && c.label, 40), price: money(c && c.price) })).filter((c) => c.label)
  })).filter((g) => g.choices.length);
}

function cleanFlavor(input, base = {}) {
  const f = Object.assign({}, base);
  if ('name' in input) f.name = str(input.name, 40) || f.name || 'Sabor';
  if ('color' in input) f.color = /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : (f.color || '#7fd6ff');
  if ('price' in input) f.price = money(input.price);
  if ('stock' in input) f.stock = int(input.stock);
  if ('active' in input) f.active = !!input.active;
  return f;
}

const SETTINGS_FIELDS = {
  storeName: 60, slogan: 120, whatsapp: 20, phoneDisplay: 30, address: 200, neighborhood: 80, city: 80,
  mapsQuery: 200, hours: 300, instagram: 60, about: 2000, deliveryNote: 200, announcement: 200
};
function cleanSettings(input) {
  const s = Object.assign({}, db.settings);
  for (const [k, max] of Object.entries(SETTINGS_FIELDS)) {
    if (k in input) s[k] = k === 'about' || k === 'hours' ? strMulti(input[k], max) : str(input[k], max);
  }
  if ('whatsapp' in input) s.whatsapp = String(input.whatsapp).replace(/\D/g, '').slice(0, 15);
  if ('instagram' in input) s.instagram = str(input.instagram, 60).replace(/^@/, '');
  if ('deliveryFee' in input) s.deliveryFee = money(input.deliveryFee);
  if ('minOrder' in input) s.minOrder = money(input.minOrder);
  if ('isOpen' in input) s.isOpen = !!input.isOpen;
  if ('autoStock' in input) s.autoStock = !!input.autoStock;
  if ('musicOn' in input) s.musicOn = !!input.musicOn;
  return s;
}

/* ------------------------------------------------------------------ */
/* Bate-papo (SSE)                                                      */
/* ------------------------------------------------------------------ */
const sessions = new Map();   // sid -> { sid, uid, nick, role, ip, clients:Set<res>, lastMsg, joinedAt }
const MAX_HISTORY = 120;

function roleOf(s) { return s.role; }
function isStaff(s) { return s && (s.role === 'admin' || s.role === 'mod'); }

function onlineList() {
  const seen = new Map();
  for (const s of sessions.values()) {
    if (!s.clients.size) continue;
    const m = db.chat.mutes[s.uid];
    seen.set(s.sid, { sid: s.sid, nick: s.nick, role: s.role, muted: !!(m && (m.until === 0 || m.until > now())) });
  }
  const order = { admin: 0, mod: 1, user: 2 };
  return [...seen.values()].sort((a, b) => order[a.role] - order[b.role] || a.nick.localeCompare(b.nick));
}

function broadcast(event, data, filter) {
  const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const s of sessions.values()) {
    if (filter && !filter(s)) continue;
    for (const res of s.clients) { try { res.write(line); } catch {} }
  }
}
function sendTo(s, event, data) {
  const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of s.clients) { try { res.write(line); } catch {} }
}
let presenceTimer = null;
function broadcastPresence() {
  clearTimeout(presenceTimer);
  presenceTimer = setTimeout(() => broadcast('presence', onlineList()), 150);
}

function pushMessage(msg) {
  db.chat.messages.push(msg);
  if (db.chat.messages.length > MAX_HISTORY) db.chat.messages.splice(0, db.chat.messages.length - MAX_HISTORY);
  broadcast('message', msg);
  save();
}
function systemMsg(text) {
  pushMessage({ id: uid('m'), type: 'system', text, at: now() });
}

function findBan(userId, ip) {
  return db.chat.bans.find((b) => (userId && b.uid === userId) || (ip && b.ip && b.ip === ip));
}
function muteInfo(userId) {
  const m = db.chat.mutes[userId];
  if (!m) return null;
  if (m.until !== 0 && m.until <= now()) { delete db.chat.mutes[userId]; save(); return null; }
  return m;
}

const RESERVED = /(^|[^a-z])(adm|admin|administrador|moderador|smoke|smoke ?beach|session ?beach|sistema|system)([^a-z]|$)/i;

function chatJoin(req, body) {
  const ip = clientIp(req);
  const userId = str(body.uid, 40);
  const nick = str(body.nick, 20).replace(/\s+/g, ' ');
  if (!/^[a-z0-9]{8,40}$/i.test(userId)) return { status: 400, error: 'Identificador inválido. Recarregue a página.' };
  if (nick.length < 3) return { status: 400, error: 'O nickname precisa ter pelo menos 3 caracteres.' };
  if (!/^[\p{L}\p{N} _.\-]+$/u.test(nick)) return { status: 400, error: 'Use apenas letras, números, espaço, ponto, _ ou -.' };
  const admin = verifyToken(body.adminToken);
  if (!admin) {
    const ban = findBan(userId, ip);
    if (ban) return { status: 403, error: 'Você foi banido do bate-papo.' + (ban.reason ? ' Motivo: ' + ban.reason : '') };
    if (RESERVED.test(nick)) return { status: 400, error: 'Esse nickname é reservado. Escolha outro.' };
  }
  for (const s of sessions.values()) {
    if (s.uid !== userId && s.nick.toLowerCase() === nick.toLowerCase())
      return { status: 409, error: 'Esse nickname já está em uso no momento.' };
  }
  if (limited('join:' + ip, 20, 60000)) return { status: 429, error: 'Muitas tentativas. Aguarde um pouco.' };

  // reaproveita sessão do mesmo navegador
  for (const s of sessions.values()) if (s.uid === userId) { endSession(s, false); }
  const role = admin ? 'admin' : (db.chat.mods[userId] ? 'mod' : 'user');
  if (role === 'mod') db.chat.mods[userId] = nick;
  const s = { sid: uid('s'), uid: userId, nick, role, ip, clients: new Set(), lastMsg: 0, joinedAt: now(), graceTimer: null, announced: false };
  sessions.set(s.sid, s);
  // sessão sem conexão por 30s é descartada
  s.graceTimer = setTimeout(() => { if (!s.clients.size) sessions.delete(s.sid); }, 30000);
  return { status: 200, data: { sid: s.sid, nick, role } };
}

function endSession(s, announce = true, reason) {
  clearTimeout(s.graceTimer);
  for (const res of s.clients) {
    try { if (reason) res.write(`event: kicked\ndata: ${JSON.stringify({ reason })}\n\n`); res.end(); } catch {}
  }
  s.clients.clear();
  sessions.delete(s.sid);
  if (announce && s.announced) systemMsg(`${s.nick} saiu do bate-papo`);
  broadcastPresence();
}

function chatStream(req, res, sid) {
  const s = sessions.get(sid);
  if (!s) { send(res, 401, { error: 'Sessão expirada' }); return; }
  if (s.role !== 'admin' && findBan(s.uid, s.ip)) { send(res, 403, { error: 'Banido' }); return; }
  clearTimeout(s.graceTimer);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 3000\n\n');
  s.clients.add(res);
  sendTo(s, 'init', {
    me: { sid: s.sid, nick: s.nick, role: s.role, muted: muteInfo(s.uid) },
    history: db.chat.messages.slice(-80),
    online: onlineList()
  });
  if (!s.announced) {
    s.announced = true;
    const tag = s.role === 'admin' ? '👑 ' : s.role === 'mod' ? '🛡️ ' : '';
    systemMsg(`${tag}${s.nick} entrou no bate-papo`);
  }
  broadcastPresence();
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 20000);
  req.on('close', () => {
    clearInterval(ping);
    s.clients.delete(res);
    if (!s.clients.size && sessions.has(s.sid)) {
      // dá 15s para reconectar (troca de aba, rede instável)
      s.graceTimer = setTimeout(() => { if (!s.clients.size && sessions.has(s.sid)) endSession(s, true); }, 15000);
    }
    broadcastPresence();
  });
}

function chatSend(body) {
  const s = sessions.get(str(body.sid, 40));
  if (!s) return { status: 401, error: 'Sessão expirada. Entre novamente.' };
  const text = strMulti(body.text, 400).replace(/\n{3,}/g, '\n\n');
  if (!text) return { status: 400, error: 'Mensagem vazia.' };
  if (s.role !== 'admin') {
    if (findBan(s.uid, s.ip)) return { status: 403, error: 'Você está banido.' };
    const m = muteInfo(s.uid);
    if (m) return { status: 403, error: m.until === 0 ? 'Você está silenciado.' : `Você está silenciado até ${new Date(m.until).toLocaleTimeString('pt-BR', { timeZone: 'America/Maceio', hour: '2-digit', minute: '2-digit' })}.` };
    if (now() - s.lastMsg < 1200) return { status: 429, error: 'Calma! Espere um segundinho entre as mensagens.' };
    if (limited('msg:' + s.uid, 15, 30000)) return { status: 429, error: 'Muitas mensagens seguidas. Aguarde.' };
  }
  s.lastMsg = now();
  const isAnnounce = s.role === 'admin' && body.announce === true;
  pushMessage({ id: uid('m'), type: isAnnounce ? 'announce' : 'user', sid: s.sid, nick: s.nick, role: s.role, text, at: now() });
  return { status: 200, data: { ok: true } };
}

function chatMod(body) {
  const me = sessions.get(str(body.sid, 40));
  if (!me) return { status: 401, error: 'Sessão expirada.' };
  if (!isStaff(me)) return { status: 403, error: 'Sem permissão.' };
  const action = str(body.action, 20);
  const reason = str(body.reason, 120);

  if (action === 'clear') {
    if (me.role !== 'admin') return { status: 403, error: 'Só o admin pode limpar o chat.' };
    db.chat.messages = [];
    broadcast('cleared', {});
    systemMsg(`👑 ${me.nick} limpou o bate-papo`);
    return { status: 200, data: { ok: true } };
  }
  if (action === 'delete') {
    const id = str(body.messageId, 40);
    const i = db.chat.messages.findIndex((m) => m.id === id);
    if (i < 0) return { status: 404, error: 'Mensagem não encontrada.' };
    const m = db.chat.messages[i];
    if (me.role === 'mod' && m.role === 'admin') return { status: 403, error: 'Moderador não pode apagar mensagem do admin.' };
    db.chat.messages.splice(i, 1);
    broadcast('deleted', { id });
    save();
    return { status: 200, data: { ok: true } };
  }

  const target = sessions.get(str(body.target, 40));
  if (!target) return { status: 404, error: 'Usuário não está mais online.' };
  if (target.sid === me.sid) return { status: 400, error: 'Você não pode fazer isso consigo mesmo.' };
  if (target.role === 'admin') return { status: 403, error: 'Não é possível moderar o admin.' };
  if (me.role === 'mod' && target.role === 'mod') return { status: 403, error: 'Moderador não pode moderar outro moderador.' };

  const by = me.nick;
  switch (action) {
    case 'mute': {
      const minutes = int(body.minutes, 10);
      db.chat.mutes[target.uid] = { nick: target.nick, until: minutes === 0 ? 0 : now() + minutes * 60000, by, reason };
      save();
      systemMsg(`🔇 ${target.nick} foi silenciado${minutes ? ` por ${minutes} min` : ''} por ${by}${reason ? ` (${reason})` : ''}`);
      sendTo(target, 'me', { muted: db.chat.mutes[target.uid] });
      broadcastPresence();
      break;
    }
    case 'unmute': {
      delete db.chat.mutes[target.uid];
      save();
      systemMsg(`🔊 ${target.nick} pode falar novamente`);
      sendTo(target, 'me', { muted: null });
      broadcastPresence();
      break;
    }
    case 'kick': {
      systemMsg(`👢 ${target.nick} foi expulso do bate-papo por ${by}${reason ? ` (${reason})` : ''}`);
      target.announced = false;
      endSession(target, false, 'Você foi expulso do bate-papo.' + (reason ? ' Motivo: ' + reason : ''));
      break;
    }
    case 'ban': {
      db.chat.bans = db.chat.bans.filter((b) => b.uid !== target.uid);
      db.chat.bans.push({ id: uid('b'), uid: target.uid, ip: target.ip, nick: target.nick, by, reason, at: now() });
      delete db.chat.mods[target.uid];
      save();
      systemMsg(`⛔ ${target.nick} foi banido do bate-papo por ${by}${reason ? ` (${reason})` : ''}`);
      target.announced = false;
      endSession(target, false, 'Você foi banido do bate-papo.' + (reason ? ' Motivo: ' + reason : ''));
      break;
    }
    case 'promote': {
      if (me.role !== 'admin') return { status: 403, error: 'Só o admin pode dar poder.' };
      db.chat.mods[target.uid] = target.nick;
      target.role = 'mod';
      save();
      systemMsg(`🛡️ ${target.nick} agora é MODERADOR (poder dado por 👑 ${by})`);
      sendTo(target, 'me', { role: 'mod' });
      broadcastPresence();
      break;
    }
    case 'demote': {
      if (me.role !== 'admin') return { status: 403, error: 'Só o admin pode remover poder.' };
      delete db.chat.mods[target.uid];
      target.role = 'user';
      save();
      systemMsg(`${target.nick} não é mais moderador`);
      sendTo(target, 'me', { role: 'user' });
      broadcastPresence();
      break;
    }
    default:
      return { status: 400, error: 'Ação desconhecida.' };
  }
  return { status: 200, data: { ok: true } };
}

/* ------------------------------------------------------------------ */
/* Pedidos (registro + baixa de estoque opcional)                       */
/* ------------------------------------------------------------------ */
function createOrder(req, body) {
  const ip = clientIp(req);
  if (limited('order:' + ip, 6, 10 * 60000)) return { status: 429, error: 'Muitos pedidos em pouco tempo. Aguarde alguns minutos.' };
  const items = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
  if (!items.length) return { status: 400, error: 'Carrinho vazio.' };
  const lines = [];
  let subtotal = 0;
  const needP = {}, needF = {};
  for (const it of items) {
    const q = Math.min(50, Math.max(1, int(it.qty, 1)));
    needP[it.productId] = (needP[it.productId] || 0) + q;
    if (it.flavorId) needF[it.flavorId] = (needF[it.flavorId] || 0) + q;
  }
  for (const it of items) {
    const p = db.products.find((x) => x.id === it.productId && x.active);
    if (!p) return { status: 400, error: 'Um dos produtos não está mais disponível. Atualize a página.' };
    const qty = Math.min(50, Math.max(1, int(it.qty, 1)));
    if (p.stock < needP[p.id]) return { status: 409, error: `Estoque insuficiente de ${p.name} (restam ${p.stock}).` };
    let flavor = null;
    if (p.needsIce && it.flavorId) {
      flavor = db.flavors.find((f) => f.id === it.flavorId && f.active);
      if (!flavor) return { status: 400, error: 'Um dos sabores de gelo acabou. Escolha outro.' };
      if (flavor.stock < needF[flavor.id]) return { status: 409, error: `Gelo de ${flavor.name} com estoque insuficiente (restam ${flavor.stock}).` };
    }
    // opções escolhidas (índice por grupo); sem escolha = primeira opção
    const picks = Array.isArray(it.opts) ? it.opts : [];
    const chosen = (p.options || []).map((g, gi) => { const c = g.choices[int(picks[gi], 0)] || g.choices[0]; return { group: g.name, label: c.label, price: c.price }; });
    const unit = (p.promoPrice != null && p.promoPrice < p.price ? p.promoPrice : p.price) + (flavor ? flavor.price : 0) + chosen.reduce((a, c) => a + c.price, 0);
    subtotal += unit * qty;
    lines.push({ productId: p.id, name: p.name, qty, unit, options: chosen, flavor: flavor ? flavor.name : (p.needsIce ? 'Gelo comum' : null), flavorId: flavor ? flavor.id : null, note: str(it.note, 120) });
  }
  const delivery = body.mode === 'entrega';
  const fee = delivery ? db.settings.deliveryFee || 0 : 0;
  const order = {
    id: 'SMK' + String(Date.now()).slice(-5),
    at: now(),
    customer: str(body.name, 60),
    mode: delivery ? 'entrega' : 'retirada',
    address: delivery ? str(body.address, 200) : '',
    payment: str(body.payment, 30),
    change: str(body.change, 30),
    note: str(body.note, 200),
    items: lines,
    subtotal: Math.round(subtotal * 100) / 100,
    fee,
    total: Math.round((subtotal + fee) * 100) / 100
  };
  if (db.settings.autoStock) {
    for (const l of lines) {
      const p = db.products.find((x) => x.id === l.productId); if (p) p.stock = Math.max(0, p.stock - l.qty);
      if (l.flavorId) { const f = db.flavors.find((x) => x.id === l.flavorId); if (f) f.stock = Math.max(0, f.stock - l.qty); }
    }
  }
  db.orders.unshift(order);
  db.orders = db.orders.slice(0, 300);
  save();
  if (db.settings.autoStock) broadcastStore();
  return { status: 200, data: { order } };
}

/* Avisa todos os visitantes (inclusive quem não está no chat) quando o cardápio muda */
const storeListeners = new Set();
function broadcastStore() {
  const line = `event: store\ndata: ${JSON.stringify(publicStore())}\n\n`;
  for (const res of storeListeners) { try { res.write(line); } catch {} }
}

/* ------------------------------------------------------------------ */
/* Arquivos estáticos                                                   */
/* ------------------------------------------------------------------ */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json'
};
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, 'Proibido');
  if (rel === '/index.html') {
    try {
      if (!indexCache) indexCache = fs.readFileSync(file, 'utf8').replace(/(\/(?:css|js)\/[\w.-]+\.(?:css|js))"/g, `$1?v=${BUILD}"`);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(req.method === 'HEAD' ? undefined : indexCache);
    } catch { return send(res, 404, 'Não encontrado'); }
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Não encontrado');
    const ext = path.extname(file).toLowerCase();
    const media = ext === '.mp4' || ext === '.mp3' || ext === '.webm';
    const cache = ext === '.html' ? 'no-cache' : media ? 'public, max-age=86400' : 'public, max-age=3600';
    const type = MIME[ext] || 'application/octet-stream';
    // Envio em partes (Range): obrigatório para vídeo/áudio no iPhone (Safari)
    const range = req.headers.range;
    if (range && /^bytes=\d*-\d*$/.test(range)) {
      let [a, b] = range.slice(6).split('-');
      let start = a === '' ? Math.max(0, st.size - Number(b)) : Number(a);
      let end = a !== '' && b !== '' ? Math.min(Number(b), st.size - 1) : st.size - 1;
      if (start >= st.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': cache, 'Accept-Ranges': 'bytes' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

/* ------------------------------------------------------------------ */
/* Rotas                                                                */
/* ------------------------------------------------------------------ */
async function handleApi(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  const reply = (r) => r.error ? send(res, r.status, { error: r.error }) : send(res, r.status, r.data);

  /* --- público --- */
  if (p === '/api/health') return send(res, 200, { ok: true, storage: USE_REDIS ? 'upstash' : 'file' });
  if (p === '/api/store' && m === 'GET') return send(res, 200, publicStore());
  if (p === '/api/store/stream' && m === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 5000\n\n');
    storeListeners.add(res);
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
    req.on('close', () => { clearInterval(ping); storeListeners.delete(res); });
    return;
  }
  if (p === '/api/orders' && m === 'POST') return reply(createOrder(req, await readBody(req)));

  /* --- chat --- */
  if (p === '/api/chat/join' && m === 'POST') return reply(chatJoin(req, await readBody(req)));
  if (p === '/api/chat/stream' && m === 'GET') return chatStream(req, res, url.searchParams.get('sid') || '');
  if (p === '/api/chat/send' && m === 'POST') return reply(chatSend(await readBody(req)));
  if (p === '/api/chat/mod' && m === 'POST') return reply(chatMod(await readBody(req)));
  if (p === '/api/chat/leave' && m === 'POST') {
    const b = await readBody(req); const s = sessions.get(str(b.sid, 40));
    if (s) endSession(s, true);
    return send(res, 200, { ok: true });
  }

  /* --- admin login --- */
  if (p === '/api/admin/login' && m === 'POST') {
    const ip = clientIp(req);
    if (!ADMIN_PASSWORD) return send(res, 503, { error: 'Login de admin desativado: configure a variável ADMIN_PASSWORD no servidor.' });
    if (limited('login:' + ip, 6, 10 * 60000)) return send(res, 429, { error: 'Muitas tentativas. Tente de novo em 10 minutos.' });
    const b = await readBody(req);
    if (!checkPassword(b.password)) return send(res, 401, { error: 'Senha incorreta.' });
    return send(res, 200, { token: signToken() });
  }

  /* --- daqui pra baixo: só admin --- */
  if (p.startsWith('/api/admin/')) {
    if (!isAdminReq(req)) return send(res, 401, { error: 'Faça login como admin.' });
    const parts = p.split('/').filter(Boolean); // api admin <res> <id>
    const resource = parts[2]; const id = parts[3];

    if (resource === 'check') return send(res, 200, { ok: true });

    if (resource === 'products') {
      if (m === 'POST' && !id) {
        const b = await readBody(req);
        const prod = cleanProduct(Object.assign({ name: 'Novo produto', category: db.categories[0] || 'Copões', description: '', price: 0, promoPrice: null, stock: 0, active: true, featured: false, needsIce: true, color: '#f5c400', emoji: '🥤', image: '' }, b), { id: uid('p') });
        if (!db.categories.includes(prod.category)) db.categories.push(prod.category);
        db.products.push(prod); save(); broadcastStore();
        return send(res, 200, { product: prod });
      }
      const idx = db.products.findIndex((x) => x.id === id);
      if (idx < 0) return send(res, 404, { error: 'Produto não encontrado.' });
      if (m === 'PUT') {
        const b = await readBody(req);
        db.products[idx] = cleanProduct(b, db.products[idx]);
        if (!db.categories.includes(db.products[idx].category)) db.categories.push(db.products[idx].category);
        save(); broadcastStore();
        return send(res, 200, { product: db.products[idx] });
      }
      if (m === 'DELETE') { db.products.splice(idx, 1); save(); broadcastStore(); return send(res, 200, { ok: true }); }
    }

    if (resource === 'reorder' && m === 'POST') {
      const b = await readBody(req);
      const ids = Array.isArray(b.ids) ? b.ids : [];
      const map = new Map(db.products.map((x) => [x.id, x]));
      const next = ids.map((i) => map.get(i)).filter(Boolean);
      for (const x of db.products) if (!next.includes(x)) next.push(x);
      db.products = next; save(); broadcastStore();
      return send(res, 200, { ok: true });
    }

    if (resource === 'categories' && m === 'PUT') {
      const b = await readBody(req);
      const cats = (Array.isArray(b.categories) ? b.categories : []).map((c) => str(c, 40)).filter(Boolean);
      const uniq = [...new Set(cats)];
      if (!uniq.length) return send(res, 400, { error: 'Precisa de pelo menos uma categoria.' });
      if (b.rename && b.rename.from && b.rename.to) {
        const from = str(b.rename.from, 40), to = str(b.rename.to, 40);
        for (const x of db.products) if (x.category === from) x.category = to;
      }
      db.categories = uniq;
      for (const x of db.products) if (!db.categories.includes(x.category)) x.category = db.categories[0];
      save(); broadcastStore();
      return send(res, 200, { categories: db.categories });
    }

    if (resource === 'flavors') {
      if (m === 'POST' && !id) {
        const b = await readBody(req);
        const f = cleanFlavor(Object.assign({ name: 'Novo sabor', color: '#7fd6ff', price: 0, stock: 0, active: true }, b), { id: uid('f') });
        db.flavors.push(f); save(); broadcastStore();
        return send(res, 200, { flavor: f });
      }
      const idx = db.flavors.findIndex((x) => x.id === id);
      if (idx < 0) return send(res, 404, { error: 'Sabor não encontrado.' });
      if (m === 'PUT') { db.flavors[idx] = cleanFlavor(await readBody(req), db.flavors[idx]); save(); broadcastStore(); return send(res, 200, { flavor: db.flavors[idx] }); }
      if (m === 'DELETE') { db.flavors.splice(idx, 1); save(); broadcastStore(); return send(res, 200, { ok: true }); }
    }

    if (resource === 'settings' && m === 'PUT') {
      db.settings = cleanSettings(await readBody(req)); save(); broadcastStore();
      return send(res, 200, { settings: db.settings });
    }

    if (resource === 'orders') {
      if (m === 'GET') return send(res, 200, { orders: db.orders.slice(0, 100) });
      if (m === 'DELETE') { db.orders = []; save(); return send(res, 200, { ok: true }); }
    }

    if (resource === 'chat') {
      if (m === 'GET') {
        const mutes = Object.entries(db.chat.mutes)
          .filter(([, v]) => v.until === 0 || v.until > now())
          .map(([k, v]) => ({ uid: k, nick: v.nick, until: v.until, by: v.by, reason: v.reason }));
        const mods = Object.entries(db.chat.mods).map(([k, v]) => ({ uid: k, nick: v }));
        return send(res, 200, { bans: db.chat.bans, mutes, mods, online: onlineList().length });
      }
      if (m === 'POST') {
        const b = await readBody(req);
        const target = str(b.uid, 40);
        if (b.action === 'unban') { db.chat.bans = db.chat.bans.filter((x) => x.id !== str(b.id, 40)); save(); return send(res, 200, { ok: true }); }
        if (b.action === 'unmute') {
          delete db.chat.mutes[target]; save();
          for (const s of sessions.values()) if (s.uid === target) sendTo(s, 'me', { muted: null });
          broadcastPresence();
          return send(res, 200, { ok: true });
        }
        if (b.action === 'demote') {
          delete db.chat.mods[target]; save();
          for (const s of sessions.values()) if (s.uid === target) { s.role = 'user'; sendTo(s, 'me', { role: 'user' }); }
          broadcastPresence();
          return send(res, 200, { ok: true });
        }
        if (b.action === 'clear') {
          db.chat.messages = []; broadcast('cleared', {}); save();
          return send(res, 200, { ok: true });
        }
        return send(res, 400, { error: 'Ação inválida.' });
      }
    }

    if (resource === 'backup' && m === 'GET') {
      return send(res, 200, JSON.stringify(db, null, 2), { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="smoke-backup.json"' });
    }
    if (resource === 'restore' && m === 'POST') {
      const b = await readBody(req, 2 * 1024 * 1024);
      if (!b || !Array.isArray(b.products)) return send(res, 400, { error: 'Arquivo de backup inválido.' });
      db = normalizeDb(b); save(); broadcastStore();
      return send(res, 200, { ok: true });
    }

    return send(res, 404, { error: 'Rota admin não encontrada.' });
  }

  send(res, 404, { error: 'Rota não encontrada.' });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, 'URL inválida'); }
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Método não permitido');
    serveStatic(req, res, url.pathname);
  } catch (e) {
    if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Erro interno.' });
    if (!e.status) console.error(e);
  }
});
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

loadDb().then(() => {
  server.listen(PORT, () => console.log(`💨 Smoke rodando em http://localhost:${PORT}  (armazenamento: ${USE_REDIS ? 'Upstash Redis' : 'arquivo local'})`));
});

async function shutdown() {
  clearTimeout(saveTimer);
  await persist();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
