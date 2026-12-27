'use strict';
/**
 * 反思墙 · 零依赖全栈服务
 * Node >= 22.5（使用内置 node:sqlite 与 fetch），无需 npm install。
 * 可选环境变量：
 *   PORT         监听端口，默认 3000
 *   DATA_DIR     数据目录，默认 ./data
 *   AI_API_KEY   OpenAI 兼容接口的 Key（不配置时使用本地摘要模式）
 *   AI_BASE_URL  默认 https://api.openai.com/v1
 *   AI_MODEL     默认 gpt-4o-mini
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'reflection-wall.db'));
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  nickname TEXT NOT NULL,
  phone TEXT,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reflections(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  period TEXT NOT NULL,
  content TEXT NOT NULL,
  mood TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  images TEXT NOT NULL DEFAULT '[]',
  is_public INTEGER NOT NULL DEFAULT 1,
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  alias TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reactions(
  reflection_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(reflection_id, user_id, type)
);
CREATE TABLE IF NOT EXISTS comments(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reflection_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  alias TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS summaries(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  period TEXT NOT NULL,
  period_key TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  ai_content TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'local',
  stats TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL,
  UNIQUE(user_id, period, period_key)
);
CREATE TABLE IF NOT EXISTS capsules(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  unlock_at INTEGER NOT NULL,
  is_public INTEGER NOT NULL DEFAULT 0,
  opened_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS phone_codes(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  purpose TEXT NOT NULL,
  code TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_refl_public ON reflections(is_public, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_refl_user ON reflections(user_id, created_at DESC);
`);
/* 老库补字段：手机号 / 头像 / 个人简介 */
try { db.exec('ALTER TABLE users ADD COLUMN phone TEXT'); } catch { /* 已有该字段 */ }
try { db.exec('ALTER TABLE users ADD COLUMN avatar TEXT'); } catch { /* 已有该字段 */ }
try { db.exec('ALTER TABLE users ADD COLUMN bio TEXT'); } catch { /* 已有该字段 */ }
try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone IS NOT NULL'); } catch { /* ignore */ }

/* ---------------- 常量 ---------------- */
const MOODS = {
  happy: { label: '开心', emoji: '😊', score: 4 },
  calm: { label: '平静', emoji: '🌿', score: 3 },
  grateful: { label: '感恩', emoji: '🙏', score: 4 },
  hopeful: { label: '期待', emoji: '✨', score: 4 },
  proud: { label: '骄傲', emoji: '🌟', score: 4 },
  tired: { label: '疲惫', emoji: '🫠', score: 2 },
  lost: { label: '迷茫', emoji: '🌫️', score: 2 },
  anxious: { label: '焦虑', emoji: '🌀', score: 1 },
  sad: { label: '难过', emoji: '🌧️', score: 1 },
  angry: { label: '生气', emoji: '🔥', score: 1 },
};
const NEGATIVE = new Set(['anxious', 'sad', 'angry', 'tired', 'lost']);
const PERIODS = new Set(['day', 'month', 'year']);
const PROMPTS = [
  '今天哪一刻，让你觉得自己是活着的？',
  '如果给今天起一个标题，会是什么？',
  '今天你为自己做了一件什么小事？',
  '最近有什么念头，反复出现却没有被认真对待？',
  '今天你学到了什么，是三个月前的自己不知道的？',
  '如果可以对今天的自己说一句话，你会说什么？',
  '这个月，你最想感谢的人或事是什么？',
  '最近一次让你真正放松，是在做什么？',
  '有什么事情，你一直在等一个"合适的时机"？',
  '今天有没有哪件事，其实没有你想的那么糟？',
  '你最近在为什么事情消耗自己？值得吗？',
  '这一年，你身上发生了什么悄悄的变化？',
  '如果明年只能坚持一件事，你会选什么？',
  '今天你避开了什么？为什么？',
  '最近一次发自内心地笑，是因为什么？',
  '你希望三个月后的自己，记得现在的什么？',
  '此刻身体在告诉你什么？',
  '有没有一句话，你一直想对某个人说？',
  '今天，你把时间花在了哪里？那是你想要的吗？',
  '你最近在害怕什么？它真的会发生吗？',
];

/* ---------------- 通用工具 ---------------- */
function json(res, status, data, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(data));
}
function readBody(req, limit = 24 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new Error('invalid json')); }
    });
    req.on('error', reject);
  });
}
function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function currentUser(req) {
  const token = parseCookies(req).rw_token;
  if (!token) return null;
  const s = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?').get(token);
  if (!s || s.expires_at < Date.now()) return null;
  return db.prepare('SELECT id, username, nickname, phone, avatar, bio, created_at FROM users WHERE id = ?').get(s.user_id) || null;
}
function pad(n) { return String(n).padStart(2, '0'); }
function dateKey(ts = Date.now()) { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function monthKey(ts = Date.now()) { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
function yearKey(ts = Date.now()) { return String(new Date(ts).getFullYear()); }
function periodKeyFor(period, ts = Date.now()) {
  return period === 'day' ? dateKey(ts) : period === 'month' ? monthKey(ts) : yearKey(ts);
}
function rangeOf(period, key) {
  if (period === 'month') {
    const [y, m] = String(key).split('-').map(Number);
    return [new Date(y, m - 1, 1).getTime(), new Date(y, m, 1).getTime()];
  }
  if (period === 'year') {
    const y = Number(key);
    return [new Date(y, 0, 1).getTime(), new Date(y + 1, 0, 1).getTime()];
  }
  const [y, m, d] = String(key).split('-').map(Number);
  const start = new Date(y, m - 1, d).getTime();
  return [start, start + 86400000];
}
function clampStr(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }
function todayPrompt() {
  const start = new Date(new Date().getFullYear(), 0, 0);
  const day = Math.floor((Date.now() - start.getTime()) / 86400000);
  return { date: dateKey(), question: PROMPTS[day % PROMPTS.length] };
}

/* ---------------- 用户与鉴权 ---------------- */
function hashPassword(password, salt) { return crypto.scryptSync(password, salt, 64).toString('hex'); }
function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token, user_id, expires_at) VALUES(?,?,?)').run(token, userId, Date.now() + 30 * 86400000);
  res.setHeader('Set-Cookie', `rw_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}`);
}
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, username: u.username, nickname: u.nickname, phone: u.phone ? maskPhone(u.phone) : null, avatar: u.avatar || null, bio: u.bio || '', createdAt: u.created_at };
}
function maskPhone(p) { return p ? String(p).slice(0, 3) + '****' + String(p).slice(-4) : null; }
const PHONE_RE = /^1[3-9]\d{9}$/;
function genPhoneCode() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }
function verifyPhoneCode(phone, purpose, code) {
  const row = db.prepare('SELECT * FROM phone_codes WHERE phone = ? AND purpose = ? AND used = 0 ORDER BY id DESC LIMIT 1').get(phone, purpose);
  if (!row) return '请先获取验证码';
  if (Date.now() > row.expires_at) return '验证码已过期，请重新获取';
  if (String(row.code) !== String(code || '').trim()) return '验证码不对，请再检查一下';
  db.prepare('UPDATE phone_codes SET used = 1 WHERE id = ?').run(row.id);
  return null;
}

/* ---------------- 反思序列化 ---------------- */
function saveImages(list) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const item of list.slice(0, 9)) {
    const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/i.exec(String(item || ''));
    if (!m) continue;
    let ext = m[1].toLowerCase();
    if (ext === 'jpeg') ext = 'jpg';
    const buf = Buffer.from(m[2], 'base64');
    if (!buf.length || buf.length > 3 * 1024 * 1024) continue;
    const name = `${crypto.randomUUID()}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
    out.push('/uploads/' + name);
  }
  return out;
}
function parseJsonArr(v) { try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
function publicRef(r, meId) {
  const anon = !!r.is_anonymous;
  return {
    id: r.id,
    period: r.period,
    content: r.content,
    mood: r.mood,
    tags: parseJsonArr(r.tags),
    images: parseJsonArr(r.images),
    createdAt: r.created_at,
    isPublic: !!r.is_public,
    isAnonymous: anon,
    author: { id: anon ? null : r.user_id, nickname: anon ? (r.alias || '匿名旅人') : r.nickname, avatar: anon ? null : (r.avatar || null), anonymous: anon },
    mine: !!meId && meId === r.user_id,
    lights: r.lights || 0,
    hugs: r.hugs || 0,
    commentCount: r.comment_count || 0,
    iLit: !!r.i_lit,
    iHugged: !!r.i_hugged,
  };
}
function queryReflections({ where = [], params = [], order = 'r.created_at DESC', limit = 60, meId = 0 } = {}) {
  const sql = `SELECT r.*, u.nickname, u.avatar,
    (SELECT COUNT(*) FROM reactions x WHERE x.reflection_id=r.id AND x.type='light') AS lights,
    (SELECT COUNT(*) FROM reactions x WHERE x.reflection_id=r.id AND x.type='hug') AS hugs,
    (SELECT COUNT(*) FROM comments c WHERE c.reflection_id=r.id) AS comment_count,
    (SELECT COUNT(*) FROM reactions x WHERE x.reflection_id=r.id AND x.type='light' AND x.user_id=?) AS i_lit,
    (SELECT COUNT(*) FROM reactions x WHERE x.reflection_id=r.id AND x.type='hug' AND x.user_id=?) AS i_hugged
    FROM reflections r JOIN users u ON u.id=r.user_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${order} LIMIT ?`;
  return db.prepare(sql).all(meId, meId, ...params, limit).map((r) => publicRef(r, meId));
}

/* ---------------- 本地摘要 / 关键词 ---------------- */
const STOP_CHARS = new Set('的了是我你他她它们在和有就不人都一也这那要会着没自很到说去上下么什为对以能可与及等被把让给但而或之其于中里后前时个们还只又再更最太非常因为所以但是如果然后觉得今天现在一点一些这样那样可能应该知道想做啥吧呢啊吗呀嘛哦嗯'.split(''));
function extractKeywords(texts) {
  const freq = new Map();
  for (const t of texts) {
    const clean = String(t || '').replace(/[^\u4e00-\u9fa5]+/g, ' ').trim();
    for (const seg of clean.split(/\s+/)) {
      for (let i = 0; i < seg.length - 1; i++) {
        const w = seg.slice(i, i + 2);
        if (STOP_CHARS.has(w[0]) || STOP_CHARS.has(w[1])) continue;
        freq.set(w, (freq.get(w) || 0) + 1);
      }
    }
  }
  return [...freq.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([word, count]) => ({ word, count }));
}
function computeStats(refs) {
  const moodCounts = {};
  const tagCounts = {};
  const byPeriod = { day: 0, month: 0, year: 0 };
  let scoreSum = 0;
  let scoreN = 0;
  for (const r of refs) {
    if (byPeriod[r.period] != null) byPeriod[r.period]++;
    if (r.mood && MOODS[r.mood]) {
      moodCounts[r.mood] = (moodCounts[r.mood] || 0) + 1;
      scoreSum += MOODS[r.mood].score;
      scoreN++;
    }
    for (const t of parseJsonArr(r.tags)) tagCounts[t] = (tagCounts[t] || 0) + 1;
  }
  return {
    count: refs.length,
    byPeriod,
    avgMood: scoreN ? Number((scoreSum / scoreN).toFixed(2)) : null,
    moods: Object.entries(moodCounts).sort((a, b) => b[1] - a[1]).map(([k, c]) => ({ mood: k, label: MOODS[k].label, count: c })),
    tags: Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t, c]) => ({ tag: t, count: c })),
    keywords: extractKeywords(refs.map((r) => r.content)),
  };
}
function localSummary(refs, period) {
  const st = computeStats(refs);
  const label = period === 'year' ? '这一年' : period === 'month' ? '这个月' : '今天';
  const lines = [];
  lines.push(`${label}，你在反思墙上一共写下了 ${refs.length} 篇反思。`);
  if (st.moods.length) {
    const m = st.moods[0];
    lines.push(`出现最多的情绪是「${m.label}」（${m.count} 次），它像是这段时间的背景色。`);
  }
  if (st.tags.length) {
    lines.push(`你反复给自己贴的标签是：${st.tags.slice(0, 5).map((t) => t.tag).join('、')}——这些大概是你真正在意的事。`);
  }
  if (st.keywords.length) {
    lines.push(`文字里反复出现的词有：${st.keywords.slice(0, 6).map((k) => k.word).join('、')}。`);
  }
  if (refs.length) {
    const first = refs[refs.length - 1];
    lines.push(`回头看，${new Date(first.created_at).toLocaleDateString('zh-CN')} 的你写下：「${first.content.slice(0, 48)}${first.content.length > 48 ? '…' : ''}」`);
  }
  lines.push(`把${label}轻轻收好。带走一样东西继续走：对自己温柔一点，你已经在路上了。`);
  return lines.join('\n');
}

/* ---------------- AI（OpenAI 兼容接口，可选） ---------------- */
function aiEnabled() { return !!process.env.AI_API_KEY; }
async function callAI(messages, maxTokens = 700) {
  if (!aiEnabled()) return null;
  try {
    const base = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const resp = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.AI_API_KEY}` },
      body: JSON.stringify({
        model: process.env.AI_MODEL || 'gpt-4o-mini',
        messages,
        temperature: 0.75,
        max_tokens: maxTokens,
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || null;
  } catch {
    return null;
  }
}

/* ---------------- 接口处理 ---------------- */
async function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  const me = currentUser(req);

  if (p === '/api/health' && method === 'GET') return json(res, 200, { ok: true, ai: aiEnabled() });

  /* ---- 注册 / 登录 ---- */
  if (p === '/api/auth/register' && method === 'POST') {
    const body = await readBody(req);
    const username = clampStr(body.username, 20);
    const nickname = clampStr(body.nickname, 16) || username;
    const password = String(body.password || '');
    const phone = clampStr(body.phone || '', 20).replace(/\s+/g, '');
    if (!/^[a-zA-Z0-9_\u4e00-\u9fa5]{2,20}$/.test(username)) return json(res, 400, { error: '用户名需为 2-20 位字母、数字、下划线或中文' });
    if (password.length < 6) return json(res, 400, { error: '密码至少 6 位' });
    if (phone && !PHONE_RE.test(phone)) return json(res, 400, { error: '请输入正确的 11 位手机号' });
    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (exists) return json(res, 409, { error: '这个用户名已经被使用了' });
    if (phone) {
      const pe = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
      if (pe) return json(res, 409, { error: '这个手机号已经被注册了' });
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPassword(password, salt);
    const info = db.prepare('INSERT INTO users(username, nickname, phone, salt, hash, created_at) VALUES(?,?,?,?,?,?)').run(username, nickname, phone || null, salt, hash, Date.now());
    const uid = Number(info.lastInsertRowid);
    createSession(res, uid);
    const u = db.prepare('SELECT id, username, nickname, phone, avatar, bio, created_at FROM users WHERE id = ?').get(uid);
    return json(res, 201, { user: publicUser(u) });
  }
  /* ---- 手机验证码：登录 / 找回密码 / 绑定手机号 ---- */
  if (p === '/api/auth/send-code' && method === 'POST') {
    const body = await readBody(req);
    const phone = clampStr(body.phone || '', 20).replace(/\s+/g, '');
    const purpose = ['login', 'reset', 'bind'].includes(body.purpose) ? body.purpose : 'login';
    if (!PHONE_RE.test(phone)) return json(res, 400, { error: '请输入正确的 11 位手机号' });
    if (purpose === 'login' || purpose === 'reset') {
      const owner = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
      if (!owner) return json(res, 404, { error: purpose === 'login' ? '这个手机号还没有注册，请先注册并绑定手机号' : '这个手机号还没有绑定任何账号' });
    }
    const last = db.prepare('SELECT created_at FROM phone_codes WHERE phone = ? AND purpose = ? ORDER BY id DESC LIMIT 1').get(phone, purpose);
    if (last && Date.now() - last.created_at < 60 * 1000) {
      const wait = Math.ceil((60 * 1000 - (Date.now() - last.created_at)) / 1000);
      return json(res, 429, { error: `发送太频繁，请 ${wait} 秒后再试` });
    }
    const code = genPhoneCode();
    db.prepare('INSERT INTO phone_codes(phone, purpose, code, expires_at, created_at) VALUES(?,?,?,?,?)').run(phone, purpose, code, Date.now() + 10 * 60 * 1000, Date.now());
    // 说明：尚未接入短信服务商，验证码直接返回给页面（演示模式）；接入短信后把 devCode 去掉即可
    return json(res, 200, { ok: true, expiresIn: 600, demo: true, devCode: code });
  }
  if (p === '/api/auth/login-phone' && method === 'POST') {
    const body = await readBody(req);
    const phone = clampStr(body.phone || '', 20).replace(/\s+/g, '');
    const code = String(body.code || '').trim();
    if (!PHONE_RE.test(phone)) return json(res, 400, { error: '请输入正确的 11 位手机号' });
    const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
    if (!u) return json(res, 404, { error: '这个手机号还没有注册' });
    const err = verifyPhoneCode(phone, 'login', code);
    if (err) return json(res, 400, { error: err });
    createSession(res, u.id);
    return json(res, 200, { user: publicUser(u) });
  }
  if (p === '/api/auth/reset-password' && method === 'POST') {
    const body = await readBody(req);
    const phone = clampStr(body.phone || '', 20).replace(/\s+/g, '');
    const code = String(body.code || '').trim();
    const username = clampStr(body.username || '', 20);
    const password = String(body.password || '');
    if (!PHONE_RE.test(phone)) return json(res, 400, { error: '请输入正确的 11 位手机号' });
    if (!username) return json(res, 400, { error: '请输入你的账号（用户名）' });
    if (password.length < 6) return json(res, 400, { error: '新密码至少 6 位' });
    const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
    if (!u) return json(res, 404, { error: '这个手机号还没有绑定任何账号' });
    if (u.username !== username) return json(res, 400, { error: '手机号和账号对不上，请检查用户名' });
    const err = verifyPhoneCode(phone, 'reset', code);
    if (err) return json(res, 400, { error: err });
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPassword(password, salt);
    db.prepare('UPDATE users SET salt = ?, hash = ? WHERE id = ?').run(salt, hash, u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    createSession(res, u.id);
    return json(res, 200, { user: publicUser(u) });
  }
  if (p === '/api/auth/bind-phone' && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const body = await readBody(req);
    const phone = clampStr(body.phone || '', 20).replace(/\s+/g, '');
    const code = String(body.code || '').trim();
    if (!PHONE_RE.test(phone)) return json(res, 400, { error: '请输入正确的 11 位手机号' });
    const owner = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
    if (owner && owner.id !== me.id) return json(res, 409, { error: '这个手机号已经绑定了其他账号' });
    const err = verifyPhoneCode(phone, 'bind', code);
    if (err) return json(res, 400, { error: err });
    db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(phone, me.id);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(me.id);
    return json(res, 200, { user: publicUser(u) });
  }
  if (p === '/api/auth/login' && method === 'POST') {
    const body = await readBody(req);
    const username = clampStr(body.username, 20);
    const password = String(body.password || '');
    const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!u) return json(res, 401, { error: '用户名或密码不对' });
    const hash = hashPassword(password, u.salt);
    const ok = hash.length === u.hash.length && crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(u.hash));
    if (!ok) return json(res, 401, { error: '用户名或密码不对' });
    createSession(res, u.id);
    return json(res, 200, { user: publicUser(u) });
  }
  if (p === '/api/auth/logout' && method === 'POST') {
    const token = parseCookies(req).rw_token;
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    res.setHeader('Set-Cookie', 'rw_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    return json(res, 200, { ok: true });
  }
  if (p === '/api/me' && method === 'GET') return json(res, 200, { user: publicUser(me) });

  /* ---- 个人资料：头像 / 昵称 / 基本情况 ---- */
  if (p === '/api/me/profile' && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const body = await readBody(req);
    let nickname = me.nickname;
    if (body.nickname !== undefined) {
      nickname = clampStr(body.nickname, 16);
      if (!nickname) return json(res, 400, { error: '昵称不能为空' });
    }
    const bio = body.bio !== undefined ? clampStr(body.bio, 300) : (me.bio || '');
    let avatar = me.avatar || null;
    if (body.avatar !== undefined) {
      if (body.avatar === '' || body.avatar === null) avatar = null;
      else {
        const saved = saveImages([body.avatar]);
        if (!saved.length) return json(res, 400, { error: '头像图片格式不支持或太大，换一张试试' });
        avatar = saved[0];
      }
    }
    db.prepare('UPDATE users SET nickname = ?, bio = ?, avatar = ? WHERE id = ?').run(nickname, bio, avatar, me.id);
    const u = db.prepare('SELECT id, username, nickname, phone, avatar, bio, created_at FROM users WHERE id = ?').get(me.id);
    return json(res, 200, { user: publicUser(u) });
  }

  /* ---- 用户主页：公开资料 + 公开反思 ---- */
  const userMatch = /^\/api\/users\/(\d+)$/.exec(p);
  if (userMatch && method === 'GET') {
    const uid = Number(userMatch[1]);
    const u = db.prepare('SELECT id, nickname, avatar, bio, created_at FROM users WHERE id = ?').get(uid);
    if (!u) return json(res, 404, { error: '这个用户不存在' });
    const items = queryReflections({ where: ['r.user_id = ?', 'r.is_public = 1'], params: [uid], limit: 100, meId: me ? me.id : 0 });
    return json(res, 200, {
      user: { id: u.id, nickname: u.nickname, avatar: u.avatar || null, bio: u.bio || '', createdAt: u.created_at },
      items,
    });
  }

  /* ---- 反思墙信息流 ---- */
  if (p === '/api/feed' && method === 'GET') {
    const period = url.searchParams.get('period');
    const sort = url.searchParams.get('sort') || 'latest';
    const where = ['r.is_public = 1'];
    const params = [];
    if (PERIODS.has(period)) { where.push('r.period = ?'); params.push(period); }
    const items = queryReflections({ where, params, limit: 80, meId: me ? me.id : 0 });
    if (sort === 'hot') {
      const score = (x) => x.lights * 3 + x.hugs * 3 + x.commentCount * 2;
      items.sort((a, b) => score(b) - score(a) || b.createdAt - a.createdAt);
    }
    return json(res, 200, { items, prompt: todayPrompt() });
  }

  /* ---- 发布反思 ---- */
  if (p === '/api/reflections' && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const body = await readBody(req);
    const period = PERIODS.has(body.period) ? body.period : 'day';
    const content = clampStr(body.content, 5000);
    if (content.length < 2) return json(res, 400, { error: '至少写点什么吧（2 个字以上）' });
    const mood = body.mood && MOODS[body.mood] ? body.mood : null;
    const tags = Array.isArray(body.tags)
      ? [...new Set(body.tags.map((t) => clampStr(t, 12)).filter(Boolean))].slice(0, 10)
      : [];
    const images = saveImages(body.images);
    const isPublic = body.isPublic === false || body.isPublic === 0 ? 0 : 1;
    const isAnonymous = isPublic && (body.isAnonymous === true || body.isAnonymous === 1) ? 1 : 0;
    const alias = isAnonymous ? clampStr(body.alias, 12) || null : null;
    const info = db.prepare(
      'INSERT INTO reflections(user_id, period, content, mood, tags, images, is_public, is_anonymous, alias, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)'
    ).run(me.id, period, content, mood, JSON.stringify(tags), JSON.stringify(images), isPublic, isAnonymous, alias, Date.now());
    const row = db.prepare('SELECT r.*, u.nickname, u.avatar FROM reflections r JOIN users u ON u.id=r.user_id WHERE r.id = ?').get(Number(info.lastInsertRowid));
    return json(res, 201, { reflection: publicRef({ ...row, comment_count: 0 }, me.id) });
  }

  /* ---- 我的反思 ---- */
  if (p === '/api/my/reflections' && method === 'GET') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const items = queryReflections({ where: ['r.user_id = ?'], params: [me.id], limit: 200, meId: me.id });
    return json(res, 200, { items });
  }

  let m;
  if ((m = /^\/api\/reflections\/(\d+)$/.exec(p))) {
    const id = Number(m[1]);
    if (method === 'GET') {
      const rows = queryReflections({ where: ['r.id = ?'], params: [id], limit: 1, meId: me ? me.id : 0 });
      if (!rows.length) return json(res, 404, { error: '这条反思不存在' });
      const ref = rows[0];
      if (!ref.isPublic && !ref.mine) return json(res, 403, { error: '这是一条私密反思' });
      const comments = db.prepare('SELECT c.*, u.nickname, u.avatar FROM comments c JOIN users u ON u.id=c.user_id WHERE c.reflection_id = ? ORDER BY c.created_at ASC').all(id)
        .map((c) => ({
          id: c.id, content: c.content, createdAt: c.created_at, mine: !!me && me.id === c.user_id,
          author: { id: c.is_anonymous ? null : c.user_id, nickname: c.is_anonymous ? (c.alias || '匿名旅人') : c.nickname, avatar: c.is_anonymous ? null : (c.avatar || null), anonymous: !!c.is_anonymous },
        }));
      return json(res, 200, { reflection: ref, comments });
    }
    if (method === 'DELETE') {
      if (!me) return json(res, 401, { error: '请先登录' });
      const row = db.prepare('SELECT id, user_id FROM reflections WHERE id = ?').get(id);
      if (!row) return json(res, 404, { error: '这条反思不存在' });
      if (row.user_id !== me.id) return json(res, 403, { error: '只能删除自己的反思' });
      db.prepare('DELETE FROM reactions WHERE reflection_id = ?').run(id);
      db.prepare('DELETE FROM comments WHERE reflection_id = ?').run(id);
      db.prepare('DELETE FROM reflections WHERE id = ?').run(id);
      return json(res, 200, { ok: true });
    }
  }
  if ((m = /^\/api\/reflections\/(\d+)\/react$/.exec(p)) && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const id = Number(m[1]);
    const body = await readBody(req);
    const type = body.type === 'hug' ? 'hug' : 'light';
    const ref = db.prepare('SELECT id, user_id, is_public FROM reflections WHERE id = ?').get(id);
    if (!ref) return json(res, 404, { error: '这条反思不存在' });
    if (!ref.is_public && ref.user_id !== me.id) return json(res, 403, { error: '无法回应私密反思' });
    const existing = db.prepare('SELECT 1 AS x FROM reactions WHERE reflection_id=? AND user_id=? AND type=?').get(id, me.id, type);
    if (existing) db.prepare('DELETE FROM reactions WHERE reflection_id=? AND user_id=? AND type=?').run(id, me.id, type);
    else db.prepare('INSERT INTO reactions(reflection_id, user_id, type, created_at) VALUES(?,?,?,?)').run(id, me.id, type, Date.now());
    const lights = db.prepare("SELECT COUNT(*) AS c FROM reactions WHERE reflection_id=? AND type='light'").get(id).c;
    const hugs = db.prepare("SELECT COUNT(*) AS c FROM reactions WHERE reflection_id=? AND type='hug'").get(id).c;
    return json(res, 200, { lights, hugs, active: !existing });
  }
  if ((m = /^\/api\/reflections\/(\d+)\/comments$/.exec(p)) && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const id = Number(m[1]);
    const body = await readBody(req);
    const content = clampStr(body.content, 500);
    if (content.length < 1) return json(res, 400, { error: '回应不能为空' });
    const ref = db.prepare('SELECT id, user_id, is_public FROM reflections WHERE id = ?').get(id);
    if (!ref) return json(res, 404, { error: '这条反思不存在' });
    if (!ref.is_public && ref.user_id !== me.id) return json(res, 403, { error: '无法回应私密反思' });
    const isAnonymous = body.isAnonymous === true || body.isAnonymous === 1 ? 1 : 0;
    const alias = isAnonymous ? clampStr(body.alias, 12) || null : null;
    const info = db.prepare('INSERT INTO comments(reflection_id, user_id, content, is_anonymous, alias, created_at) VALUES(?,?,?,?,?,?)')
      .run(id, me.id, content, isAnonymous, alias, Date.now());
    return json(res, 201, {
      comment: {
        id: Number(info.lastInsertRowid), content, createdAt: Date.now(), mine: true,
        author: { id: isAnonymous ? null : me.id, nickname: isAnonymous ? (alias || '匿名旅人') : me.nickname, avatar: isAnonymous ? null : (me.avatar || null), anonymous: !!isAnonymous },
      },
    });
  }

  /* ---- 成长轨迹 ---- */
  if (p === '/api/stats/me' && method === 'GET') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const rows = db.prepare('SELECT * FROM reflections WHERE user_id = ? ORDER BY created_at ASC').all(me.id);
    const st = computeStats(rows);
    const dayCount = new Map();
    const dayScore = new Map();
    for (const r of rows) {
      const k = dateKey(r.created_at);
      dayCount.set(k, (dayCount.get(k) || 0) + 1);
      if (r.mood && MOODS[r.mood]) {
        const arr = dayScore.get(k) || [];
        arr.push(MOODS[r.mood].score);
        dayScore.set(k, arr);
      }
    }
    const today = new Date();
    const heatmap = [];
    for (let i = 119; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const k = dateKey(d.getTime());
      heatmap.push({ date: k, count: dayCount.get(k) || 0 });
    }
    const moodCurve = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const k = dateKey(d.getTime());
      const arr = dayScore.get(k);
      moodCurve.push({ date: k, score: arr ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : null });
    }
    let streak = 0;
    for (let i = 0; i < 400; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      if (dayCount.get(dateKey(d.getTime()))) streak++;
      else if (i > 0) break;
    }
    return json(res, 200, { totals: st.byPeriod, streak, avgMood: st.avgMood, heatmap, moodCurve, moods: st.moods, tags: st.tags, keywords: st.keywords });
  }

  /* ---- 反思总结 ---- */
  if (p === '/api/summaries' && method === 'GET') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const rows = db.prepare('SELECT * FROM summaries WHERE user_id = ? ORDER BY period_key DESC, id DESC').all(me.id);
    return json(res, 200, {
      items: rows.map((s) => ({
        id: s.id, period: s.period, periodKey: s.period_key, content: s.content, aiContent: s.ai_content,
        mode: s.mode, stats: parseJsonArr(s.stats).length ? JSON.parse(s.stats) : {}, updatedAt: s.updated_at,
      })),
    });
  }
  if (p === '/api/summaries' && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const body = await readBody(req);
    const period = body.period === 'year' ? 'year' : 'month';
    const periodKey = clampStr(body.periodKey, 10);
    if (!/^\d{4}(-\d{2})?$/.test(periodKey)) return json(res, 400, { error: '周期格式不正确' });
    const content = clampStr(body.content, 6000);
    const now = Date.now();
    db.prepare(`INSERT INTO summaries(user_id, period, period_key, content, updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(user_id, period, period_key) DO UPDATE SET content=excluded.content, updated_at=excluded.updated_at`)
      .run(me.id, period, periodKey, content, now);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/summaries/generate' && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const body = await readBody(req);
    const period = body.period === 'year' ? 'year' : 'month';
    const periodKey = clampStr(body.periodKey, 10);
    const re = period === 'year' ? /^\d{4}$/ : /^\d{4}-\d{2}$/;
    if (!re.test(periodKey)) return json(res, 400, { error: '周期格式不正确' });
    const [start, end] = rangeOf(period, periodKey);
    const refs = db.prepare('SELECT * FROM reflections WHERE user_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at ASC').all(me.id, start, end);
    if (!refs.length) return json(res, 400, { error: '这段时间还没有反思记录，先去写一篇吧' });
    const st = computeStats(refs);
    let aiContent = null;
    let mode = 'local';
    const label = period === 'year' ? '年度' : '月度';
    if (aiEnabled()) {
      const excerpt = refs.slice(-60).map((r, i) => {
        const moodLabel = r.mood && MOODS[r.mood] ? MOODS[r.mood].label : '未标注';
        const tags = parseJsonArr(r.tags).join('、');
        return `${i + 1}. [${dateKey(r.created_at)} · ${r.period === 'year' ? '年反思' : r.period === 'month' ? '月反思' : '日反思'} · 情绪:${moodLabel}${tags ? ' · 标签:' + tags : ''}] ${String(r.content).slice(0, 220)}`;
      }).join('\n');
      const text = await callAI([
        { role: 'system', content: '你是一位温柔、敏锐、不评判的反思教练。你擅长从一个人一段时间写下的文字里，看见他的情绪脉络、反复出现的主题和悄悄发生的成长。请用第二人称"你"来写，真诚、具体、不空洞、不鸡汤，不使用任何 Markdown 符号。' },
        { role: 'user', content: `以下是我在 ${periodKey}（${label}）写下的 ${refs.length} 篇反思摘录：\n${excerpt}\n\n请为我写一份 300-450 字的${label}反思总结，包含：1) 这段时间的情绪底色与变化；2) 反复出现的主题/关键词（引用我写过的具体细节）；3) 我身上正在发生的成长；4) 下一阶段一个温柔而具体的小建议。` },
      ], 900);
      if (text && text.trim()) { aiContent = text.trim(); mode = 'ai'; }
    }
    const content = aiContent || localSummary(refs, period);
    const now = Date.now();
    db.prepare(`INSERT INTO summaries(user_id, period, period_key, content, ai_content, mode, stats, updated_at) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id, period, period_key) DO UPDATE SET content=excluded.content, ai_content=excluded.ai_content, mode=excluded.mode, stats=excluded.stats, updated_at=excluded.updated_at`)
      .run(me.id, period, periodKey, content, aiContent || '', mode, JSON.stringify(st), now);
    return json(res, 200, { period, periodKey, content, aiContent, mode, stats: st, updatedAt: now });
  }

  /* ---- 时间胶囊 ---- */
  if (p === '/api/capsules' && method === 'GET') {
    if (!me) return json(res, 200, { items: [], publicItems: [] });
    const rows = db.prepare('SELECT * FROM capsules WHERE user_id = ? ORDER BY created_at DESC').all(me.id);
    const now = Date.now();
    const items = rows.map((c) => {
      const locked = c.unlock_at > now;
      return {
        id: c.id, locked, unlockAt: c.unlock_at, isPublic: !!c.is_public, createdAt: c.created_at,
        openedAt: c.opened_at, daysLeft: locked ? Math.ceil((c.unlock_at - now) / 86400000) : 0,
        content: locked ? null : c.content,
      };
    });
    const pub = db.prepare(`SELECT c.*, u.nickname FROM capsules c JOIN users u ON u.id=c.user_id
      WHERE c.is_public = 1 AND c.unlock_at <= ? ORDER BY c.unlock_at DESC LIMIT 12`).all(now)
      .map((c) => ({ id: c.id, content: c.content, unlockAt: c.unlock_at, createdAt: c.created_at, author: c.nickname, mine: c.user_id === me.id }));
    return json(res, 200, { items, publicItems: pub });
  }
  if (p === '/api/capsules' && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const body = await readBody(req);
    const content = clampStr(body.content, 3000);
    if (content.length < 2) return json(res, 400, { error: '给未来的自己写点什么吧' });
    const unlockAt = Number(body.unlockAt);
    if (!Number.isFinite(unlockAt) || unlockAt < Date.now() + 60 * 1000) return json(res, 400, { error: '解锁时间需要晚于现在' });
    const isPublic = body.isPublic ? 1 : 0;
    const info = db.prepare('INSERT INTO capsules(user_id, content, unlock_at, is_public, created_at) VALUES(?,?,?,?,?)')
      .run(me.id, content, unlockAt, isPublic, Date.now());
    return json(res, 201, { id: Number(info.lastInsertRowid) });
  }
  if ((m = /^\/api\/capsules\/(\d+)\/open$/.exec(p)) && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const c = db.prepare('SELECT * FROM capsules WHERE id = ?').get(Number(m[1]));
    if (!c || c.user_id !== me.id) return json(res, 404, { error: '胶囊不存在' });
    if (c.unlock_at > Date.now()) return json(res, 403, { error: '还没到解锁时间哦' });
    if (!c.opened_at) db.prepare('UPDATE capsules SET opened_at = ? WHERE id = ?').run(Date.now(), c.id);
    return json(res, 200, { content: c.content, unlockAt: c.unlock_at, createdAt: c.created_at });
  }

  /* ---- AI 反思教练 ---- */
  if (p === '/api/coach' && method === 'POST') {
    if (!me) return json(res, 401, { error: '请先登录' });
    const body = await readBody(req);
    const content = clampStr(body.content, 3000);
    const mood = body.mood && MOODS[body.mood] ? body.mood : null;
    let questions = null;
    let mode = 'local';
    if (aiEnabled()) {
      const text = await callAI([
        { role: 'system', content: '你是一位温柔、专业、不评判的反思教练。请根据用户的反思内容，提出 3 个简短、具体、能帮对方看见自己的追问。每个问题不超过 30 字，不评价、不说教、不给建议，只提问。只输出 JSON 字符串数组，例如 ["问题1","问题2","问题3"]。' },
        { role: 'user', content: `我的${body.period === 'year' ? '年度' : body.period === 'month' ? '月度' : '每日'}反思${mood ? '（情绪：' + MOODS[mood].label + '）' : ''}：\n${content || '（还没开始写，只选了一个情绪）'}` },
      ], 400);
      if (text) {
        const mt = text.match(/\[[\s\S]*\]/);
        if (mt) { try { const arr = JSON.parse(mt[0]); if (Array.isArray(arr) && arr.length) questions = arr.slice(0, 3).map((q) => String(q).slice(0, 80)); } catch { /* ignore */ } }
      }
      if (questions) mode = 'ai';
    }
    if (!questions) {
      const neg = NEGATIVE.has(mood);
      if (neg) {
        questions = [
          '这件事里，哪一部分是你能掌控、哪一部分不是？',
          '如果是最好的朋友遇到同样的事，你会对 TA 说什么？',
          '今天有没有一个很小的瞬间，让你稍微松了一口气？',
        ];
      } else {
        questions = [
          '今天让你有这样的感受，最关键的那件事是什么？',
          '如果给今天打一个关键词，你会选哪个？为什么？',
          '明天的你，可以带着今天的什么收获继续走？',
        ];
      }
      if (content.length > 0 && content.length < 40) questions[0] = '能不能再多写两句：当时具体发生了什么？';
    }
    return json(res, 200, { questions, mode });
  }

  /* ---- 同频共鸣 ---- */
  if (p === '/api/resonance' && method === 'GET') {
    if (!me) return json(res, 200, { items: [], insight: '' });
    const since = Date.now() - 7 * 86400000;
    const mine = db.prepare('SELECT mood, tags FROM reflections WHERE user_id = ? AND created_at >= ?').all(me.id, Date.now() - 14 * 86400000);
    const moodSet = new Set(mine.map((r) => r.mood).filter(Boolean));
    const tagSet = new Set(mine.flatMap((r) => parseJsonArr(r.tags)));
    const candidates = queryReflections({ where: ['r.is_public = 1', 'r.user_id != ?', 'r.created_at >= ?'], params: [me.id, since], limit: 100, meId: me.id });
    const scored = candidates.map((r) => {
      let s = 0;
      if (r.mood && moodSet.has(r.mood)) s += 2;
      for (const t of r.tags) if (tagSet.has(t)) s += 2;
      return { r, s };
    }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || b.r.createdAt - a.r.createdAt).slice(0, 4).map((x) => x.r);
    let insight = '';
    if (moodSet.size) {
      const labels = [...moodSet].map((k) => MOODS[k] ? MOODS[k].label : k).slice(0, 2).join('、');
      const n = candidates.filter((r) => r.mood && moodSet.has(r.mood)).length;
      if (n > 0) insight = `最近 7 天，有 ${n} 位旅人和你一样，写下了「${labels}」的心情。你并不孤单。`;
    }
    if (!insight && candidates.length) insight = `最近 7 天，墙上有 ${candidates.length} 位旅人写下了自己的反思。去读一读，也许会遇见同频的人。`;
    return json(res, 200, { items: scored, insight });
  }

  return json(res, 404, { error: '接口不存在' });
}

/* ---------------- 静态文件 ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const isUpload = rel.startsWith('/uploads/');
  const base = isUpload ? UPLOAD_DIR : PUBLIC_DIR;
  /* /uploads/xxx 对应 UPLOAD_DIR/xxx（DATA_DIR/uploads/xxx），与 saveImages 写入位置保持一致 */
  const target = isUpload ? rel.slice('/uploads/'.length) : rel;
  const filePath = path.normalize(path.join(base, target));
  if (filePath !== base && !filePath.startsWith(base + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': isUpload ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(req, res, url);
  } catch (err) {
    console.error('[error]', err && err.message ? err.message : err);
    if (!res.headersSent) json(res, 500, { error: '服务器开小差了，请稍后再试' });
    else res.end();
  }
});
server.listen(PORT, () => {
  console.log(`反思墙已启动：http://localhost:${PORT}  (AI 教练：${aiEnabled() ? '已接入 ' + (process.env.AI_MODEL || 'gpt-4o-mini') : '本地模式，设置 AI_API_KEY 后启用'} )`);
});
