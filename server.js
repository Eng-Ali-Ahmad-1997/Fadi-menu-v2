#!/usr/bin/env node
/* =============================================================================
   مأكولات أطيب فادي — سيرفر الموقع + واجهة حفظ لوحة التحكم
   يشغّل الموقع كاملاً ويحفظ تعديلات اللوحة مباشرة على السيرفر (بدون GitHub).

   التشغيل:   node server.js          (أو: PORT=80 node server.js)
   الموقع:    http://<IP أو الدومين>:<PORT>/
   اللوحة:    http://<IP أو الدومين>:<PORT>/admin/
   ============================================================================= */

'use strict';

const http = require('http');
const fsp = require('fs').promises;
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_FILE = path.join(ROOT, 'menu-data.json');
const BACKUP_DIR = path.join(ROOT, 'backups');
const IMG_DIR = path.join(ROOT, 'img');
const MAX_BODY = 15 * 1024 * 1024;          // حد أقصى لجسم الطلب (لرفع الصور)
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // جلسة الحفظ: 12 ساعة
const KEEP_BACKUPS = 20;                    // عدد النسخ الاحتياطية المحفوظة

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

/* ------------------------------ جلسات الحفظ ------------------------------- */

const sessions = new Map(); // token -> expiry ts

setInterval(() => {
  const now = Date.now();
  for (const [t, exp] of sessions) if (exp < now) sessions.delete(t);
}, 60 * 1000).unref();

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('hex');
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

function isAuthed(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers['authorization'] || '');
  const t = m ? m[1].trim() : '';
  if (!t) return false;
  const exp = sessions.get(t);
  if (!exp || exp < Date.now()) { sessions.delete(t); return false; }
  sessions.set(t, Date.now() + SESSION_TTL_MS); // تمديد تلقائي أثناء الاستخدام
  return true;
}

/* -------------------------------- helpers --------------------------------- */

function send(res, status, body, headers = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  res.writeHead(status, { 'Content-Length': buf.length, ...headers });
  res.end(buf);
}

function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('BODY_TOO_LARGE')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readDataFile() {
  return JSON.parse(await fsp.readFile(DATA_FILE, 'utf8'));
}

/* ------------------------------ API handlers ------------------------------ */

async function handleLogin(req, res) {
  let body;
  try { body = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8')); }
  catch { return sendJson(res, 400, { error: 'BAD_JSON' }); }

  let data;
  try { data = await readDataFile(); }
  catch { return sendJson(res, 500, { error: 'DATA_UNREADABLE' }); }

  const admin = data?.settings?.admin || {};
  const u = String(body.username || '').trim().toLowerCase();
  const p = String(body.password || '');
  const okUser = u === String(admin.username || 'admin').toLowerCase();
  const okPass = p.length > 0 && sha256(p) === admin.password_sha256;

  if (!okUser || !okPass) {
    await new Promise((r) => setTimeout(r, 500)); // تبطئة بسيطة ضد التخمين
    return sendJson(res, 401, { error: 'BAD_CREDENTIALS' });
  }

  const token = newToken();
  sessions.set(token, Date.now() + SESSION_TTL_MS);
  return sendJson(res, 200, { ok: true, token });
}

async function handleSave(req, res) {
  if (!isAuthed(req)) return sendJson(res, 401, { error: 'UNAUTHORIZED' });

  let next;
  try { next = JSON.parse((await readBody(req)).toString('utf8')); }
  catch { return sendJson(res, 400, { error: 'BAD_JSON' }); }

  if (!next || typeof next !== 'object' || !next.menu || typeof next.menu !== 'object' || !next.settings) {
    return sendJson(res, 400, { error: 'INVALID_DATA' });
  }

  // نسخة احتياطية من آخر نسخة منشورة قبل الكتابة فوقها
  try {
    const cur = await fsp.readFile(DATA_FILE);
    await fsp.mkdir(BACKUP_DIR, { recursive: true });
    await fsp.writeFile(path.join(BACKUP_DIR, `menu-data-${stamp()}.json`), cur);
    const files = (await fsp.readdir(BACKUP_DIR)).filter((f) => f.startsWith('menu-data-')).sort();
    while (files.length > KEEP_BACKUPS) await fsp.unlink(path.join(BACKUP_DIR, files.shift()));
  } catch (e) {
    console.error('[server] backup failed (saving anyway):', e.message);
  }

  // كتابة ذرّية: ملف مؤقت ثم rename
  const tmp = DATA_FILE + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(next, null, 2));
  await fsp.rename(tmp, DATA_FILE);

  return sendJson(res, 200, { ok: true });
}

async function handleUpload(req, res) {
  if (!isAuthed(req)) return sendJson(res, 401, { error: 'UNAUTHORIZED' });

  let body;
  try { body = JSON.parse((await readBody(req)).toString('utf8')); }
  catch { return sendJson(res, 400, { error: 'BAD_JSON' }); }

  const extRaw = String(body.name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
  const ext = extRaw === 'jpeg' ? 'jpg' : extRaw;
  if (!['png', 'jpg', 'webp'].includes(ext)) return sendJson(res, 400, { error: 'BAD_TYPE' });

  const buf = Buffer.from(String(body.data || ''), 'base64');
  if (!buf.length || buf.length > 6 * 1024 * 1024) return sendJson(res, 400, { error: 'BAD_SIZE' });

  await fsp.mkdir(IMG_DIR, { recursive: true });
  const name = `bb-${Date.now()}.${ext}`;
  await fsp.writeFile(path.join(IMG_DIR, name), buf);
  return sendJson(res, 200, { ok: true, path: `img/${name}` });
}

/* ------------------------------ static files ------------------------------ */

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  let abs = path.normalize(path.join(ROOT, rel));
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return send(res, 403, 'Forbidden');

  let st = await fsp.stat(abs).catch(() => null);
  if (st && st.isDirectory()) {
    abs = path.join(abs, 'index.html');
    st = await fsp.stat(abs).catch(() => null);
  }
  if (!st || !st.isFile()) {
    // صفحة 404 للمسارات غير الموجودة (طلبات الصفحات فقط)
    const notFound = path.join(ROOT, '404.html');
    if (await fsp.stat(notFound).catch(() => null)) {
      return send(res, 404, await fsp.readFile(notFound), { 'Content-Type': MIME['.html'] });
    }
    return send(res, 404, 'Not found');
  }

  const ext = path.extname(abs).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  // منع الكاش لملفات الصفحات والبيانات حتى يشوف الزبون التعديلات فوراً
  const noCache = ext === '.html' || ext === '.json';
  const headers = {
    'Content-Type': type,
    'Cache-Control': noCache ? 'no-cache' : 'public, max-age=86400',
  };
  return send(res, 200, await fsp.readFile(abs), headers);
}

/* --------------------------------- server --------------------------------- */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    // مسارات الـ API تعمل بصيغتيها: /api/… و /admin/api/…
    let p = url.pathname.replace(/^\/admin(?=\/|$)/, '');

    if (p === '/api/login' && req.method === 'POST') return await handleLogin(req, res);
    if (p === '/api/session' && req.method === 'GET') return sendJson(res, isAuthed(req) ? 200 : 401, { ok: isAuthed(req) });
    if (p === '/api/save' && req.method === 'POST') return await handleSave(req, res);
    if (p === '/api/upload' && req.method === 'POST') return await handleUpload(req, res);
    if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'NOT_FOUND' });

    return await serveStatic(req, res, url.pathname);
  } catch (err) {
    console.error('[server] error:', err.message);
    if (!res.headersSent) sendJson(res, err.message === 'BODY_TOO_LARGE' ? 413 : 500, { error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`✅ مأكولات أطيب فادي يعمل الآن:`);
  console.log(`   الموقع:  http://localhost:${PORT}/`);
  console.log(`   اللوحة:  http://localhost:${PORT}/admin/`);
});
