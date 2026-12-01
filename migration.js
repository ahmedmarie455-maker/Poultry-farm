(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});
  const Utils = ERP.Utils || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const Schema = ERP.Schema || (typeof require !== 'undefined' ? require('./schema.js') : null);

  const LEGACY_PARTNER_TX_MAP = {
    'إيداع رأس مال بالخزنة': 'ADDITIONAL_CAPITAL',
    'دفع مباشر من جيب الشريك': 'DIRECT_EXPENSE_PAYMENT',
    'تأمين مسترد': 'REFUNDABLE_DEPOSIT',
    'مسحوبات شريك': 'PARTNER_WITHDRAWAL'
  };

  function migrateDatabase(raw) {
    if (!raw || typeof raw !== 'object') {
      return { db: Schema.createEmptyDatabase(), migrated: false, report: [] };
    }
    const base = Schema.createEmptyDatabase();
    const report = [];
    const fromVersion = Number(raw.schemaVersion || (raw.partnerTx ? 2 : 1));

    // Preserve every existing top-level key so nothing is silently discarded
    const db = Object.assign({}, base, Utils.deepClone(raw));
    db.settings = Object.assign({}, base.settings, Utils.deepClone(raw.settings || {}));
    db.settings.alertConfig = Object.assign({}, Schema.DEFAULT_ALERT_CONFIG, db.settings.alertConfig || {});
    db.settings.partnerAccountingPolicy = Object.assign({}, base.settings.partnerAccountingPolicy, db.settings.partnerAccountingPolicy || {});
    db.settings.aiConfig = Object.assign({}, base.settings.aiConfig, db.settings.aiConfig || {});
    if (!Array.isArray(db.settings.dashboardWidgets) || !db.settings.dashboardWidgets.length) {
      db.settings.dashboardWidgets = Utils.deepClone(Schema.DEFAULT_WIDGETS);
    }

    // 1. Migrate plaintext managerPin -> managerPinHash
    if (db.settings.managerPin && !db.settings.managerPinHash) {
      db.settings.managerPinHash = Utils.hashSecret(String(db.settings.managerPin), 'migrated_pin_v3');
      delete db.settings.managerPin;
      report.push('تم تحويل رمز الحماية (PIN) إلى تشفير SHA-256 وحذف النص الصريح.');
    }

    // 2. Migrate plaintext user passwords & update section permissions
    if (Array.isArray(db.users) && db.users.length) {
      db.users = db.users.map(u => {
        const nu = Object.assign({}, u);
        if (nu.password && !nu.passwordHash) {
          nu.passwordHash = Utils.hashSecret(String(nu.password), `usr_${nu.id}_v3`);
          delete nu.password;
        }
        if (nu.role === 'مدير البرنامج') {
          nu.permissions = Utils.deepClone(Schema.ROLE_TEMPLATES['مدير البرنامج']);
        } else {
          nu.permissions = Object.assign({ view: true, add: false, edit: false, delete: false, void: false, approve: false, viewFinancials: nu.role !== 'مشرف العنبر', workerMode: false, sections: ['dashboard'] }, nu.permissions || {});
          if (nu.role === 'المحاسب') {
            ['recurring', 'fin_intel', 'statements'].forEach(s => { if (!nu.permissions.sections.includes(s)) nu.permissions.sections.push(s); });
          } else if (nu.role === 'مشرف العنبر') {
            ['checklist', 'weights', 'forecast', 'environment', 'equipment', 'energy', 'biosecurity'].forEach(s => { if (!nu.permissions.sections.includes(s)) nu.permissions.sections.push(s); });
          }
        }
        return nu;
      });
      // Ensure worker role account option exists if user list is small? No—never inject unwanted accounts on existing user DBs.
      if (fromVersion < 3) report.push(`تمت ترقية ${db.users.length} حساب مستخدم إلى تشفير كلمات المرور وصلاحيات v3.`);
    } else {
      db.users = base.users;
    }

    // 3. Migrate Partners: separate ownershipPct & profitSharePct from capital contributions
    db.partners = Array.isArray(db.partners) ? db.partners : [];
    db.partnerTx = Array.isArray(db.partnerTx) ? db.partnerTx : [];
    db.ownershipHistory = Array.isArray(db.ownershipHistory) ? db.ownershipHistory : [];

    const needsPartnerSplit = db.partners.some(p => p.ownershipPct === undefined || p.profitSharePct === undefined);
    if (needsPartnerSplit && db.partners.length) {
      // Calculate legacy ratios once so existing partner agreements are preserved as explicit starting shares
      const manualSum = db.partners.filter(p => p.manualPct !== null && p.manualPct !== undefined && p.manualPct !== '').reduce((s, p) => s + Number(p.manualPct || 0), 0);
      const remPct = Math.max(0, 100 - manualSum);
      const autoPartners = db.partners.filter(p => p.manualPct === null || p.manualPct === undefined || p.manualPct === '');
      const autoEquities = {};
      let totalAutoEq = 0;
      autoPartners.forEach(ap => {
        const txs = db.partnerTx.filter(t => t.partnerId === ap.id && !t.voided);
        const eq = txs.reduce((s, t) => {
          const typ = t.txType || LEGACY_PARTNER_TX_MAP[t.type] || t.type;
          if (['INITIAL_CAPITAL', 'ADDITIONAL_CAPITAL', 'DIRECT_EXPENSE_PAYMENT', 'DIRECT_PURCHASE_PAYMENT'].includes(typ)) return s + Number(t.amount || 0);
          if (['PARTNER_WITHDRAWAL', 'CAPITAL_REPAYMENT'].includes(typ)) return s - Number(t.amount || 0);
          return s;
        }, 0);
        autoEquities[ap.id] = Math.max(0, eq);
        totalAutoEq += autoEquities[ap.id];
      });

      db.partners = db.partners.map(p => {
        const np = Object.assign({}, p);
        let pct = 0;
        if (np.ownershipPct !== undefined && np.ownershipPct !== null) {
          pct = Number(np.ownershipPct);
        } else if (np.manualPct !== null && np.manualPct !== undefined && np.manualPct !== '') {
          pct = Number(np.manualPct);
        } else if (autoPartners.length) {
          pct = totalAutoEq > 0 ? Utils.round((autoEquities[np.id] / totalAutoEq) * remPct, 2) : Utils.round(remPct / autoPartners.length, 2);
        }
        if (np.ownershipPct === undefined) np.ownershipPct = pct;
        if (np.profitSharePct === undefined) np.profitSharePct = pct;
        db.ownershipHistory.push({
          id: Utils.uid('OWN'),
          effectiveDate: Utils.todayISO(),
          partnerId: np.id,
          prevOwnershipPct: pct,
          newOwnershipPct: np.ownershipPct,
          prevProfitSharePct: pct,
          newProfitSharePct: np.profitSharePct,
          reason: 'ترحيل تلقائي من v2: فصل نسبة الملكية والأرباح عن المساهمات الرأسمالية',
          authorizedBy: 'Migration v3'
        });
        return np;
      });
      report.push(`تم فصل نسبة الملكية ونسبة الأرباح عن المساهمات الرأسمالية لعدد ${db.partners.length} شريك دون فقدان السجل.`);
    }

    // 4. Migrate Partner Transactions to canonical txType & repair unlinked purchase/expense references
    let repairedPartnerLinks = 0;
    db.partnerTx = db.partnerTx.map(tx => {
      const ntx = Object.assign({}, tx);
      if (!ntx.txType) {
        if (ntx.notes && ntx.notes.includes('فاتورة شراء')) ntx.txType = 'DIRECT_PURCHASE_PAYMENT';
        else ntx.txType = LEGACY_PARTNER_TX_MAP[ntx.type] || 'ADJUSTMENT';
      }
      if (ntx.voided === undefined) ntx.voided = false;
      if (!ntx.createdAt) ntx.createdAt = (ntx.date || Utils.todayISO()) + 'T00:00:00Z';
      if (!ntx.createdBy) ntx.createdBy = 'Legacy v2';
      // Attempt to link legacy orphaned direct payments back to their purchase or expense
      if (!ntx.linkedRef && (ntx.txType === 'DIRECT_PURCHASE_PAYMENT' || ntx.txType === 'DIRECT_EXPENSE_PAYMENT')) {
        const matchPur = (db.purchases || []).find(p => p.partnerId === ntx.partnerId && p.date === ntx.date && Number(p.paid) === Number(ntx.amount) && (ntx.notes || '').includes(p.id));
        if (matchPur) {
          ntx.linkedRef = matchPur.id;
          ntx.linkedType = 'purchase';
          ntx.txType = 'DIRECT_PURCHASE_PAYMENT';
          repairedPartnerLinks++;
        } else {
          const matchExp = (db.expenses || []).find(ex => ex.partnerId === ntx.partnerId && ex.date === ntx.date && Number(ex.amount) === Number(ntx.amount) && (ntx.notes || '').includes(ex.description || ''));
          if (matchExp) {
            ntx.linkedRef = matchExp.id;
            ntx.linkedType = 'expense';
            ntx.txType = 'DIRECT_EXPENSE_PAYMENT';
            repairedPartnerLinks++;
          }
        }
      }
      return ntx;
    });
    if (repairedPartnerLinks > 0) report.push(`تم إصلاح ربط ${repairedPartnerLinks} حركة دفع مباشر للشركاء بسجلات المشتريات/المصروفات الأصلية.`);

    // 5. Migrate Cycles & Daily Logs (add farmId/shedId, culling/transfers, closedDate, chronological sort)
    db.cycles = (db.cycles || []).map(c => {
      const nc = Object.assign({ farmId: 'FARM-1', shedId: 'SHED-1', closedDate: '', targetEndDate: Utils.addDaysISO(c.startDate || Utils.todayISO(), 35) }, c);
      if (nc.locked && !nc.closedDate) {
        const sortedDates = (nc.logs || []).map(l => l.date).filter(Boolean).sort();
        nc.closedDate = sortedDates[sortedDates.length - 1] || nc.startDate || Utils.todayISO();
      }
      nc.logs = (nc.logs || []).map(l => Object.assign({
        culling: 0, transfersIn: 0, transfersOut: 0, voided: false,
        createdAt: l.createdAt || ((l.date || Utils.todayISO()) + 'T12:00:00Z')
      }, l));
      return nc;
    });

    // 6. Migrate Items (preserve openingQty/openingUnitCost before MWAC replay if missing)
    db.items = (db.items || []).map(it => {
      const nit = Object.assign({ reorderPoint: Number(it.minQty || 10) * 1.5, batchNo: '', supplierId: '' }, it);
      if (nit.openingQty === undefined) {
        // Reconstruct openingQty by reversing existing purchases & cycle logs so current qty is preserved!
        const purIn = (db.purchases || []).filter(p => !p.voided && p.itemId === nit.id).reduce((s, p) => s + Number(p.qty || 0), 0);
        let logOut = 0;
        db.cycles.forEach(c => (c.logs || []).forEach(l => { if (!l.voided && l.feedItemId === nit.id) logOut += Number(l.feedKg || 0); }));
        const adjNet = (db.stockTx || []).filter(st => !st.voided && st.itemId === nit.id && st.type !== 'صرف علف دورة').reduce((s, st) => {
          return s + (String(st.type || '').includes('إضافة') ? Number(st.qty || 0) : -Number(st.qty || 0));
        }, 0);
        const reconstructed = Number(nit.qty || 0) - purIn + logOut - adjNet;
        nit.openingQty = Math.max(0, Utils.round(reconstructed, 3));
        nit.openingUnitCost = Number(nit.unitCost || 0);
      }
      return nit;
    });

    // Ensure voided flags & createdAt on all transaction tables
    ['purchases', 'sales', 'expenses', 'revenues', 'treasuryTx', 'bankTx', 'partyPayments', 'dailyLabor', 'chequesIn', 'chequesOut', 'stockTx'].forEach(key => {
      db[key] = (db[key] || []).map(r => Object.assign({ voided: false, createdAt: r.createdAt || ((r.date || r.dueDate || Utils.todayISO()) + 'T12:00:00Z') }, r));
    });

    // Migrate legacy employee advances/bonuses/deductions into employeeLedger if not yet migrated
    if (fromVersion < 3 && Array.isArray(db.employees)) {
      db.employees.forEach(emp => {
        if (Number(emp.advance || 0) > 0 && !db.employeeLedger.some(x => x.employeeId === emp.id && x.type === 'ADVANCE' && !x.settled)) {
          db.employeeLedger.push({ id: Utils.uid('EML'), date: Utils.todayISO(), createdAt: Utils.nowISO(), employeeId: emp.id, type: 'ADVANCE', amount: Number(emp.advance), accountMethod: 'خزنة', accountId: db.treasuries[0]?.id || '', settled: false, notes: 'رصيد سلفة مرحّل من v2', voided: false });
        }
        if (Number(emp.bonus || 0) > 0 && !db.employeeLedger.some(x => x.employeeId === emp.id && x.type === 'BONUS' && !x.settled)) {
          db.employeeLedger.push({ id: Utils.uid('EML'), date: Utils.todayISO(), createdAt: Utils.nowISO(), employeeId: emp.id, type: 'BONUS', amount: Number(emp.bonus), settled: false, notes: 'مكافأة مرحّلة من v2', voided: false });
        }
        if (Number(emp.deduction || 0) > 0 && !db.employeeLedger.some(x => x.employeeId === emp.id && x.type === 'DEDUCTION' && !x.settled)) {
          db.employeeLedger.push({ id: Utils.uid('EML'), date: Utils.todayISO(), createdAt: Utils.nowISO(), employeeId: emp.id, type: 'DEDUCTION', amount: Number(emp.deduction), settled: false, notes: 'خصم مرحّل من v2', voided: false });
        }
        if (emp.active === undefined) emp.active = true;
      });
    }

    db.schemaVersion = Schema.SCHEMA_VERSION;
    if (fromVersion < Schema.SCHEMA_VERSION) {
      db.migrationHistory = db.migrationHistory || [];
      db.migrationHistory.unshift({
        id: Utils.uid('MIG'),
        fromVersion,
        toVersion: Schema.SCHEMA_VERSION,
        timestamp: Utils.nowReadable(),
        notes: report
      });
    }

    if (ERP.Inventory) ERP.Inventory.recalculateAll(db);
    return { db, migrated: fromVersion < Schema.SCHEMA_VERSION, report };
  }

  ERP.Migration = { migrateDatabase, LEGACY_PARTNER_TX_MAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.Migration;
})(typeof window !== 'undefined' ? window : globalThis);
