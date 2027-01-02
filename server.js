const express = require('express');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.use(express.json({ limit: '1000mb' }));
app.use(express.urlencoded({ extended: true, limit: '1000mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const DEV_PASSWORD = (process.env.DEV_PASSWORD || 'Developer_gm_19581123456789').trim();

const scriptsStore = [];

// Active presence (ไม่นับการเปิดหน้าเว็บเฉยๆ)
const activePresence = new Map(); // sessionId -> { mode, section, note, lastSeen }
const PRESENCE_TTL_MS = 35000;
const presenceSubscribers = new Set();

function prunePresence() {
  const now = Date.now();
  for (const [id, entry] of activePresence.entries()) {
    if (now - entry.lastSeen > PRESENCE_TTL_MS) {
      activePresence.delete(id);
    }
  }
}

function getPresenceSummary() {
  prunePresence();
  let homeActive = 0;
  let scriptActive = 0;
  let settingsActive = 0;
  let devActive = 0;

  for (const entry of activePresence.values()) {
    if (entry.section === 'home') homeActive += 1;
    if (entry.section === 'scripts' || entry.mode === 'script_active') scriptActive += 1;
    if (entry.section === 'settings') settingsActive += 1;
    if (entry.section === 'dev' || entry.mode === 'dev_session') devActive += 1;
  }

  return {
    ok: true,
    online: activePresence.size,
    homeActive,
    scriptActive,
    settingsActive,
    devActive,
  };
}

function broadcastPresence() {
  const data = `data: ${JSON.stringify(getPresenceSummary())}\n\n`;
  for (const res of presenceSubscribers) {
    try {
      res.write(data);
    } catch {}
  }
}

setInterval(broadcastPresence, 15000);

function isSafeImageDataUrl(val) {
  return typeof val === 'string' && /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(val);
}

app.get('/healthz', (req, res) => {
  res.status(200).json({ ok: true });
});

const PAGE_ROUTES = [
  '/home/wed/online',
  '/script/online',
  '/Settings/online',
  '/Developer/all/online',
];

app.get(PAGE_ROUTES, (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.post('/api/presence/ping', (req, res) => {
  const sessionId = String((req.body && req.body.sessionId) || '').trim().slice(0, 100);
  const mode = String((req.body && req.body.mode) || '').trim();
  const section = String((req.body && req.body.section) || '').trim();
  const note = String((req.body && req.body.note) || '').trim().slice(0, 80);

  if (!sessionId || !['home_view', 'script_active', 'settings_view', 'dev_session'].includes(mode)) {
    return res.status(400).json({ ok: false, message: 'invalid sessionId or mode' });
  }

  activePresence.set(sessionId, { mode, section, note, lastSeen: Date.now() });
  const summary = getPresenceSummary();
  broadcastPresence();
  return res.json(summary);
});

app.post('/api/presence/leave', (req, res) => {
  const sessionId = String((req.body && req.body.sessionId) || '').trim().slice(0, 100);
  if (sessionId) {
    activePresence.delete(sessionId);
    broadcastPresence();
  }
  return res.json(getPresenceSummary());
});

app.get('/api/presence', (req, res) => {
  return res.json(getPresenceSummary());
});

app.get('/api/presence/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  presenceSubscribers.add(res);
  res.write(`data: ${JSON.stringify(getPresenceSummary())}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {}
  }, 20000);

  req.on('close', () => {
    clearInterval(keepAlive);
    presenceSubscribers.delete(res);
  });
});

app.post('/api/dev-login', (req, res) => {
  const password = String((req.body && req.body.password) || '').trim();
  const expected = (process.env.DEV_PASSWORD || DEV_PASSWORD).trim();
  if (password === expected) {
    return res.json({ ok: true, role: 'developer', message: 'เข้าสู่ระบบนักพัฒนาสำเร็จ' });
  }
  return res.status(401).json({ ok: false, message: 'รหัสนักพัฒนาไม่ถูกต้อง' });
});

app.get('/api/scripts', (req, res) => {
  res.json({ ok: true, scripts: scriptsStore });
});

app.post('/api/scripts', (req, res) => {
  const devKey = String((req.body && req.body.devKey) || '').trim();
  const expected = (process.env.DEV_PASSWORD || DEV_PASSWORD).trim();
  if (devKey !== expected) {
    return res.status(403).json({ ok: false, message: 'เฉพาะนักพัฒนาเท่านั้นที่เพิ่มสคริปได้' });
  }

  const title = String((req.body && req.body.title) || '').trim();
  const description = String((req.body && req.body.description) || '').trim();
  const code = String((req.body && req.body.code) || '').trim();
  const imageData = req.body && req.body.imageData;

  if (!title || !code) {
    return res.status(400).json({ ok: false, message: 'กรุณาใส่ชื่อสคริปและโค้ดสคริป' });
  }

  const safeImage = isSafeImageDataUrl(imageData)
    ? imageData
    : 'https://cdn.phototourl.com/anon/2027-01-01-fd89ffad-ac07-47e9-9915-a02bd2d9f218.png';

  const item = {
    id: crypto.randomBytes(6).toString('hex'),
    title,
    description: description || 'ไม่มีคำอธิบาย',
    imageData: safeImage,
    code,
    createdAt: new Date().toISOString(),
  };

  scriptsStore.unshift(item);
  return res.status(201).json({ ok: true, script: item, total: scriptsStore.length });
});

app.listen(PORT, () => {
  console.log(`ROBAOB HUB running on port ${PORT}`);
});
