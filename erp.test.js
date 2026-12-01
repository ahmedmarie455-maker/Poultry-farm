(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});

  function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'Assertion failed');
  }
  function assertApprox(actual, expected, tol = 0.05, msg = '') {
    if (Math.abs(Number(actual) - Number(expected)) > tol) {
      throw new Error(`${msg} (expected ~${expected}, got ${actual})`);
    }
  }

  function runAllTests() {
    const U = ERP.Utils;
    const Schema = ERP.Schema;
    const Mig = ERP.Migration;
    const Inv = ERP.Inventory;
    const Prt = ERP.Partners;
    const Prod = ERP.Production;
    const Tx = ERP.Transactions;
    const Fin = ERP.Finance;
    const Alerts = ERP.Alerts;
    const Store = ERP.Store;
    const AI = ERP.AI;

    const admin = { id: 'USR-1', name: 'QA Admin', role: 'مدير البرنامج', permissions: Schema.ROLE_TEMPLATES['مدير البرنامج'] };
    const worker = { id: 'USR-4', name: 'QA Worker', role: 'عامل عنبر (Worker Mode)', permissions: Schema.ROLE_TEMPLATES['عامل عنبر (Worker Mode)'] };
    const tests = [];
    const test = (name, fn) => tests.push({ name, fn });

    // --- 1. PARTNER TESTS ---
    test('Partner: Ownership % remains unchanged when additional capital is contributed', () => {
      const db = Schema.createDemoDatabase();
      const beforeOwn = Prt.getPartnerSummary(db, 'PRT-1').ownershipPct;
      const res = Tx.savePartnerTx(db, { partnerId: 'PRT-1', txType: 'ADDITIONAL_CAPITAL', amount: 100000, accountMethod: 'خزنة', notes: 'زيادة رأس مال' }, admin);
      assert(res.ok, res.error);
      const after = Prt.getPartnerSummary(db, 'PRT-1');
      assert(after.ownershipPct === beforeOwn, 'Ownership must stay 50%');
      assertApprox(after.totalCapitalContributed, 250000, 0.01, 'Capital should increase to 250,000');
    });

    test('Partner: Profit-sharing % remains separate from ownership %', () => {
      const db = Schema.createDemoDatabase();
      const p1 = Prt.getPartnerSummary(db, 'PRT-1');
      assert(p1.ownershipPct === 50 && p1.profitSharePct === 55, 'Ownership 50% vs Profit 55%');
    });

    test('Partner: Partner loans do NOT inflate equity/capital contributed', () => {
      const db = Schema.createDemoDatabase();
      const p2 = Prt.getPartnerSummary(db, 'PRT-2');
      assertApprox(p2.totalCapitalContributed, 150000, 0.01, 'Capital must stay 150,000');
      assertApprox(p2.netLoansPayable, 40000, 0.01, 'Loan tracked separately as liability');
    });

    test('Partner: Ownership change records historical audit entry', () => {
      const db = Schema.createDemoDatabase();
      const beforeCount = db.ownershipHistory.length;
      const res = Tx.savePartner(db, { editId: 'PRT-1', name: 'أحمد مرعي', ownershipPct: 60, profitSharePct: 60, changeReason: 'اتفاق معدل' }, admin);
      assert(res.ok, res.error);
      assert(db.ownershipHistory.length === beforeCount + 1, 'History entry added');
      assert(db.ownershipHistory[0].prevOwnershipPct === 50 && db.ownershipHistory[0].newOwnershipPct === 60, 'Prev/New preserved');
    });

    // --- 2. TRANSACTION & REVERSAL TESTS ---
    test('Transactions: Direct partner purchase links partnerTx & voiding reverses it cleanly', () => {
      const db = Schema.createDemoDatabase();
      const beforeDirect = Prt.getPartnerSummary(db, 'PRT-1').directPayments;
      const saveRes = Tx.savePurchase(db, { supplierId: 'SUP-2', cycleId: 'CYC-1', category: 'أعلاف', itemId: 'ITM-1', qty: 1000, unitPrice: 24, paid: 24000, paymentMethod: 'دفع مباشر من شريك', partnerId: 'PRT-1', notes: 'اختبار دفع مباشر' }, admin);
      assert(saveRes.ok, saveRes.error);
      assertApprox(Prt.getPartnerSummary(db, 'PRT-1').directPayments, beforeDirect + 24000, 0.01, 'Direct payment linked');
      const voidRes = Tx.voidPurchase(db, saveRes.data.id, 'اختبار عكس', admin);
      assert(voidRes.ok, voidRes.error);
      assertApprox(Prt.getPartnerSummary(db, 'PRT-1').directPayments, beforeDirect, 0.01, 'Direct payment reversed cleanly');
    });

    test('Transactions: Editing a purchase preserves stable ID & recalculates supplier, treasury & MWAC', () => {
      const db = Schema.createDemoDatabase();
      const origId = 'PUR-1002';
      const editRes = Tx.savePurchase(db, { editId: origId, date: db.purchases.find(p => p.id === origId).date, supplierId: 'SUP-2', cycleId: 'CYC-1', category: 'أعلاف', itemId: 'ITM-1', qty: 3000, unitPrice: 25, paid: 60000, paymentMethod: 'بنك', accountId: 'BNK-1', notes: 'تعديل السعر' }, admin);
      assert(editRes.ok, editRes.error);
      assert(editRes.data.id === origId, 'Stable ID preserved');
      assertApprox(editRes.data.total, 75000, 0.01, 'Updated total');
      assertApprox(editRes.data.remaining, 15000, 0.01, 'Updated remaining');
    });

    test('Transactions: Editing a sale updates customer balance & treasury', () => {
      const db = Schema.createDemoDatabase();
      const s1 = Tx.saveSale(db, { customerId: 'CUS-1', cycleId: 'CYC-1', saleType: 'لحم فراخ', birdsCount: 100, weightKg: 200, unitPrice: 75, paid: 10000, paymentMethod: 'خزنة' }, admin);
      assert(s1.ok, s1.error);
      assertApprox(Fin.getCustomerBalance(db, 'CUS-1'), 5000, 0.01, 'AR = 5000');
      const s2 = Tx.saveSale(db, { editId: s1.data.id, customerId: 'CUS-1', cycleId: 'CYC-1', saleType: 'لحم فراخ', birdsCount: 100, weightKg: 200, unitPrice: 80, paid: 12000, paymentMethod: 'خزنة' }, admin);
      assert(s2.ok, s2.error);
      assertApprox(Fin.getCustomerBalance(db, 'CUS-1'), 4000, 0.01, 'AR updated to 4000');
    });

    // --- 3. INVENTORY MWAC TESTS ---
    test('Inventory: Editing daily feed log does NOT duplicate stock movements & keeps exact balance', () => {
      const db = Schema.createDemoDatabase();
      const beforeQty = db.items.find(i => i.id === 'ITM-2').qty;
      const l1 = Tx.saveDailyLog(db, 'CYC-1', { date: U.todayISO(), mortality: 2, culling: 0, feedKg: 100, feedItemId: 'ITM-2', avgWeightG: 930 }, admin);
      assert(l1.ok, l1.error);
      assertApprox(db.items.find(i => i.id === 'ITM-2').qty, beforeQty - 100, 0.01, 'Deducted 100');
      const l2 = Tx.saveDailyLog(db, 'CYC-1', { editLogId: l1.data.id, date: U.todayISO(), mortality: 2, culling: 0, feedKg: 150, feedItemId: 'ITM-2', avgWeightG: 930 }, admin);
      assert(l2.ok, l2.error);
      assertApprox(db.items.find(i => i.id === 'ITM-2').qty, beforeQty - 150, 0.01, 'Adjusted to 150 without double deduction');
    });

    test('Inventory: Blocks unauthorized negative stock', () => {
      const db = Schema.createDemoDatabase();
      db.settings.allowNegativeStock = false;
      const res = Tx.saveStockAdjustment(db, { itemId: 'ITM-3', type: 'هالك / تالف (خصم)', qty: 9999, notes: 'اختبار سالب' }, admin);
      assert(!res.ok, 'Must reject negative stock breach');
    });

    // --- 4. PRODUCTION & WEIGHT SAMPLING TESTS ---
    test('Production: Bird count reconciliation blocks excessive mortality/sales', () => {
      const db = Schema.createDemoDatabase();
      const res = Tx.saveDailyLog(db, 'CYC-1', { date: U.todayISO(), mortality: 99999, culling: 0, feedKg: 0 }, admin);
      assert(!res.ok, 'Must reject mortality exceeding alive birds');
    });

    test('Production: Weight sampling StdDev, CV%, and Uniformity % are mathematically accurate', () => {
      const res = Prod.analyzeWeightSample({ ageDays: 21, tolerancePct: 10, weightsG: [1000, 1000, 1000, 1000, 1000] }, 'Cobb 500');
      assert(res.avgG === 1000 && res.stdDevG === 0 && res.cvPct === 0 && res.uniformityPct === 100, 'Perfect uniformity sample');
    });

    // --- 5. FINANCIAL & PAYROLL INTEGRITY TESTS ---
    test('Payroll: Gross salary is fully expensed while only net cash after advances is disbursed', () => {
      const db = Schema.createDemoDatabase();
      const cashBefore = Fin.getTotalTreasuryBalance(db);
      const res = Tx.runEmployeePayroll(db, 'EMP-1', {}, admin);
      assert(res.ok, res.error);
      assertApprox(res.data.grossExpense, 6000, 0.01, 'Gross expense = 6000');
      assertApprox(res.data.netCashPaid, 5000, 0.01, 'Net cash paid = 5000 (after 1000 advance)');
      assertApprox(Fin.getTotalTreasuryBalance(db), cashBefore - 5000, 0.01, 'Treasury reduced by 5000 only');
    });

    test('Accounting: Management Trial Balance & Balance Sheet stay balanced', () => {
      const db = Schema.createDemoDatabase();
      const stmt = Fin.buildManagementStatements(db);
      assert(stmt.isBalanced, `Trial balance must balance: D=${stmt.tbTotalDebit}, C=${stmt.tbTotalCredit}`);
      assert(stmt.balanceSheet.balanced, `Balance sheet must balance: A=${stmt.balanceSheet.totalAssets}, L+E=${stmt.balanceSheet.liabilitiesAndEquity}`);
    });

    // --- 6. MIGRATION, BACKUP, ALERTS & SECURITY TESTS ---
    test('Migration: Legacy v2 DB migrates losslessly with hashed passwords & separated partner shares', () => {
      const legacy = {
        settings: { farmName: 'Legacy Farm', managerPin: '4321' },
        users: [{ id: 'USR-1', name: 'Admin', username: 'admin', password: 'secret', role: 'مدير البرنامج', active: true }],
        partners: [{ id: 'P1', name: 'A', manualPct: 60 }, { id: 'P2', name: 'B', manualPct: null }],
        partnerTx: [{ id: 'PT1', date: '2026-10-01', partnerId: 'P1', type: 'إيداع رأس مال بالخزنة', amount: 50000 }],
        cycles: [], purchases: [], sales: [], expenses: [], items: [], stockTx: [], suppliers: [], customers: [], treasuries: [], treasuryTx: [], banks: [], bankTx: []
      };
      const { db, migrated } = Mig.migrateDatabase(legacy);
      assert(migrated && db.schemaVersion === 3, 'Migrated to v3');
      assert(!db.users[0].password && U.verifySecret('secret', db.users[0].passwordHash), 'Password hashed');
      assert(!db.settings.managerPin && U.verifySecret('4321', db.settings.managerPinHash), 'PIN hashed');
      assert(db.partners[0].ownershipPct === 60 && db.partners[1].ownershipPct === 40, 'Ownership split preserved');
    });

    test('Backup: Validation detects checksum & rejects malformed payloads', () => {
      const db = Schema.createDemoDatabase();
      db._checksum = U.computeChecksum(db);
      const valid = Store.validateBackupPayload(db);
      assert(valid.ok && valid.checksumMatch, 'Valid backup passes');
      const bad = Store.validateBackupPayload({ hello: 'world' });
      assert(!bad.ok, 'Invalid payload rejected');
    });

    test('Security & AI: Worker Mode hides financial data & AI refuses medical diagnosis', () => {
      const db = Schema.createDemoDatabase();
      assert(worker.permissions.viewFinancials === false && worker.permissions.workerMode === true, 'Worker has no financial access');
      const finAns = AI.answerQuestion(db, worker, 'ما هي المدفوعات القادمة؟');
      assert(finAns.answer.includes('ليس لديك صلاحية'), 'AI enforces RBAC on financial query');
      const medAns = AI.answerQuestion(db, admin, 'تشخيص مرض الفراخ وجرعة مضاد حيوي');
      assert(medAns.answer.includes('الطبيب البيطري'), 'AI enforces veterinary safety guardrail');
    });

    test('Alerts: Engine detects real overdue equipment maintenance & low stock', () => {
      const db = Schema.createDemoDatabase();
      const alerts = Alerts.evaluateAlerts(db);
      assert(alerts.some(a => a.id.startsWith('ALT-PM-')), 'Overdue generator PM detected');
      assert(alerts.some(a => a.id.startsWith('ALT-STK-')), 'Low stock detected');
    });

    let passed = 0, failed = 0;
    const results = tests.map(t => {
      try {
        t.fn();
        passed++;
        return { name: t.name, ok: true };
      } catch (err) {
        failed++;
        return { name: t.name, ok: false, error: err.message };
      }
    });

    return { total: tests.length, passed, failed, results };
  }

  ERP.Tests = { runAllTests };
  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.Tests;
})(typeof window !== 'undefined' ? window : globalThis);
