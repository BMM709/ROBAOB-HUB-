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
const onlineClients = new Map(); // clientId -> { lastSeen, resList }
const ONLINE_TTL_MS = 35000;

function pruneExpiredClients() {
  const now = Date.now();
  for (const [id, entry] of onlineClients.entries()) {
    if (now - entry.lastSeen > ONLINE_TTL_MS) {
      onlineClients.delete(id);
    }
  }
}

function broadcastOnlineCount() {
  pruneExpiredClients();
  const count = onlineClients.size;
  const payload = `data: ${JSON.stringify({ online: count })}\n\n`;
  for (const entry of onlineClients.values()) {
    for (const res of entry.resList) {
      try {
        res.write(payload);
      } catch {}
    }
  }
}

setInterval(broadcastOnlineCount, 15000);

function isSafeImageDataUrl(val) {
  return typeof val === 'string' && /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(val);
}

app.get('/healthz', (req, res) => {
  res.status(200).json({ ok: true });
});

app.post('/api/online/heartbeat', (req, res) => {
  const clientId = String((req.body && req.body.clientId) || '').trim().slice(0, 80);
  if (!clientId) {
    return res.status(400).json({ ok: false, message: 'missing clientId' });
  }
  const existing = onlineClients.get(clientId) || { lastSeen: Date.now(), resList: new Set() };
  existing.lastSeen = Date.now();
  onlineClients.set(clientId, existing);
  pruneExpiredClients();
  return res.json({ ok: true, online: onlineClients.size });
});

app.get('/api/online/stream', (req, res) => {
  const clientId = String((req.query && req.query.clientId) || '').trim().slice(0, 80);
  if (!clientId) {
    return res.status(400).end();
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const existing = onlineClients.get(clientId) || { lastSeen: Date.now(), resList: new Set() };
  existing.lastSeen = Date.now();
  existing.resList.add(res);
  onlineClients.set(clientId, existing);

  pruneExpiredClients();
  res.write(`data: ${JSON.stringify({ online: onlineClients.size })}\n\n`);

  const keepAlive = setInterval(() => {
    const entry = onlineClients.get(clientId);
    if (entry) entry.lastSeen = Date.now();
    try {
      res.write(': ping\n\n');
    } catch {}
  }, 20000);

  req.on('close', () => {
    clearInterval(keepAlive);
    const entry = onlineClients.get(clientId);
    if (entry) {
      entry.resList.delete(res);
      if (entry.resList.size === 0) {
        onlineClients.delete(clientId);
      }
    }
    broadcastOnlineCount();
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
