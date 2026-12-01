(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});
  const Utils = ERP.Utils || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const Schema = ERP.Schema || (typeof require !== 'undefined' ? require('./schema.js') : null);
  const Migration = ERP.Migration || (typeof require !== 'undefined' ? require('./migration.js') : null);

  const STORAGE_KEY = 'mar3y_poultry_farm_db_v1'; // Preserves exact v1/v2 key for seamless migration!
  const BACKUPS_KEY = 'mar3y_poultry_farm_backups_v3';
  const IDB_NAME = 'Mar3yPoultryFarmIDB';
  const IDB_STORE = 'snapshots';

  const listeners = new Set();
  let state = null;
  let currentUser = null;
  let cloudTimer = null;

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function notify(event = 'state:changed', meta = {}) {
    listeners.forEach(fn => {
      try { fn(state, event, meta); } catch (err) { console.error('[Store listener error]', err); }
    });
  }

  function saveToIndexedDB(key, data) {
    try {
      if (typeof indexedDB === 'undefined') return;
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = e => {
        if (!e.target.result.objectStoreNames.contains(IDB_STORE)) e.target.result.createObjectStore(IDB_STORE);
      };
      req.onsuccess = e => {
        try {
          e.target.result.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE).put(data, key);
        } catch (_) {}
      };
    } catch (_) {}
  }

  function loadFromIndexedDB(key = 'latest') {
    return new Promise(res => {
      try {
        if (typeof indexedDB === 'undefined') return res(null);
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = e => {
          if (!e.target.result.objectStoreNames.contains(IDB_STORE)) e.target.result.createObjectStore(IDB_STORE);
        };
        req.onsuccess = e => {
          const g = e.target.result.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
          g.onsuccess = () => res(g.result || null);
          g.onerror = () => res(null);
        };
        req.onerror = () => res(null);
      } catch (_) { res(null); }
    });
  }

  function getBackupsList() {
    try {
      const raw = localStorage.getItem(BACKUPS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (_) { return []; }
  }

  function createVersionedBackup(label = 'نسخة تلقائية', dataObj = state) {
    if (!dataObj) return null;
    const snap = Utils.deepClone(dataObj);
    const checksum = Utils.computeChecksum(snap);
    snap._checksum = checksum;
    const entry = {
      id: Utils.uid('BKP'),
      label,
      timestamp: Utils.nowReadable(),
      schemaVersion: snap.schemaVersion || Schema.SCHEMA_VERSION,
      checksum,
      counts: {
        cycles: (snap.cycles || []).length,
        purchases: (snap.purchases || []).length,
        sales: (snap.sales || []).length,
        expenses: (snap.expenses || []).length,
        partners: (snap.partners || []).length,
        partnerTx: (snap.partnerTx || []).length
      },
      payload: snap
    };
    const list = getBackupsList();
    list.unshift(entry);
    // Keep up to 10 compact versioned snapshots in localStorage (strip large receipt photos if storage quota tight)
    while (list.length > 8) list.pop();
    try {
      localStorage.setItem(BACKUPS_KEY, JSON.stringify(list));
    } catch (_) {
      list.length = Math.min(3, list.length);
      try { localStorage.setItem(BACKUPS_KEY, JSON.stringify(list)); } catch (__) {}
    }
    saveToIndexedDB('backup_' + entry.id, entry);
    return entry;
  }

  function validateBackupPayload(raw) {
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'الملف لا يحتوي على كائن JSON صالح.' };
    if (!Array.isArray(raw.cycles) || !Array.isArray(raw.purchases) || !Array.isArray(raw.sales)) {
      return { ok: false, error: 'الملف يفتقد الجداول الأساسية لقاعدة بيانات Mar3y Poultry Farm.' };
    }
    const storedChecksum = raw._checksum || '';
    const computedChecksum = Utils.computeChecksum(raw);
    const checksumMatch = !storedChecksum || storedChecksum === computedChecksum;
    return {
      ok: true,
      checksumMatch,
      storedChecksum,
      computedChecksum,
      schemaVersion: raw.schemaVersion || 2,
      summary: {
        farmName: raw.settings?.farmName || 'Mar3y Poultry Farm',
        cycles: raw.cycles.length,
        purchases: raw.purchases.length,
        sales: raw.sales.length,
        expenses: (raw.expenses || []).length,
        partners: (raw.partners || []).length,
        partnerTx: (raw.partnerTx || []).length,
        items: (raw.items || []).length
      }
    };
  }

  function restoreFromPayload(raw) {
    const check = validateBackupPayload(raw);
    if (!check.ok) return check;
    // Automatic pre-restore safety backup!
    createVersionedBackup('نسخة أمان تلقائية قبل الاستعادة', state);
    const migrated = Migration.migrateDatabase(raw);
    state = migrated.db;
    commit('backup:restored', { silentCloud: true });
    return { ok: true, migrationReport: migrated.report };
  }

  function commit(event = 'state:changed', opts = {}) {
    if (!state) return;
    state._lastSavedAt = Date.now();
    state._checksum = Utils.computeChecksum(state);
    const snap = Utils.deepClone(state);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(snap)); } catch (_) {}
    saveToIndexedDB('latest', snap);
    notify(event, opts);

    if (!opts.silentCloud && state.settings?.cloudAutoSync && state.settings?.cloudWebhookUrl) {
      clearTimeout(cloudTimer);
      cloudTimer = setTimeout(() => pushCloudBackup(false), 2500);
    }
  }

  async function init() {
    let localData = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) localData = JSON.parse(raw);
    } catch (_) {}
    const idbData = await loadFromIndexedDB('latest');
    const chosen = (idbData && Number(idbData._lastSavedAt || 0) > Number(localData?._lastSavedAt || 0)) ? idbData : localData;

    if (chosen && typeof chosen === 'object') {
      const { db, migrated, report } = Migration.migrateDatabase(chosen);
      state = db;
      if (migrated) {
        createVersionedBackup('نسخة أمان تلقائية قبل/بعد الترقية إلى v3', chosen);
      }
      commit('db:initialized', { silentCloud: true, migrationReport: report });
      return { state, migrated, report };
    }

    state = Schema.createDemoDatabase();
    createVersionedBackup('نسخة البداية (بيانات توضيحية)', state);
    commit('db:initialized', { silentCloud: true });
    return { state, migrated: false, report: [] };
  }

  // Honest Cloud Backup: NEVER claims success blindly on opaque no-cors responses!
  async function pushCloudBackup(manual = false) {
    const url = (state?.settings?.cloudWebhookUrl || '').trim();
    if (!url) return { ok: false, status: 'unconfigured', message: 'لم يتم إدخال رابط Google Apps Script في الإعدادات.' };
    state.settings.lastCloudStatus = 'جارٍ الرفع والتحقق...';
    notify('cloud:status');

    try {
      // Send text/plain to avoid CORS preflight with Google Apps Script Web App while allowing readable JSON response!
      const payload = JSON.stringify({
        action: 'backup',
        checksum: state._checksum || Utils.computeChecksum(state),
        savedAt: state._lastSavedAt || Date.now(),
        data: state
      });
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: payload
      });
      if (!res.ok) {
        state.settings.lastCloudStatus = `فشل الرفع (HTTP ${res.status})`;
        notify('cloud:status');
        return { ok: false, status: 'http_error', message: `رفض الخادم السحابي الطلب (HTTP ${res.status}).` };
      }
      const json = await res.json().catch(() => null);
      if (json && json.ok === true) {
        state.settings.lastCloudSync = Utils.nowReadable();
        state.settings.lastCloudStatus = `متصل ومؤكد (${json.checksum || 'OK'})`;
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
        notify('cloud:status');
        return { ok: true, status: 'verified', message: 'تم رفع النسخة الاحتياطية والتحقق من تأكيد الخادم بنجاح.' };
      }
      state.settings.lastCloudStatus = 'رد الخادم غير مؤكد — حدّث كود Apps Script إلى v3';
      notify('cloud:status');
      return { ok: false, status: 'unverified', message: 'لم يُرجع الخادم تأكيداً صالحاً (JSON ok:true). حدّث كود Google Apps Script إلى v3.' };
    } catch (err) {
      state.settings.lastCloudStatus = 'تعذر الاتصال أو التحقق (CORS/شبكة)';
      notify('cloud:status');
      return { ok: false, status: 'network_or_cors_error', message: 'تعذر التحقق من نجاح الرفع السحابي. تأكد من الاتصال بالإنترنت ونشر كود Apps Script v3 بصلاحية Anyone.' };
    }
  }

  async function pullCloudBackup() {
    const url = (state?.settings?.cloudWebhookUrl || '').trim();
    if (!url) return { ok: false, message: 'أضف رابط Google Apps Script أولاً.' };
    try {
      const sep = url.includes('?') ? '&' : '?';
      const res = await fetch(`${url}${sep}v=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return { ok: false, message: `خطأ من الخادم السحابي: HTTP ${res.status}` };
      const cloud = await res.json();
      const rawData = cloud?.data && Array.isArray(cloud.data.cycles) ? cloud.data : cloud;
      const check = validateBackupPayload(rawData);
      if (!check.ok) return check;
      // Conflict check: warn if local data is newer than cloud!
      const localTs = Number(state?._lastSavedAt || 0);
      const cloudTs = Number(rawData._lastSavedAt || 0);
      return { ok: true, rawData, preview: check, localNewer: localTs > cloudTs, localTs, cloudTs };
    } catch (err) {
      return { ok: false, message: 'تعذر قراءة النسخة السحابية. تأكد من تفعيل doGet ونشر Apps Script v3 بصلاحية Anyone.' };
    }
  }

  ERP.Store = {
    STORAGE_KEY,
    getState: () => state,
    setState: (newDb) => { state = newDb; },
    getUser: () => currentUser,
    setUser: (u) => { currentUser = u; notify('auth:changed'); },
    subscribe,
    notify,
    commit,
    init,
    getBackupsList,
    createVersionedBackup,
    validateBackupPayload,
    restoreFromPayload,
    pushCloudBackup,
    pullCloudBackup
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.Store;
})(typeof window !== 'undefined' ? window : globalThis);
