/*
 * SMOKE — Adega & Copão (Vergel do Lago, Maceió)
 * Servidor Node.js SEM dependências externas (só módulos nativos).
 * - Serve o site (pasta /public)
 * - API do cardápio (produtos, gelos de sabor, configurações da loja)
 * - Equipe: logins no banco (admins editam tudo; funcionário recebe os pedidos)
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

// logins da equipe ficam no banco (db.users); na primeira vez são criados com a senha padrão
const DEFAULT_USERS = [['karen', 'Karen', 'admin'], ['juninho', 'Juninho', 'admin'], ['madsondanilo', 'Madson Danilo', 'admin'], ['smoke', 'Smoke (funcionário)', 'staff']];
const DEFAULT_PW = process.env.TEAM_DEFAULT_PASSWORD || '';
// 💎 dono do site (criador): só ele tem a aba "Poder MDx" e os poderes máximos
const OWNER = (process.env.OWNER_USER || 'madsondanilo').trim().toLowerCase();
const isOwner = (u) => !!u && u.user === OWNER; // senha inicial: variável no Render (não fica no código)
if (!DEFAULT_PW) console.warn('⚠️  TEAM_DEFAULT_PASSWORD não definida — os logins da equipe só são criados quando ela existir.');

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
  if (d.hoursV !== 1) { d.settings.hours = seed.settings.hours; d.settings.hoursAuto = true; d.hoursV = 1; }
  if (!Array.isArray(d.categories)) d.categories = seed.categories;
  if (!Array.isArray(d.products)) d.products = seed.products;
  if (!Array.isArray(d.flavors)) d.flavors = seed.flavors;
  if (!Array.isArray(d.orders)) d.orders = [];
  if ((!Array.isArray(d.users) || !d.users.length) && DEFAULT_PW) d.users = DEFAULT_USERS.map(([user, name, role]) => ({ user, name, role, pass: hashPw(DEFAULT_PW), v: 1, active: true }));
  if (!Array.isArray(d.users)) d.users = [];
  if (!Array.isArray(d.stockLog)) d.stockLog = [];
  // o dono nunca perde o acesso: sempre admin e ativo
  for (const u of d.users) if (u.user === OWNER) { u.role = 'admin'; u.active = true; }
  if (!Array.isArray(d.audit)) d.audit = [];
  if (!d.visits || typeof d.visits !== 'object') d.visits = {};
  if (!d.visitIds || typeof d.visitIds !== 'object' || !Array.isArray(d.visitIds.ids)) d.visitIds = { day: '', ids: [] };
  for (const p of d.products) { if (p.minStock == null) p.minStock = 5; if (!Array.isArray(p.options)) p.options = []; }
  d.chat = d.chat || {};
  if (!Array.isArray(d.chat.messages)) d.chat.messages = [];
  if (!Array.isArray(d.chat.bans)) d.chat.bans = [];
  if (!d.chat.mutes || typeof d.chat.mutes !== 'object') d.chat.mutes = {};
  if (!d.chat.mods || typeof d.chat.mods !== 'object') d.chat.mods = {};
  if (!d.chat.subs || typeof d.chat.subs !== 'object') d.chat.subs = {};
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
function hashPw(pw, salt = crypto.randomBytes(12).toString('hex')) { return salt + ':' + crypto.scryptSync(String(pw), salt, 32).toString('hex'); }
function checkPw(pw, stored) {
  const [salt, h] = String(stored || '').split(':'); if (!salt || !h) return false;
  const x = Buffer.from(crypto.scryptSync(String(pw || ''), salt, 32).toString('hex')), y = Buffer.from(h);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
const findUser = (login) => (db.users || []).find((u) => u.user === String(login || '').trim().toLowerCase() && u.active !== false);
function signToken(u) {
  const payload = Buffer.from(JSON.stringify({ u: u.user, v: u.v || 1, exp: now() + 14 * 864e5 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}
// devolve o usuário da equipe dono do token (admin ou funcionário), ou null
function userFromToken(tok) {
  if (!tok || typeof tok !== 'string') return null;
  const [payload, sig] = tok.split('.');
  if (!payload || !sig) return null;
  const expect = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!(p.exp > now())) return null;
    const u = findUser(p.u); return u && (u.v || 1) === p.v ? u : null;
  } catch { return null; }
}
const verifyToken = (tok) => !!userFromToken(tok);
function reqUser(req) { const h = req.headers.authorization || ''; return userFromToken(h.startsWith('Bearer ') ? h.slice(7) : ''); }
const pubUser = (u) => ({ user: u.user, name: u.name, role: u.role, owner: isOwner(u) });

/* ------------------------------------------------------------------ */
/* 💎 Registro de tudo que a equipe faz (só o dono vê)                  */
/* ------------------------------------------------------------------ */
function audit(who, action, ip) {
  db.audit.unshift({ at: now(), who: str(who, 40), action: str(action, 200), ip: str(ip, 60) });
  if (db.audit.length > 800) db.audit.length = 800;
  save();
}
const AUDIT_NAMES = { products: 'Bebidas', flavors: 'Gelos', settings: 'Configurações da loja', stock: 'Estoque', orders: 'Pedidos', chat: 'Bate-papo', categories: 'Categorias', reorder: 'Ordem do cardápio', restore: 'Restaurou um backup', password: 'Trocou a própria senha', whatsapp: 'Robô do WhatsApp', owner: 'Poder MDx' };
function auditLabel(m, resource, id, sub) {
  const verb = { POST: 'ação em', PUT: 'editou', DELETE: 'apagou' }[m] || m;
  let what = AUDIT_NAMES[resource] || resource;
  if (resource === 'products' && id) { const pr = db.products.find((x) => x.id === id); what += ' → ' + (pr ? pr.name : id) + (sub ? ' (' + sub + ')' : ''); }
  else if (resource === 'flavors' && id) { const f = db.flavors.find((x) => x.id === id); what += ' → ' + (f ? f.name : id); }
  else if (resource === 'stock' && id) { const pr = db.products.find((x) => x.id === id); what += ' → ' + (pr ? pr.name : id); }
  else if (id) what += ' → ' + id + (sub ? '/' + sub : '');
  return verb + ' ' + what;
}

/* ------------------------------------------------------------------ */
/* 💎 Contador de visitantes (pessoas únicas por dia, sem guardar IP)   */
/* ------------------------------------------------------------------ */
let visitSet = null;
function countVisit(req) {
  const day = dayKey(now());
  if (db.visitIds.day !== day) { db.visitIds = { day, ids: [] }; visitSet = null; }
  if (!visitSet) visitSet = new Set(db.visitIds.ids);
  const v = db.visits[day] || (db.visits[day] = { views: 0, uniq: 0 });
  v.views++;
  const h = crypto.createHash('sha256').update(SECRET + '|' + day + '|' + clientIp(req) + '|' + (req.headers['user-agent'] || '')).digest('hex').slice(0, 12);
  if (!visitSet.has(h)) { visitSet.add(h); if (db.visitIds.ids.length < 20000) db.visitIds.ids.push(h); v.uniq++; }
  const keys = Object.keys(db.visits).sort();
  while (keys.length > 90) delete db.visits[keys.shift()];
  save();
}

/* ------------------------------------------------------------------ */
/* Cardápio                                                             */
/* ------------------------------------------------------------------ */
/* ------------------------------------------------------------------ */
/* Horário de funcionamento (abre e fecha sozinha)                      */
/* Seg–qui 16:00 às 02:00 • sex–dom 16:00 às 03:30 (horário de Maceió)  */
/* ------------------------------------------------------------------ */
const OPEN_MIN = 16 * 60;
const closeMinFor = (startDay) => (startDay >= 1 && startDay <= 4 ? 2 * 60 : 3 * 60 + 30); // dia em que a noite começou
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
function schedule(t = now()) {
  const d = new Date(t - 3 * 3600e3), day = d.getUTCDay(), min = d.getUTCHours() * 60 + d.getUTCMinutes();
  const y = (day + 6) % 7;
  if (min >= OPEN_MIN) return { open: true, text: `Aberto até ${hhmm(closeMinFor(day))}`, next: t + ((24 * 60 - min) + closeMinFor(day)) * 60e3 };
  if (min < closeMinFor(y)) return { open: true, text: `Aberto até ${hhmm(closeMinFor(y))}`, next: t + (closeMinFor(y) - min) * 60e3 };
  return { open: false, text: 'Abre hoje às 16h', next: t + (OPEN_MIN - min) * 60e3 };
}
// o admin pode abrir/fechar na mão: vale até a próxima troca do horário
function openState() {
  const s = db.settings, sc = schedule();
  if (s.hoursAuto === false) return { open: !!s.isOpen, text: s.isOpen ? 'Aberto agora' : 'Fechado no momento', auto: false };
  const o = s.override;
  if (o && o.until > now()) return { open: !!o.open, text: o.open ? 'Aberto agora' : 'Fechado no momento', auto: true, manual: true };
  return { open: sc.open, text: sc.text, auto: true };
}
let lastOpen = null;
setInterval(() => { const o = openState().open; if (lastOpen !== null && o !== lastOpen) broadcastStore(); lastOpen = o; }, 30000).unref();

function publicStore() {
  const st = openState();
  return {
    settings: Object.assign({}, db.settings, { isOpen: st.open, openText: st.text, openAuto: st.auto, override: undefined, couriers: undefined }), // números dos entregadores não ficam públicos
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
  if ('image' in input) { const u = str(input.image, 500); p.image = /^https?:\/\//i.test(u) || u.startsWith('/img/') || u.startsWith('/pimg/') ? u : ''; }
  if ('options' in input) p.options = cleanOptions(input.options);
  if ('minStock' in input) p.minStock = int(input.minStock, 5);
  if ('cost' in input) p.cost = input.cost === '' || input.cost == null ? null : money(input.cost);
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
  mapsQuery: 200, hours: 300, instagram: 60, about: 2000, deliveryNote: 200, announcement: 200, couriers: 600
};
function cleanSettings(input) {
  const s = Object.assign({}, db.settings);
  for (const [k, max] of Object.entries(SETTINGS_FIELDS)) {
    if (k in input) s[k] = k === 'about' || k === 'hours' || k === 'couriers' ? strMulti(input[k], max) : str(input[k], max);
  }
  if ('whatsapp' in input) s.whatsapp = String(input.whatsapp).replace(/\D/g, '').slice(0, 15);
  if ('instagram' in input) s.instagram = str(input.instagram, 60).replace(/^@/, '');
  if ('deliveryFee' in input) s.deliveryFee = money(input.deliveryFee);
  if ('minOrder' in input) s.minOrder = money(input.minOrder);
  if ('hoursAuto' in input) { s.hoursAuto = !!input.hoursAuto; s.override = null; }
  if ('isOpen' in input) {
    s.isOpen = !!input.isOpen;
    // horário automático ligado: abrir/fechar na mão vale até a próxima troca do horário
    if (s.hoursAuto !== false && !('hoursAuto' in input)) s.override = schedule().open === s.isOpen ? null : { open: s.isOpen, until: schedule().next };
  }
  if ('autoStock' in input) s.autoStock = !!input.autoStock;
  if ('musicOn' in input) s.musicOn = !!input.musicOn;
  return s;
}

/* ------------------------------------------------------------------ */
/* Bate-papo (SSE)                                                      */
/* ------------------------------------------------------------------ */
const sessions = new Map();   // sid -> { sid, uid, nick, role, ip, clients:Set<res>, lastMsg, joinedAt }
const MAX_HISTORY = 500;
const HISTORY_MS = 24 * 3600e3; // mensagens somem sozinhas depois de 24 h (o admin pode limpar antes)
const RECONNECT_MS = 10 * 60e3; // quem minimiza o celular continua no chat por até 10 min sem conexão
// nome de cada um no bate-papo (a equipe não precisa digitar)
const CHAT_NAMES = { karen: 'Karen', juninho: 'Juninho', madsondanilo: 'Madson Danilo', smoke: 'Smoke' };
const chatNameOf = (u) => CHAT_NAMES[u.user] || u.name || u.user;
// evita encher o chat de "entrou/saiu" quando a pessoa só recarrega ou volta pro app
const PRESENCE_QUIET_MS = 20 * 60e3;
const lastPresence = new Map(); // nick minúsculo -> último momento em que esteve no chat
setInterval(() => { const lim = now() - PRESENCE_QUIET_MS; for (const [k, t] of lastPresence) if (t < lim) lastPresence.delete(k); }, 10 * 60e3).unref();
function pruneHistory() {
  const lim = now() - HISTORY_MS, n = db.chat.messages.length;
  db.chat.messages = db.chat.messages.filter((m) => m.at > lim);
  if (db.chat.messages.length !== n) save();
}
setInterval(pruneHistory, 10 * 60e3).unref();

function roleOf(s) { return s.role; }
function isStaff(s) { return s && (s.role === 'admin' || s.role === 'mod' || s.role === 'submod'); }
const RANK = { user: 0, submod: 1, mod: 2, admin: 3 };

function onlineList() {
  const seen = new Map();
  for (const s of sessions.values()) {
    // quem minimizou o celular continua aparecendo (a sessão espera até 10 min)
    const m = db.chat.mutes[s.uid];
    seen.set(s.sid, { sid: s.sid, nick: s.nick, role: s.role, official: !!s.official, dev: !!s.owner, muted: !!(m && (m.until === 0 || m.until > now())) });
  }
  const order = { admin: 0, mod: 1, submod: 2, user: 3 };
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
  let nick = str(body.nick, 20).replace(/\s+/g, ' ');
  if (body.adminToken) { const tu = userFromToken(body.adminToken); if (tu) nick = chatNameOf(tu); }
  if (!/^[a-z0-9]{8,40}$/i.test(userId)) return { status: 400, error: 'Identificador inválido. Recarregue a página.' };
  if (nick.length < 3) return { status: 400, error: 'O nickname precisa ter pelo menos 3 caracteres.' };
  if (!/^[\p{L}\p{N} _.\-]+$/u.test(nick)) return { status: 400, error: 'Use apenas letras, números, espaço, ponto, _ ou -.' };
  const teamUser = userFromToken(body.adminToken);
  const admin = !!teamUser;
  if (!admin) {
    const ban = findBan(userId, ip);
    if (ban) return { status: 403, error: 'Você foi banido do bate-papo.' + (ban.reason ? ' Motivo: ' + ban.reason : '') };
    if (RESERVED.test(nick)) return { status: 400, error: 'Esse nickname é reservado. Escolha outro.' };
  }
  for (const s of sessions.values()) {
    if (s.uid !== userId && s.nick.toLowerCase() === nick.toLowerCase()) {
      if (admin) { endSession(s, false); continue; } // mesma pessoa da equipe em outro aparelho: fica só o novo
      return { status: 409, error: 'Esse nickname já está em uso no momento.' };
    }
  }
  if (limited('join:' + ip, 20, 60000)) return { status: 429, error: 'Muitas tentativas. Aguarde um pouco.' };

  // reaproveita sessão do mesmo navegador
  for (const s of sessions.values()) if (s.uid === userId) { endSession(s, false); }
  const role = admin ? 'admin' : db.chat.mods[userId] ? 'mod' : db.chat.subs[userId] ? 'submod' : 'user';
  if (role === 'mod') db.chat.mods[userId] = nick;
  if (role === 'submod') db.chat.subs[userId] = nick;
  const s = { sid: uid('s'), uid: userId, nick, role, official: !!(teamUser && teamUser.user === 'smoke'), owner: isOwner(teamUser), ip, clients: new Set(), lastMsg: 0, joinedAt: now(), graceTimer: null, announced: false };
  sessions.set(s.sid, s);
  // sessão sem conexão por 30s é descartada
  s.graceTimer = setTimeout(() => { if (!s.clients.size) sessions.delete(s.sid); }, 30000);
  return { status: 200, data: { sid: s.sid, nick, role, official: s.official, dev: !!s.owner } };
}

function endSession(s, announce = true, reason) {
  clearTimeout(s.graceTimer);
  for (const res of s.clients) {
    try { if (reason) res.write(`event: kicked\ndata: ${JSON.stringify({ reason })}\n\n`); res.end(); } catch {}
  }
  s.clients.clear();
  sessions.delete(s.sid);
  if (s.announced) lastPresence.set(s.nick.toLowerCase(), now());
  const stillHere = [...sessions.values()].some((o) => o.nick.toLowerCase() === s.nick.toLowerCase());
  if (announce && s.announced && !stillHere) systemMsg(`${s.nick} saiu do bate-papo`);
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
    me: { sid: s.sid, nick: s.nick, role: s.role, official: !!s.official, dev: !!s.owner, muted: muteInfo(s.uid) },
    history: db.chat.messages.filter((m) => m.at > now() - HISTORY_MS).slice(-150),
    online: onlineList()
  });
  if (!s.announced) {
    s.announced = true;
    const k = s.nick.toLowerCase(), last = lastPresence.get(k);
    lastPresence.set(k, now());
    const tag = s.role === 'admin' ? '👑 ' : s.role === 'mod' ? '🥈 ' : s.role === 'submod' ? '🥉 ' : '';
    if (!last || now() - last > PRESENCE_QUIET_MS) systemMsg(`${tag}${s.nick} entrou no bate-papo`);
  }
  broadcastPresence();
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 20000);
  req.on('close', () => {
    clearInterval(ping);
    s.clients.delete(res);
    if (!s.clients.size && sessions.has(s.sid)) {
      // celular minimizado / rede caiu: continua no chat por até 10 min esperando voltar
      s.graceTimer = setTimeout(() => { if (!s.clients.size && sessions.has(s.sid)) endSession(s, true); }, RECONNECT_MS);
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
  pushMessage({ id: uid('m'), type: isAnnounce ? 'announce' : 'user', sid: s.sid, nick: s.nick, role: s.role, official: !!s.official, dev: !!s.owner, text, at: now() });
  return { status: 200, data: { ok: true } };
}

function chatMod(body) {
  const me = sessions.get(str(body.sid, 40));
  if (!me) return { status: 401, error: 'Sessão expirada.' };
  if (!isStaff(me)) return { status: 403, error: 'Sem permissão.' };
  const action = str(body.action, 20);
  const reason = str(body.reason, 120);
  const by = me.nick;
  // permissões: sub-moderador só silencia; moderador silencia, expulsa, bane e apaga; admin faz tudo
  const CAN = { mute: 1, unmute: 1, kick: 2, ban: 2, unban: 2, delete: 2, clear: 3, promote: 3, promote_sub: 3, demote: 3 };
  if (!(action in CAN)) return { status: 400, error: 'Ação desconhecida.' };
  if (RANK[me.role] < CAN[action]) return { status: 403, error: me.role === 'submod' ? 'Sub-moderador só pode silenciar.' : 'Sem permissão para isso.' };
  // ações pela lista (quem não está mais online)
  if (action === 'unban' && body.banId) {
    const before = db.chat.bans.length;
    db.chat.bans = db.chat.bans.filter((x) => x.id !== str(body.banId, 40));
    if (db.chat.bans.length === before) return { status: 404, error: 'Ban não encontrado.' };
    save(); return { status: 200, data: { ok: true } };
  }
  if (action === 'unmute' && body.uid && !body.target) {
    const u = str(body.uid, 40), m = db.chat.mutes[u];
    if (!m) return { status: 404, error: 'Não está silenciado.' };
    delete db.chat.mutes[u]; save();
    for (const t of sessions.values()) if (t.uid === u) sendTo(t, 'me', { muted: null });
    systemMsg(`🔊 ${m.nick} pode falar novamente`); broadcastPresence();
    return { status: 200, data: { ok: true } };
  }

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
    if (me.role !== 'admin' && (RANK[m.role] || 0) >= RANK[me.role]) return { status: 403, error: 'Você não pode apagar essa mensagem.' };
    db.chat.messages.splice(i, 1);
    broadcast('deleted', { id });
    save();
    return { status: 200, data: { ok: true } };
  }

  const target = sessions.get(str(body.target, 40));
  if (!target) return { status: 404, error: 'Usuário não está mais online.' };
  if (target.sid === me.sid) return { status: 400, error: 'Você não pode fazer isso consigo mesmo.' };
  if (target.owner) return { status: 403, error: 'Ninguém modera o dono do site. 💎' };
  if (target.role === 'admin' && !me.owner) return { status: 403, error: 'Não é possível moderar o admin.' };
  if (me.role !== 'admin' && RANK[target.role] >= RANK[me.role]) return { status: 403, error: 'Você só pode moderar quem está abaixo de você.' };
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
      delete db.chat.mods[target.uid]; delete db.chat.subs[target.uid];
      save();
      systemMsg(`⛔ ${target.nick} foi banido do bate-papo por ${by}${reason ? ` (${reason})` : ''}`);
      target.announced = false;
      endSession(target, false, 'Você foi banido do bate-papo.' + (reason ? ' Motivo: ' + reason : ''));
      break;
    }
    case 'promote':
    case 'promote_sub': {
      const toMod = action === 'promote';
      delete db.chat.mods[target.uid]; delete db.chat.subs[target.uid];
      (toMod ? db.chat.mods : db.chat.subs)[target.uid] = target.nick;
      target.role = toMod ? 'mod' : 'submod';
      save();
      systemMsg(toMod ? `🥈 ${target.nick} agora é MODERADOR (poder dado por 👑 ${by})` : `🥉 ${target.nick} agora é SUB-MODERADOR (poder dado por 👑 ${by})`);
      sendTo(target, 'me', { role: target.role });
      broadcastPresence();
      break;
    }
    case 'demote': {
      delete db.chat.mods[target.uid]; delete db.chat.subs[target.uid];
      target.role = 'user';
      save();
      systemMsg(`${target.nick} não tem mais poder no bate-papo`);
      sendTo(target, 'me', { role: 'user' });
      broadcastPresence();
      break;
    }
    default:
      return { status: 400, error: 'Ação desconhecida.' };
  }
  return { status: 200, data: { ok: true } };
}

function chatLists() {
  const mutes = Object.entries(db.chat.mutes).filter(([, v]) => v.until === 0 || v.until > now())
    .map(([k, v]) => ({ uid: k, nick: v.nick, until: v.until, by: v.by, reason: v.reason }));
  const mods = Object.entries(db.chat.mods).map(([k, v]) => ({ uid: k, nick: v, level: 'mod' }))
    .concat(Object.entries(db.chat.subs).map(([k, v]) => ({ uid: k, nick: v, level: 'submod' })));
  return { bans: db.chat.bans, mutes, mods, online: onlineList().length };
}

/* ------------------------------------------------------------------ */
/* Estoque (movimentações registradas)                                  */
/* ------------------------------------------------------------------ */
function stockMove(p, delta, reason, by) {
  if (!delta) return;
  p.stock = Math.max(0, (Number(p.stock) || 0) + delta);
  db.stockLog.unshift({ at: now(), productId: p.id, name: p.name, delta, after: p.stock, reason: str(reason, 80), by: str(by, 40) });
  db.stockLog = db.stockLog.slice(0, 1500);
}
function orderStock(o, sign, by) {
  for (const l of o.items) { const p = db.products.find((x) => x.id === l.productId); if (p) stockMove(p, sign * l.qty, (sign < 0 ? 'Venda' : 'Devolução') + ' pedido #' + o.id, by); }
}

/* ------------------------------------------------------------------ */
/* Painel (dashboard)                                                   */
/* ------------------------------------------------------------------ */
const TZ_MS = 3 * 3600e3; // Maceió (UTC-3)
const dayKey = (t) => new Date(t - TZ_MS).toISOString().slice(0, 10);
const SOLD = ['aceito', 'saiu p/ entrega', 'pronto p/ retirada', 'concluído'];
function dashboard() {
  const t = now(), today = dayKey(t);
  const sold = db.orders.filter((o) => SOLD.includes(o.status));
  const since = (days) => sold.filter((o) => o.at >= t - days * 864e5);
  const sum = (arr) => Math.round(arr.reduce((a, o) => a + (o.total || 0), 0) * 100) / 100;
  const pack = (arr) => ({ orders: arr.length, revenue: sum(arr), avg: arr.length ? Math.round(sum(arr) / arr.length * 100) / 100 : 0 });
  const todayArr = sold.filter((o) => dayKey(o.at) === today);
  const byDay = [];
  for (let i = 13; i >= 0; i--) { const k = dayKey(t - i * 864e5); const arr = sold.filter((o) => dayKey(o.at) === k); byDay.push({ day: k, orders: arr.length, revenue: sum(arr) }); }
  const m30 = since(30), top = {}, pay = {}, mode = {}, hours = Array(24).fill(0), cats = {};
  for (const o of m30) {
    pay[o.payment || '—'] = (pay[o.payment || '—'] || 0) + 1;
    mode[o.mode] = (mode[o.mode] || 0) + 1;
    hours[new Date(o.at - TZ_MS).getUTCHours()]++;
    for (const l of o.items) {
      const x = (top[l.name] = top[l.name] || { name: l.name, qty: 0, revenue: 0 }); x.qty += l.qty; x.revenue += l.unit * l.qty;
      const p = db.products.find((y) => y.id === l.productId); const c = p ? p.category : 'Outros';
      cats[c] = (cats[c] || 0) + l.unit * l.qty;
    }
  }
  const prods = db.products.filter((p) => p.active);
  const low = prods.filter((p) => p.stock > 0 && p.stock <= (p.minStock || 0)).map((p) => ({ id: p.id, name: p.name, stock: p.stock, min: p.minStock }));
  const out = prods.filter((p) => p.stock <= 0).map((p) => ({ id: p.id, name: p.name }));
  return {
    today: pack(todayArr), d7: pack(since(7)), d30: pack(m30),
    pending: db.orders.filter((o) => o.status === 'novo').length,
    refusedToday: db.orders.filter((o) => o.status === 'recusado' && dayKey(o.at) === today).length,
    byDay, top: Object.values(top).sort((a, b) => b.qty - a.qty).slice(0, 10).map((x) => ({ ...x, revenue: Math.round(x.revenue * 100) / 100 })),
    payment: pay, mode, hours, categories: cats,
    stock: { products: prods.length, units: prods.reduce((a, p) => a + (p.stock || 0), 0), value: Math.round(prods.reduce((a, p) => a + (p.stock || 0) * (p.price || 0), 0) * 100) / 100,
      cost: Math.round(prods.reduce((a, p) => a + (p.stock || 0) * (p.cost || 0), 0) * 100) / 100, low, out },
    moves: db.stockLog.slice(0, 15)
  };
}

/* ------------------------------------------------------------------ */
/* Fotos dos produtos (Upstash se tiver; senão pasta de dados)          */
/* ------------------------------------------------------------------ */
const imgCache = new Map();
async function imgPut(id, mime, buf) {
  imgCache.set(id, { mime, buf });
  if (USE_REDIS) { try { await redisCmd(['SET', UPSTASH_KEY + ':img:' + id, JSON.stringify({ mime, b64: buf.toString('base64') })]); } catch (e) { console.error('foto no Upstash:', e.message); } }
  try { fs.mkdirSync(path.join(DATA_DIR, 'img'), { recursive: true }); fs.writeFileSync(path.join(DATA_DIR, 'img', id), JSON.stringify({ mime, b64: buf.toString('base64') })); } catch {}
}
async function imgGet(id) {
  if (imgCache.has(id)) return imgCache.get(id);
  let raw = null;
  if (USE_REDIS) { try { raw = await redisCmd(['GET', UPSTASH_KEY + ':img:' + id]); } catch {} }
  if (!raw) { try { raw = fs.readFileSync(path.join(DATA_DIR, 'img', id), 'utf8'); } catch {} }
  if (!raw) return null;
  try { const j = JSON.parse(raw); const v = { mime: j.mime, buf: Buffer.from(j.b64, 'base64') }; imgCache.set(id, v); return v; } catch { return null; }
}
async function imgDel(id) {
  imgCache.delete(id);
  if (USE_REDIS) { try { await redisCmd(['DEL', UPSTASH_KEY + ':img:' + id]); } catch {} }
  try { fs.unlinkSync(path.join(DATA_DIR, 'img', id)); } catch {}
}

/* ------------------------------------------------------------------ */
/* Pedidos (registro + baixa de estoque opcional)                       */
/* ------------------------------------------------------------------ */
function createOrder(req, body) {
  const ip = clientIp(req);
  if (limited('order:' + ip, 6, 10 * 60000)) return { status: 429, error: 'Muitos pedidos em pouco tempo. Aguarde alguns minutos.' };
  const items = Array.isArray(body.items) ? body.items.slice(0, 40) : [];
  if (!items.length) return { status: 400, error: 'Carrinho vazio.' };
  if (!openState().open) return { status: 409, error: 'Estamos fechados agora. ' + openState().text + '.' };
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
    phone: String(body.phone || '').replace(/\D/g, '').slice(0, 13),
    // localização fixa (GPS) que o celular do cliente mandou ao fechar o pedido
    loc: (() => { const la = Number(body.lat), lo = Number(body.lng); return Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 && (la || lo) ? { lat: Math.round(la * 1e6) / 1e6, lng: Math.round(lo * 1e6) / 1e6, acc: Math.round(int(body.acc, 0)) } : null; })(),
    status: 'novo',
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
  db.orders.unshift(order);
  db.orders = db.orders.slice(0, 3000);
  save();
  return { status: 200, data: { order } };
}

/* Avisa todos os visitantes (inclusive quem não está no chat) quando o cardápio muda */
const storeListeners = new Set();
function broadcastStore() {
  const line = `event: store\ndata: ${JSON.stringify(publicStore())}\n\n`;
  for (const res of storeListeners) { try { res.write(line); } catch {} }
}
// 💎 eventos do dono para todos os visitantes (aviso na tela, recarregar a página)
function broadcastEvent(ev, data) {
  const line = `event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`;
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
  let rel; try { rel = decodeURIComponent(pathname); } catch { return send(res, 400, 'URL inválida'); }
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
    const cache = ext === '.html' || rel === '/sw.js' || ext === '.webmanifest' ? 'no-cache' : media ? 'public, max-age=86400' : 'public, max-age=3600';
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
/* 💎 Poder MDx — API exclusiva do dono                                 */
/* ------------------------------------------------------------------ */
const STARTED = now();
const ORDER_STATUS = ['novo', 'aceito', 'saiu p/ entrega', 'pronto p/ retirada', 'concluído', 'recusado'];
const teamRow = (u) => ({ user: u.user, name: u.name, role: u.role, active: u.active !== false, owner: isOwner(u) });
async function ownerApi(req, res, url, me, id, sub) {
  const m = req.method, who = me.name || me.user;

  if (id === 'overview' && m === 'GET') {
    const t = now(), today = dayKey(t);
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const k = dayKey(t - i * 864e5), v = db.visits[k] || { views: 0, uniq: 0 };
      const os = db.orders.filter((o) => dayKey(o.at) === k);
      days.push({ day: k, views: v.views, uniq: v.uniq, orders: os.length, done: os.filter((o) => SOLD.includes(o.status)).length });
    }
    const tod = db.orders.filter((o) => dayKey(o.at) === today), st = {};
    for (const s of ORDER_STATUS) st[s] = tod.filter((o) => o.status === s).length;
    const mem = process.memoryUsage();
    return send(res, 200, {
      live: { tabs: storeListeners.size, chat: onlineList().length },
      today: { views: (db.visits[today] || {}).views || 0, uniq: (db.visits[today] || {}).uniq || 0, orders: tod.length, status: st, revenue: Math.round(tod.filter((o) => SOLD.includes(o.status)).reduce((a, o) => a + (o.total || 0), 0) * 100) / 100 },
      days,
      maintenance: db.settings.maintenance || { on: false, text: '' },
      server: { uptimeMin: Math.round((t - STARTED) / 60000), memMB: Math.round(mem.rss / 1048576), storage: USE_REDIS ? 'Upstash (nuvem)' : 'arquivo', build: BUILD, node: process.version, dbKB: Math.round(JSON.stringify(db).length / 1024) },
      counts: { products: db.products.length, flavors: db.flavors.length, orders: db.orders.length, team: db.users.length, bans: db.chat.bans.length, chatMsgs: db.chat.messages.length }
    });
  }

  if (id === 'audit' && m === 'GET') return send(res, 200, { audit: db.audit.slice(0, 500) });
  if (id === 'audit' && m === 'DELETE') { db.audit = []; audit(who, 'limpou o registro de atividades', clientIp(req)); return send(res, 200, { ok: true }); }

  /* equipe: criar, editar, trocar senha, desativar, apagar, derrubar sessão */
  if (id === 'team') {
    if (m === 'GET') return send(res, 200, { team: db.users.map(teamRow) });
    const b = await readBody(req);
    if (m === 'POST' && !sub) {
      const login = str(b.user, 30).toLowerCase();
      if (!/^[a-z0-9_.]{3,30}$/.test(login)) return send(res, 400, { error: 'Login: 3 a 30 letras minúsculas, números, _ ou ponto.' });
      if (db.users.some((u) => u.user === login)) return send(res, 409, { error: 'Já existe esse login.' });
      if (String(b.password || '').length < 6) return send(res, 400, { error: 'A senha precisa ter pelo menos 6 caracteres.' });
      const u = { user: login, name: str(b.name, 40) || login, role: b.role === 'admin' ? 'admin' : 'staff', pass: hashPw(b.password), v: 1, active: true };
      db.users.push(u); save();
      return send(res, 200, { user: teamRow(u) });
    }
    const u = db.users.find((x) => x.user === String(sub || '').toLowerCase());
    if (!u) return send(res, 404, { error: 'Login não encontrado.' });
    if (m === 'PUT') {
      if (isOwner(u) && (('role' in b && b.role !== 'admin') || b.active === false)) return send(res, 400, { error: 'O dono não pode ser rebaixado nem desativado.' });
      if ('name' in b) u.name = str(b.name, 40) || u.name;
      if ('role' in b) u.role = b.role === 'admin' ? 'admin' : 'staff';
      if ('active' in b) u.active = !!b.active;
      if (b.password) {
        if (String(b.password).length < 6) return send(res, 400, { error: 'A senha precisa ter pelo menos 6 caracteres.' });
        u.pass = hashPw(b.password);
      }
      if (b.password || b.logout || b.active === false || 'role' in b) u.v = (u.v || 1) + 1; // derruba as sessões abertas
      save();
      const out = { user: teamRow(u) };
      if (isOwner(u)) out.token = signToken(u); // o dono continua logado neste aparelho
      return send(res, 200, out);
    }
    if (m === 'DELETE') {
      if (isOwner(u)) return send(res, 400, { error: 'O dono não pode ser apagado.' });
      db.users = db.users.filter((x) => x !== u); save();
      return send(res, 200, { ok: true });
    }
  }
  if (id === 'logout-all' && m === 'POST') {
    for (const u of db.users) if (!isOwner(u)) u.v = (u.v || 1) + 1;
    save(); return send(res, 200, { ok: true });
  }

  /* site: aviso na tela de todo mundo, recarregar todos, modo manutenção */
  if (id === 'notice' && m === 'POST') {
    const b = await readBody(req); const text = str(b.text, 300);
    if (!text) return send(res, 400, { error: 'Escreva o aviso.' });
    broadcastEvent('notice', { text, at: now() });
    return send(res, 200, { ok: true, sent: storeListeners.size });
  }
  if (id === 'reload' && m === 'POST') { broadcastEvent('reload', { at: now() }); return send(res, 200, { ok: true, sent: storeListeners.size }); }
  if (id === 'maintenance' && m === 'PUT') {
    const b = await readBody(req);
    db.settings.maintenance = { on: !!b.on, text: str(b.text, 300) || 'Estamos fazendo melhorias no site. Volte daqui a pouco! 🛠️' };
    save(); broadcastStore();
    return send(res, 200, { maintenance: db.settings.maintenance });
  }

  /* pedidos: qualquer status, apagar um pedido */
  if (id === 'orders' && sub) {
    const i = db.orders.findIndex((o) => o.id === sub);
    if (i < 0) return send(res, 404, { error: 'Pedido não encontrado.' });
    if (m === 'DELETE') { db.orders.splice(i, 1); save(); return send(res, 200, { ok: true }); }
    if (m === 'PUT') {
      const b = await readBody(req); const s = str(b.status, 30);
      if (!ORDER_STATUS.includes(s)) return send(res, 400, { error: 'Status inválido.' });
      db.orders[i].status = s; db.orders[i].updatedBy = who; save();
      return send(res, 200, { order: db.orders[i] });
    }
  }

  /* bate-papo: zerar bans, silenciados e moderadores de uma vez */
  if (id === 'chat-reset' && m === 'POST') {
    db.chat.bans = []; db.chat.mutes = {}; db.chat.mods = {}; db.chat.subs = {}; save();
    for (const s of sessions.values()) if (s.role !== 'admin') { s.role = 'user'; sendTo(s, 'me', { role: 'user', muted: null }); }
    broadcastPresence();
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: 'Poder não encontrado.' });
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
  if (p === '/api/store' && m === 'GET') { if (!reqUser(req)) try { countVisit(req); } catch {} return send(res, 200, publicStore()); }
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
  if (p === '/api/chat/lists' && m === 'POST') {
    const b = await readBody(req); const me = sessions.get(str(b.sid, 40));
    if (!isStaff(me)) return send(res, 403, { error: 'Sem permissão.' });
    return send(res, 200, chatLists());
  }
  if (p === '/api/chat/leave' && m === 'POST') {
    const b = await readBody(req); const s = sessions.get(str(b.sid, 40));
    if (s) endSession(s, true);
    return send(res, 200, { ok: true });
  }

  /* --- admin login --- */
  if (p === '/api/admin/login' && m === 'POST') {
    const ip = clientIp(req);
    if (limited('login:' + ip, 8, 10 * 60000)) return send(res, 429, { error: 'Muitas tentativas. Tente de novo em 10 minutos.' });
    const b = await readBody(req);
    const u = findUser(b.user);
    if (!u || !checkPw(b.password, u.pass)) { audit(str(b.user, 30) || '?', '❌ errou a senha no login', ip); return send(res, 401, { error: 'Login ou senha incorretos.' }); }
    audit(u.name || u.user, '🔓 entrou no painel', ip);
    return send(res, 200, { token: signToken(u), ...pubUser(u) });
  }

  /* --- daqui pra baixo: só admin --- */
  if (p.startsWith('/api/admin/')) {
    const me = reqUser(req);
    if (!me) return send(res, 401, { error: 'Faça login novamente.' });
    const parts = p.split('/').filter(Boolean); // api admin <res> <id> <sub>
    const resource = parts[2]; const id = parts[3]; const sub = parts[4];
    if (m !== 'GET' && resource !== 'check') audit(me.name || me.user, auditLabel(m, resource, id, sub), clientIp(req));

    if (resource === 'check') return send(res, 200, { ok: true, ...pubUser(me) });

    if (resource === 'password' && m === 'POST') { // cada um troca a própria senha
      const b = await readBody(req);
      if (!checkPw(b.current, me.pass)) return send(res, 400, { error: 'Senha atual incorreta.' });
      if (String(b.next || '').length < 6) return send(res, 400, { error: 'A senha nova precisa ter pelo menos 6 caracteres.' });
      me.pass = hashPw(b.next); me.v = (me.v || 1) + 1; save();
      return send(res, 200, { token: signToken(me) });
    }

    /* --- 📱 robô do WhatsApp (QR Code): admin e funcionário --- */
    if (resource === 'whatsapp') {
      const BOT_URL = (process.env.WHATSAPP_BOT_URL || 'https://md-whatsapp-bot-u933.onrender.com').replace(/\/$/, '');
      const BOT_ID = (process.env.WHATSAPP_BOT_ID || 'smoke').trim();
      const BOT_KEY = process.env.WHATSAPP_BOT_KEY || '';
      if (!BOT_KEY) return send(res, 200, { configured: false });
      const act = ['connect', 'restart', 'newqr'].includes(id) && m === 'POST' ? '/' + id : '';
      try {
        const r = await fetch(BOT_URL + '/store/' + encodeURIComponent(BOT_ID) + act, { method: act ? 'POST' : 'GET', headers: { 'x-store-key': BOT_KEY }, signal: AbortSignal.timeout(act ? 45000 : 20000) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) return send(res, 502, { error: j.error || 'O robô não respondeu (' + r.status + ').' });
        return send(res, 200, Object.assign({ configured: true }, j));
      } catch (e) { return send(res, 502, { error: 'O robô está acordando. Tente de novo em 1 minuto.' }); }
    }

    /* --- pedidos dos clientes: admin e funcionário --- */
    if (resource === 'orders' && m === 'GET') {
      return send(res, 200, { orders: db.orders.slice(0, url.searchParams.get('all') ? 3000 : 150), pending: db.orders.filter((o) => o.status === 'novo').length, couriers: db.settings.couriers || '' });
    }
    if (resource === 'orders' && m === 'POST' && id) {
      const b = await readBody(req);
      const o = db.orders.find((x) => x.id === id);
      if (!o) return send(res, 404, { error: 'Pedido não encontrado.' });
      const act = str(b.action, 20), who = me.name || me.user;
      const next = { aceitar: 'aceito', recusar: 'recusado', saiu: 'saiu p/ entrega', pronto: 'pronto p/ retirada', concluir: 'concluído' }[act];
      if (!next) return send(res, 400, { error: 'Ação inválida.' });
      if (act === 'aceitar' && o.status !== 'novo') return send(res, 409, { error: `Esse pedido já foi ${o.status} por ${o.acceptedBy || o.refusedBy || 'outra pessoa'}.` });
      if (act === 'recusar' && !['novo', 'aceito'].includes(o.status)) return send(res, 409, { error: `Esse pedido já está ${o.status}.` });
      if (['saiu', 'pronto', 'concluir'].includes(act) && (o.status === 'novo' || o.status === 'recusado')) return send(res, 409, { error: 'Aceite o pedido primeiro.' });
      if (act === 'aceitar') { orderStock(o, -1, who); o.acceptedAt = now(); o.acceptedBy = who; }
      if (act === 'recusar') { if (o.status === 'aceito') orderStock(o, +1, who); o.refusedAt = now(); o.refusedBy = who; o.refuseReason = str(b.reason, 120); }
      if (act === 'concluir') o.doneAt = now();
      o.status = next; o.updatedBy = who;
      save(); if (act === 'aceitar' || act === 'recusar') broadcastStore();
      return send(res, 200, { order: o });
    }

    // daqui pra baixo: só os admins (karen, juninho, madsondanilo)
    if (me.role !== 'admin') return send(res, 403, { error: 'Só os admins podem fazer isso.' });

    // 💎 coisas perigosas e a aba "Poder MDx": só o dono
    if ((resource === 'owner' || resource === 'backup' || resource === 'restore' || (resource === 'orders' && m === 'DELETE')) && !isOwner(me)) return send(res, 403, { error: 'Só o dono do site pode fazer isso. 💎' });
    if (resource === 'owner') return ownerApi(req, res, url, me, id, sub);

    if (resource === 'dashboard' && m === 'GET') return send(res, 200, dashboard());
    if (resource === 'stock') {
      if (m === 'GET') return send(res, 200, { log: db.stockLog.slice(0, 400) });
      if (m === 'POST' && id) {
        const b = await readBody(req); const pr = db.products.find((x) => x.id === id);
        if (!pr) return send(res, 404, { error: 'Produto não encontrado.' });
        const q = int(b.qty, 0), op = str(b.op, 10);
        const delta = op === 'in' ? q : op === 'out' ? -q : op === 'set' ? q - (pr.stock || 0) : 0;
        if (!delta) return send(res, 400, { error: 'Informe a quantidade.' });
        stockMove(pr, delta, b.reason || (op === 'in' ? 'Entrada' : op === 'out' ? 'Saída' : 'Ajuste'), me.name || me.user);
        save(); broadcastStore();
        return send(res, 200, { product: pr });
      }
    }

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
      if (sub === 'photo') {
        const pr = db.products[idx];
        if (m === 'DELETE') { await imgDel(pr.id); pr.image = ''; save(); broadcastStore(); return send(res, 200, { product: pr }); }
        if (m === 'POST') {
          const b = await readBody(req, 4 * 1024 * 1024);
          const mm = String(b.data || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
          if (!mm) return send(res, 400, { error: 'Foto inválida. Use JPG, PNG ou WEBP.' });
          const buf = Buffer.from(mm[2], 'base64');
          if (buf.length > 1.5 * 1024 * 1024) return send(res, 413, { error: 'Foto muito grande.' });
          await imgPut(pr.id, mm[1], buf); pr.image = '/pimg/' + pr.id + '?v=' + now(); save(); broadcastStore();
          return send(res, 200, { product: pr });
        }
      }
      if (m === 'PUT') {
        const b = await readBody(req);
        const oldStock = db.products[idx].stock;
        const b2 = Object.assign({}, b); delete b2.stock;
        db.products[idx] = cleanProduct(b2, db.products[idx]);
        if ('stock' in b) { const ns = int(b.stock, oldStock); if (ns !== oldStock) stockMove(db.products[idx], ns - oldStock, 'Ajuste', me.name || me.user); }
        if (!db.categories.includes(db.products[idx].category)) db.categories.push(db.products[idx].category);
        save(); broadcastStore();
        return send(res, 200, { product: db.products[idx] });
      }
      if (m === 'DELETE') { imgDel(db.products[idx].id); db.products.splice(idx, 1); save(); broadcastStore(); return send(res, 200, { ok: true }); }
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
      return send(res, 200, { settings: Object.assign(publicStore().settings, { couriers: db.settings.couriers || '' }) });
    }

    if (resource === 'orders') {
      if (m === 'DELETE') { db.orders = []; save(); return send(res, 200, { ok: true }); }
    }

    if (resource === 'chat') {
      if (m === 'GET') return send(res, 200, chatLists());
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
          delete db.chat.mods[target]; delete db.chat.subs[target]; save();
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
      const keepUsers = db.users; db = normalizeDb(b); if (!Array.isArray(b.users) || !b.users.length) db.users = keepUsers; save(); broadcastStore();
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
    const pm = url.pathname.match(/^\/pimg\/([A-Za-z0-9_]+)$/);
    if (pm) {
      const img = await imgGet(pm[1]);
      if (!img) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': img.mime, 'Content-Length': img.buf.length, 'Cache-Control': 'public, max-age=31536000, immutable' });
      return res.end(img.buf);
    }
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
