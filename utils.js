(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});
  let uidSeq = 0;

  function uid(prefix = 'ID') {
    uidSeq = (uidSeq + 1) % 100000;
    const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    return `${prefix}-${Date.now()}-${String(uidSeq).padStart(4, '0')}-${rand}`;
  }

  function todayISO() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function nowISO() {
    return new Date().toISOString();
  }

  function nowReadable() {
    return new Date().toISOString().replace('T', ' ').slice(0, 19);
  }

  function addDaysISO(dateStr, days) {
    const d = new Date((dateStr || todayISO()) + 'T00:00:00');
    d.setDate(d.getDate() + Number(days || 0));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function diffDays(startISO, endISO) {
    const a = new Date((startISO || todayISO()) + 'T00:00:00');
    const b = new Date((endISO || todayISO()) + 'T00:00:00');
    return Math.floor((b - a) / 86400000);
  }

  function round(val, dec = 2) {
    const factor = Math.pow(10, dec);
    return Math.round((Number(val || 0) + Number.EPSILON) * factor) / factor;
  }

  function fmtNum(val, dec = 2) {
    const n = Number(val || 0);
    if (!Number.isFinite(n)) return '0';
    return n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function fmtMoney(val, dec = 2, currency = 'EGP') {
    return `${fmtNum(val, dec)} ${currency}`;
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  // Pure-JS SHA-256 (works everywhere: https, localhost, file://, Node.js)
  function sha256Sync(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    let result = '';
    const words = [];
    const bytes = unescape(encodeURIComponent(String(ascii)));
    const asciiBitLength = bytes.length * 8;
    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    const padded = bytes + '\x80';
    let padLen = padded.length;
    while (padLen % 64 - 56) padLen++;
    const full = padded + '\x00'.repeat(padLen - padded.length);
    for (let i = 0; i < full.length; i++) {
      const j = full.charCodeAt(i);
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = ((asciiBitLength / maxWord) | 0);
    words[words.length] = (asciiBitLength);
    for (let j = 0; j < words.length;) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const temp1 = hash[7]
          + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
          + ((e & hash[5]) ^ ((~e) & hash[6]))
          + k[i]
          + (w[i] = (i < 16) ? w[i] : (
            w[i - 16]
            + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
            + w[i - 7]
            + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
          + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash.unshift((temp1 + temp2) | 0);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += ((b < 16) ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  function hashSecret(secret, salt = '') {
    const useSalt = salt || uid('SLT').slice(-10);
    // Iterated SHA-256 stretching (lightweight client-side hygiene; server-side scrypt/bcrypt required for multi-user auth)
    let h = sha256Sync(`${useSalt}:${secret}:mar3y_erp_v3`);
    for (let i = 0; i < 64; i++) h = sha256Sync(`${h}:${useSalt}`);
    return `sha256$${useSalt}$${h}`;
  }

  function verifySecret(secret, stored) {
    if (!stored) return false;
    if (!String(stored).startsWith('sha256$')) {
      return String(secret) === String(stored);
    }
    const parts = String(stored).split('$');
    if (parts.length !== 3) return false;
    return hashSecret(secret, parts[1]) === stored;
  }

  function computeChecksum(obj) {
    const clone = deepClone(obj);
    delete clone._checksum;
    delete clone._lastSavedAt;
    return sha256Sync(JSON.stringify(clone)).slice(0, 16);
  }

  function exportCSV(filename, headers, rows) {
    const bom = '\uFEFF';
    const lines = [
      headers.map(h => `"${String(h ?? '').replace(/"/g, '""')}"`).join(','),
      ...rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    ];
    const blob = new Blob([bom + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${filename}_${todayISO()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function compressPhotoFile(file, cb) {
    if (!file || !file.type.startsWith('image/')) return cb('');
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        const maxW = 900;
        const scale = Math.min(1, maxW / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        cb(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  ERP.Utils = {
    uid, todayISO, nowISO, nowReadable, addDaysISO, diffDays,
    round, fmtNum, fmtMoney, esc, deepClone,
    sha256Sync, hashSecret, verifySecret, computeChecksum,
    exportCSV, compressPhotoFile
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.Utils;
})(typeof window !== 'undefined' ? window : globalThis);
