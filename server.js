const express = require('express');
const nodemailer = require('nodemailer');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.use(express.json({ limit: '1000mb' }));
app.use(express.urlencoded({ extended: true, limit: '1000mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const DEV_PASSWORD = process.env.DEV_PASSWORD || 'Developer_gm_19581123456789';
const DEV_EMAIL = process.env.DEV_EMAIL || 'aboshopza@gmail.com';
const GMAIL_USER = process.env.GMAIL_USER;
const GMAIL_APP_PASSWORD = process.env.GMAIL_APP_PASSWORD;

const pendingRequests = new Map();
const approvedCodes = new Map();
const scriptsStore = [];

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: GMAIL_USER,
    pass: GMAIL_APP_PASSWORD,
  },
});

function isGuestFreeCode(code) {
  return /^(GUEST|GUST)_FREE_\d+$/i.test(code) || /^GUEST-FREE-\d+$/i.test(code);
}

function isSafeImageDataUrl(val) {
  return typeof val === 'string' && /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(val);
}

app.post('/api/dev-login', (req, res) => {
  const password = (req.body.password || '').trim();
  if (password === DEV_PASSWORD) {
    return res.json({ ok: true, role: 'developer', message: 'เข้าสู่ระบบนักพัฒนาสำเร็จ' });
  }
  return res.status(401).json({ ok: false, message: 'รหัสนักพัฒนาไม่ถูกต้อง' });
});

app.post('/api/guest/request', async (req, res) => {
  const { guestEmail, questsCompleted } = req.body;
  if (!questsCompleted) {
    return res.status(400).json({ ok: false, message: 'กรุณาทำภารกิจให้ครบ 5 ก่อน' });
  }
  if (!guestEmail || !guestEmail.includes('@')) {
    return res.status(400).json({ ok: false, message: 'กรุณากรอกอีเมลให้ถูกต้อง' });
  }

  const requestId = crypto.randomBytes(8).toString('hex');
  pendingRequests.set(requestId, { guestEmail, status: 'pending', code: '', message: '' });

  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const replyLink = `${baseUrl}/dev-reply/${requestId}`;

  try {
    await transporter.sendMail({
      from: `"ROBAOB HUB API" <${GMAIL_USER}>`,
      to: DEV_EMAIL,
      subject: `[ROBAOB HUB] ยืนยันการเป็น แขก ของผู้ใช้อีเมล์ ${guestEmail}`,
      html: `
        <div style="font-family: monospace; background: #0a0a0a; color: #ededed; padding: 20px; border: 1px solid #3d3d3d;">
          <h2>ROBAOB HUB</h2>
          <p>ยืนยันการเป็น แขก ของผู้ใช้อีเมล์ <strong>${guestEmail}</strong></p>
          <p>คำขอรหัส</p>
          <p style="margin-top: 20px;">
            <a href="${replyLink}" style="background: #d4d4d4; color: #0a0a0a; padding: 10px 16px; text-decoration: none; border-radius: 4px; font-weight: bold;">
              เปิดหน้าตอบกลับและส่งรหัส
            </a>
          </p>
        </div>
      `,
    });

    return res.json({
      ok: true,
      requestId,
      maskedEmail: 'abos*********',
      message: '[ส่งแล้ว]',
    });
  } catch (err) {
    console.error('Mail error:', err);
    return res.status(500).json({ ok: false, message: 'ส่งอีเมลไม่สำเร็จ กรุณาตรวจสอบการตั้งค่า SMTP' });
  }
});

app.get('/api/guest/status/:requestId', (req, res) => {
  const data = pendingRequests.get(req.params.requestId);
  if (!data) {
    return res.status(404).json({ ok: false, status: 'not_found' });
  }
  return res.json({
    ok: true,
    status: data.status,
    guestEmail: data.guestEmail,
    arrived: data.status === 'replied',
  });
});

app.get('/dev-reply/:id', (req, res) => {
  const data = pendingRequests.get(req.params.id);
  if (!data) {
    return res.status(404).send('<h2 style="font-family:monospace">ไม่พบคำขอนี้หรือหมดอายุแล้ว</h2>');
  }
  res.send(`
    <!DOCTYPE html>
    <html lang="th">
    <head>
      <meta charset="UTF-8" />
      <title>ตอบกลับแขก | ROBAOB HUB</title>
      <style>
        body { background:#0a0a0a; color:#ededed; font-family:monospace; padding:24px; }
        .box { max-width:480px; margin:40px auto; background:#141414; border:1px solid #3d3d3d; border-radius:4px; padding:20px; }
        input, textarea { width:100%; box-sizing:border-box; padding:10px; margin:8px 0 14px; background:#1f1f1f; color:#fff; border:1px solid #3d3d3d; border-radius:4px; font-family:monospace; }
        .prefix-row { display:flex; align-items:center; gap:6px; margin:8px 0 14px; }
        .prefix { padding:10px; background:#262626; border:1px solid #3d3d3d; border-radius:4px; }
        .prefix-row input { margin:0; }
        button { width:100%; padding:10px; background:#d4d4d4; color:#0a0a0a; border:none; border-radius:4px; cursor:pointer; font-family:monospace; font-weight:bold; }
      </style>
    </head>
    <body>
      <div class="box">
        <h3 style="margin-top:0;">ยืนยันการเป็น แขก ของผู้ใช้อีเมล์ ${data.guestEmail}</h3>
        <p>คำขอรหัส</p>
        <form method="POST" action="/api/dev/reply/${req.params.id}">
          <label>รหัสแขก:</label>
          <div class="prefix-row">
            <span class="prefix">GUST_FREE_</span>
            <input type="text" name="codeSuffix" placeholder="ใส่รหัส" required />
          </div>
          <label>ข้อความเพิ่มเติม:</label>
          <textarea name="message" rows="2" placeholder="ส่งรหัสยืนยันแขกเรียบร้อยแล้ว"></textarea>
          <p><strong>ส่งอีเมลไปยัง</strong> ${data.guestEmail}</p>
          <button type="submit">ส่งอีเมลไปยัง ${data.guestEmail}</button>
        </form>
      </div>
    </body>
    </html>
  `);
});

app.post('/api/dev/reply/:id', async (req, res) => {
  const data = pendingRequests.get(req.params.id);
  if (!data) return res.status(404).send('ไม่พบคำขอ');

  const suffix = (req.body.codeSuffix || req.body.code || '').trim().replace(/^GUST_FREE_/i, '');
  const fullCode = `GUST_FREE_${suffix}`;
  const message = req.body.message || 'คำขอของคุณได้รับการยืนยันแล้ว';

  approvedCodes.set(fullCode, {
    guestEmail: data.guestEmail,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  });
  data.status = 'replied';
  data.code = fullCode;
  data.message = message;

  try {
    await transporter.sendMail({
      from: `"ROBAOB HUB" <${GMAIL_USER}>`,
      to: data.guestEmail,
      subject: '[ROBAOB HUB] รหัสยืนยันแขกของคุณ',
      html: `
        <div style="font-family: monospace; background: #0a0a0a; color: #ededed; padding: 20px; border: 1px solid #3d3d3d;">
          <h2>ROBAOB HUB</h2>
          <p>${message}</p>
          <p style="font-size: 16px; background: #1f1f1f; padding: 12px; border-radius: 4px;">
            <strong>รหัสยืนยัน:</strong> <span>${fullCode}</span>
          </p>
        </div>
      `,
    });
    res.send(`<h2 style="font-family:monospace;text-align:center;margin-top:40px;">ส่งอีเมลไปยัง ${data.guestEmail} เรียบร้อยแล้ว!</h2>`);
  } catch (err) {
    console.error(err);
    res.status(500).send('ส่งอีเมลให้แขกไม่สำเร็จ');
  }
});

app.post('/api/guest/verify', (req, res) => {
  const cleanCode = (req.body.code || '').trim();
  if (isGuestFreeCode(cleanCode)) {
    return res.json({
      ok: true,
      role: 'guest_readonly',
      message: 'ยืนยันรหัสแขกสำเร็จ (ดูได้อย่างเดียว)',
    });
  }

  const entry = approvedCodes.get(cleanCode);
  if (entry && entry.expiresAt > Date.now()) {
    return res.json({
      ok: true,
      role: 'guest_readonly',
      message: 'ยืนยันรหัสแขกสำเร็จ (ดูได้อย่างเดียว)',
    });
  }
  return res.status(401).json({ ok: false, message: 'รหัสยืนยันไม่ถูกต้องหรือหมดอายุ' });
});

app.get('/api/scripts', (req, res) => {
  res.json({ ok: true, scripts: scriptsStore });
});

app.post('/api/scripts', (req, res) => {
  const devKey = (req.body.devKey || '').trim();
  if (devKey !== DEV_PASSWORD) {
    return res.status(403).json({ ok: false, message: 'เฉพาะนักพัฒนาเท่านั้นที่เพิ่มสคริปได้' });
  }

  const title = (req.body.title || '').trim();
  const description = (req.body.description || '').trim();
  const code = (req.body.code || '').trim();
  const imageData = req.body.imageData;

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
