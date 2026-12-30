#!/usr/bin/env node
/* =============================================================================
   مأكولات أطيب فادي — سيرفر الموقع + واجهة حفظ لوحة التحكم
   يشغّل الموقع كاملاً ويحفظ تعديلات اللوحة مباشرة على السيرفر (بدون GitHub).

   التشغيل:   node server.js          (أو: PORT=80 node server.js)
   الموقع:    http://<IP أو الدومين>:<PORT>/
   اللوحة:    http://<IP أو الدومين>:<PORT>/admin/

   البيانات الحيّة (menu-data.json + الصور المرفوعة + الجلسات) تُخزَّن في
   مجلد DATA_DIR (افتراضيًا ./.data، وعلى السيرفر /var/lib/fadi-menu) —
   أي تحديث للكود أو git pull لا يلمسها.
   ============================================================================= */

'use strict';

const http = require('http');
const fsp = require('fs').promises;
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';

// البيانات الحيّة خارج مجلد الكود حتى لا يمحوها أي تحديث git/pull
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, '.data');
const DATA_FILE = path.join(DATA_DIR, 'menu-data.json');
const SEED_FILE = path.join(ROOT, 'seed', 'menu-data.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const LAST_GOOD_FILE = path.join(DATA_DIR, 'menu-data.last-good.json');
const MAX_BODY = 15 * 1024 * 1024;                 // حد أقصى لجسم الطلب (لرفع الصور)
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_MS) || 30 * 24 * 60 * 60 * 1000; // 30 يوم
const KEEP_BACKUPS = 30;                           // عدد النسخ الاحتياطية المحفوظة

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

// الجلسات تُحفظ على القرص: أي إعادة تشغيل للخدمة لا تُفقد تسجيل الدخول
const sessions = new Map(); // token -> expiry ts

function loadSessions() {
  try {
    const raw = JSON.parse(require('fs').readFileSync(SESSIONS_FILE, 'utf8'));
    const now = Date.now();
    for (const [t, exp] of Object.entries(raw)) if (Number(exp) > now) sessions.set(t, Number(exp));
  } catch (_) { /* أول تشغيل: ما في جلسات محفوظة */ }
}

let sessionsSaveTimer = null;
function writeSessionsNow() {
  if (sessionsSaveTimer) { clearTimeout(sessionsSaveTimer); sessionsSaveTimer = null; }
  try {
    const tmp = SESSIONS_FILE + '.tmp';
    require('fs').mkdirSync(DATA_DIR, { recursive: true });
    require('fs').writeFileSync(tmp, JSON.stringify(Object.fromEntries(sessions)));
    require('fs').renameSync(tmp, SESSIONS_FILE);
  } catch (e) { console.error('[server] sessions save failed:', e.message); }
}
function saveSessions() {
  if (sessionsSaveTimer) return;
  sessionsSaveTimer = setTimeout(writeSessionsNow, 300);
  sessionsSaveTimer.unref?.();
}

setInterval(() => {
  const now = Date.now();
  let changed = false;
  for (const [t, exp] of sessions) if (exp < now) { sessions.delete(t); changed = true; }
  if (changed) saveSessions();
}, 60 * 1000).unref();

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('hex');
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

function isAuthed(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers['authorization'] || '');
  const t = m ? m[1].trim() : '';
  if (!t) return false;
  const exp = sessions.get(t);
  if (!exp || exp < Date.now()) { sessions.delete(t); saveSessions(); return false; }
  sessions.set(t, Date.now() + SESSION_TTL_MS); // تمديد تلقائي أثناء الاستخدام
  saveSessions();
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

// كتابات متسلسلة: منع تضارب بين الحفظ وتغيير كلمة السر
let writeChain = Promise.resolve();
function serialize(fn) {
  const next = writeChain.then(fn, fn);
  writeChain = next.catch(() => {});
  return next;
}

async function writeDataFile(next) {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  // نسخة احتياطية من آخر نسخة منشورة قبل الكتابة فوقها
  try {
    const cur = await fsp.readFile(DATA_FILE);
    await fsp.mkdir(BACKUP_DIR, { recursive: true });
    await fsp.writeFile(path.join(BACKUP_DIR, `menu-data-${stamp()}.json`), cur);
    const files = (await fsp.readdir(BACKUP_DIR)).filter((f) => f.startsWith('menu-data-')).sort();
    while (files.length > KEEP_BACKUPS) await fsp.unlink(path.join(BACKUP_DIR, files.shift()));
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('[server] backup failed (saving anyway):', e.message);
  }

  // كتابة ذرّية + fsync: الملف إما النسخة القديمة كاملة أو الجديدة كاملة، حتى مع انقطاع كهرباء
  const tmp = DATA_FILE + '.tmp';
  const payload = JSON.stringify(next, null, 2);
  const fh = await fsp.open(tmp, 'w');
  try {
    await fh.writeFile(payload);
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fsp.rename(tmp, DATA_FILE);
  try { const dir = await fsp.open(DATA_DIR, 'r'); await dir.sync(); await dir.close(); } catch (_) {}
  // نسخة «آخر حالة سليمة»: تُستخدم للاستعادة إذا تلف الملف الأساسي
  try { await fsp.copyFile(DATA_FILE, LAST_GOOD_FILE); } catch (e) { console.error('[server] last-good copy failed:', e.message); }
  return Buffer.byteLength(payload);
}

const countItems = (d) =>
  Object.values((d && d.menu) || {}).reduce((n, s) => n + (Array.isArray(s?.items) ? s.items.length : 0), 0);

const isMenuData = (o) => !!o && typeof o === 'object' && !!o.menu && typeof o.menu === 'object' && !!o.settings;

async function readJsonFile(file) {
  return JSON.parse(await fsp.readFile(file, 'utf8'));
}

async function newestBackup() {
  try {
    const files = (await fsp.readdir(BACKUP_DIR)).filter((f) => /^menu-data-.*\.json$/.test(f)).sort().reverse();
    for (const f of files) {
      const full = path.join(BACKUP_DIR, f);
      try { if (isMenuData(await readJsonFile(full))) return full; } catch (_) { /* تجاهل التالف */ }
    }
  } catch (_) {}
  return null;
}

// عند الإقلاع: لا نكتب فوق بيانات سليمة أبدًا. نستعيد من نسخة احتياطية/الملف القديم عند النقص أو التلف فقط.
async function ensureData() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  await fsp.mkdir(UPLOADS_DIR, { recursive: true });

  let current = null;
  try { current = await readJsonFile(DATA_FILE); } catch (_) {}

  if (isMenuData(current)) return;

  if (current === null) {
    try { await fsp.access(DATA_FILE); } catch (_) { current = undefined; } // undefined = الملف غير موجود
  }

  const sources = [];
  if (current !== undefined) {
    const bad = `${DATA_FILE}.corrupt-${stamp()}`;
    try { await fsp.rename(DATA_FILE, bad); console.error('[server] بيانات غير صالحة → حُفظت في', bad); } catch (_) {}
    sources.push(['malformed file', bad]);
  }
  sources.push(['last good copy', LAST_GOOD_FILE], ['backup', await newestBackup()],
    ['legacy repo copy', path.join(ROOT, 'menu-data.json')], ['seed', SEED_FILE]);

  for (const [label, file] of sources) {
    if (!file) continue;
    try {
      const data = label === 'malformed file' ? null : await readJsonFile(file);
      if (isMenuData(data)) {
        await fsp.copyFile(file, DATA_FILE);
        console.log(`[server] استُعيدت البيانات من ${label}: ${file}`);
        return;
      }
    } catch (_) {}
  }
  console.error('[server] ⚠️ ما في بيانات صالحة ولا نسخة احتياطية — الخدمة ستعمل بدون بيانات محليّة');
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
  writeSessionsNow();
  return sendJson(res, 200, { ok: true, token, expires_in: SESSION_TTL_MS });
}

async function handleSave(req, res) {
  if (!isAuthed(req)) return sendJson(res, 401, { error: 'UNAUTHORIZED' });

  let next;
  try { next = JSON.parse((await readBody(req)).toString('utf8')); }
  catch { return sendJson(res, 400, { error: 'BAD_JSON' }); }

  if (!next || typeof next !== 'object' || !next.menu || typeof next.menu !== 'object' || !next.settings) {
    return sendJson(res, 400, { error: 'INVALID_DATA' });
  }

  // ← حماية من مسح المنيو بالغلط: طلب فاضي بينما المنشور فيه أصناف → مرفوض
  const incomingItems = countItems(next);
  let current = null;
  try { current = await readDataFile(); } catch (_) {}
  if (incomingItems === 0 && current && countItems(current) > 0) {
    return sendJson(res, 409, { error: 'EMPTY_MENU_GUARD', current_items: countItems(current) });
  }

  // ← حماية من الكتابة فوق تعديلات أحدث: العميل يرسل نسخة الأساس إلّي بنى عليها
  const baseTs = Number(req.headers['x-base-ts'] || 0);
  const currentTs = Number(current?.settings?.updated_ts || 0);
  if (baseTs > 0 && currentTs > baseTs) {
    return sendJson(res, 409, { error: 'STALE_DATA', current_ts: currentTs, base_ts: baseTs });
  }

  // النسخة يحدّدها السيرفر: كل حفظ بيقدّم الرقم، فالتحديث الحيّ عند الزوار ما بيفوته شي
  next.settings.updated_ts = Math.max(Math.floor(Date.now() / 1000), currentTs + 1);

  const bytes = await serialize(() => writeDataFile(next));
  return sendJson(res, 200, {
    ok: true,
    updated_ts: next.settings.updated_ts,
    bytes,
    saved_at: new Date().toISOString(),
  });
}

// تغيير كلمة السر فورًا على السيرفر (بدون الاعتماد على «حفظ ونشر»)
async function handlePassword(req, res) {
  if (!isAuthed(req)) return sendJson(res, 401, { error: 'UNAUTHORIZED' });

  let body;
  try { body = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8')); }
  catch { return sendJson(res, 400, { error: 'BAD_JSON' }); }

  const current = String(body.current_password || '');
  const nextPass = String(body.new_password || '');

  if (nextPass.length < 8) return sendJson(res, 400, { error: 'PASSWORD_TOO_SHORT' });

  return serialize(async () => {
    let data;
    try { data = await readDataFile(); }
    catch { return sendJson(res, 500, { error: 'DATA_UNREADABLE' }); }

    const admin = data?.settings?.admin || {};
    if (!admin.password_sha256 || sha256(current) !== admin.password_sha256) {
      await new Promise((r) => setTimeout(r, 400));
      return sendJson(res, 403, { error: 'BAD_CURRENT_PASSWORD' });
    }

    data.settings = data.settings || {};
    data.settings.admin = { ...admin, password_sha256: sha256(nextPass) };
    data.settings.updated_ts = Math.floor(Date.now() / 1000);
    await writeDataFile(data);
    return sendJson(res, 200, { ok: true, updated_ts: data.settings.updated_ts });
  });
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

  await fsp.mkdir(UPLOADS_DIR, { recursive: true });
  const name = `bb-${Date.now()}.${ext}`;
  await fsp.writeFile(path.join(UPLOADS_DIR, name), buf);
  return sendJson(res, 200, { ok: true, path: `uploads/${name}` });
}

/* ------------------------------ static files ------------------------------ */

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);

  // صور لوحة التحكم: /uploads/<file> ثم أي <dir>/bb-*.jpg قديم يُبحث عنه في مجلد الرفع
  const base = path.basename(rel);
  if (rel.startsWith('/uploads/') || /^bb-[\w-]+\.(png|jpe?g|webp)$/i.test(base)) {
    const candidate = path.join(UPLOADS_DIR, base);
    const stUp = await fsp.stat(candidate).catch(() => null);
    if (stUp && stUp.isFile()) {
      const extUp = path.extname(candidate).toLowerCase();
      return send(res, 200, await fsp.readFile(candidate), {
        'Content-Type': MIME[extUp] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      });
    }
    if (rel.startsWith('/uploads/')) return send(res, 404, 'Not found');
  }

  let abs = path.normalize(path.join(ROOT, rel));
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return send(res, 403, 'Forbidden');

  let st = await fsp.stat(abs).catch(() => null);
  if (st && st.isDirectory()) {
    abs = path.join(abs, 'index.html');
    st = await fsp.stat(abs).catch(() => null);
  }
  if (!st || !st.isFile()) {
    // مسار بيانات المنيو الحيّ يُقدَّم دائمًا من مجلد البيانات
    if (rel === '/menu-data.json') {
      const body = await fsp.readFile(DATA_FILE).catch(() => null);
      if (body) return send(res, 200, body, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-cache' });
    }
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
    'Cache-Control': noCache ? 'no-cache' : 'public, max-age=3600',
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
    if (p === '/api/password' && req.method === 'POST') return await handlePassword(req, res);
    if (p === '/api/upload' && req.method === 'POST') return await handleUpload(req, res);
    if (p === '/api/data' && req.method === 'GET') {
      const data = await readDataFile();
      return sendJson(res, 200, { ok: true, updated_ts: data?.settings?.updated_ts || 0 });
    }
    if (p === '/api/health' || p === '/health') {
      let ts = 0;
      try { ts = (await readDataFile())?.settings?.updated_ts || 0; } catch (_) {}
      return sendJson(res, 200, { ok: true, updated_ts: ts, uptime_s: Math.round(process.uptime()) });
    }
    if (p.startsWith('/api/')) return sendJson(res, 404, { error: 'NOT_FOUND' });

    return await serveStatic(req, res, url.pathname);
  } catch (err) {
    console.error('[server] error:', err.message);
    if (!res.headersSent) sendJson(res, err.message === 'BODY_TOO_LARGE' ? 413 : 500, { error: err.message });
  }
});

ensureData()
  .then(() => { loadSessions(); })
  .catch((e) => console.error('[server] init error:', e.message));

server.listen(PORT, HOST, () => {
  console.log(`✅ مأكولات أطيب فادي يعمل الآن:`);
  console.log(`   الموقع:  http://localhost:${PORT}/`);
  console.log(`   اللوحة:  http://localhost:${PORT}/admin/`);
  console.log(`   البيانات: ${DATA_FILE}`);
  console.log(`   الصور:    ${UPLOADS_DIR}`);
});
