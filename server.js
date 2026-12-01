/**
 * Mar3y Poultry Farm ERP v3 — Optional Multi-User Sync & Auth Reference Server
 * Stack: Node.js 18+ (built-in crypto.scryptSync) + Express + better-sqlite3
 *
 * Setup:
 *   npm init -y && npm install express cors better-sqlite3
 *   node backend/server.js
 */
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json({ limit: '15mb' }));

// Simple token store (use Redis/JWT with HTTPS in production)
const sessions = new Map();
const DB_FILE = path.join(__dirname, 'mar3y_server_state.json');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, stored) {
  const [alg, salt, key] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(Buffer.from(key, 'hex'), derived);
}

function loadServerStore() {
  if (fs.existsSync(DB_FILE)) return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  const initial = {
    users: [
      { id: 'USR-1', name: 'المدير الرئيسي', username: 'admin', passwordHash: hashPassword('1234'), role: 'مدير البرنامج', active: true }
    ],
    latestSnapshot: null,
    history: []
  };
  fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2));
  return initial;
}

function saveServerStore(store) {
  fs.writeFileSync(DB_FILE, JSON.stringify(store, null, 2));
}

function requireAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const sess = sessions.get(token);
  if (!sess) return res.status(401).json({ ok: false, error: 'Unauthorized' });
  req.user = sess;
  next();
}

// Serve static ERP frontend
app.use(express.static(path.join(__dirname, '..')));

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body || {};
  const store = loadServerStore();
  const user = store.users.find(u => u.active && u.username.toLowerCase() === String(username || '').toLowerCase());
  if (!user || !verifyPassword(String(password || ''), user.passwordHash)) {
    return res.status(401).json({ ok: false, error: 'Invalid credentials' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { id: user.id, name: user.name, role: user.role });
  res.json({ ok: true, token, user: { id: user.id, name: user.name, role: user.role } });
});

app.get('/api/sync/latest', requireAuth, (req, res) => {
  const store = loadServerStore();
  if (!store.latestSnapshot) return res.status(404).json({ ok: false, error: 'No snapshot yet' });
  res.json({ ok: true, snapshot: store.latestSnapshot });
});

app.post('/api/sync/push', requireAuth, (req, res) => {
  const { savedAt, checksum, data, force } = req.body || {};
  if (!data || !Array.isArray(data.cycles)) return res.status(400).json({ ok: false, error: 'Invalid payload' });
  const store = loadServerStore();
  if (!force && store.latestSnapshot && Number(store.latestSnapshot.savedAt) > Number(savedAt || 0)) {
    return res.status(409).json({ ok: false, conflict: true, serverSavedAt: store.latestSnapshot.savedAt, error: 'Server has a newer version' });
  }
  if (store.latestSnapshot) {
    store.history.unshift({ ...store.latestSnapshot, archivedAt: new Date().toISOString() });
    if (store.history.length > 20) store.history.length = 20;
  }
  store.latestSnapshot = { savedAt: savedAt || Date.now(), checksum, updatedBy: req.user.name, data };
  saveServerStore(store);
  res.json({ ok: true, savedAt: store.latestSnapshot.savedAt, checksum });
});

const PORT = process.env.PORT || 3080;
app.listen(PORT, () => console.log(`Mar3y Poultry Farm ERP v3 Server listening on http://localhost:${PORT}`));
