(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});
  const Utils = ERP.Utils || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const Inventory = ERP.Inventory || (typeof require !== 'undefined' ? require('./inventory.js') : null);
  const Partners = ERP.Partners || (typeof require !== 'undefined' ? require('./partners.js') : null);
  const Production = ERP.Production || (typeof require !== 'undefined' ? require('./production.js') : null);

  function getTreasuryBalance(db, id) {
    const tr = (db.treasuries || []).find(t => t.id === id);
    if (!tr) return 0;
    const mov = (db.treasuryTx || [])
      .filter(x => !x.voided && x.treasuryId === id)
      .reduce((s, x) => s + (['قبض', 'إيداع', 'تحويل وارد'].includes(x.type) ? Number(x.amount || 0) : -Number(x.amount || 0)), 0);
    return Utils.round(Number(tr.openingBalance || 0) + mov, 2);
  }
  function getTotalTreasuryBalance(db) { return Utils.round((db.treasuries || []).reduce((s, t) => s + getTreasuryBalance(db, t.id), 0), 2); }

  function getBankBalance(db, id) {
    const b = (db.banks || []).find(x => x.id === id);
    if (!b) return 0;
    const mov = (db.bankTx || [])
      .filter(x => !x.voided && x.bankId === id)
      .reduce((s, x) => s + (['إيداع', 'تحويل وارد'].includes(x.type) ? Number(x.amount || 0) : -Number(x.amount || 0)), 0);
    return Utils.round(Number(b.openingBalance || 0) + mov, 2);
  }
  function getTotalBankBalance(db) { return Utils.round((db.banks || []).reduce((s, b) => s + getBankBalance(db, b.id), 0), 2); }

  function getSupplierBalance(db, id) {
    const sup = (db.suppliers || []).find(s => s.id === id);
    if (!sup) return 0;
    const billed = (db.purchases || []).filter(p => !p.voided && p.supplierId === id).reduce((s, p) => s + Number(p.remaining || 0), 0);
    const paid = (db.partyPayments || []).filter(pm => !pm.voided && pm.kind === 'supplier' && pm.partyId === id).reduce((s, pm) => s + Number(pm.amount || 0), 0);
    return Utils.round(Number(sup.openingBalance || 0) + billed - paid, 2);
  }
  function getTotalSuppliersBalance(db) { return Utils.round((db.suppliers || []).reduce((s, x) => s + Math.max(0, getSupplierBalance(db, x.id)), 0), 2); }

  function getCustomerBalance(db, id) {
    const cus = (db.customers || []).find(c => c.id === id);
    if (!cus) return 0;
    const billed = (db.sales || []).filter(s => !s.voided && s.customerId === id).reduce((s, x) => s + Number(x.remaining || 0), 0);
    const rec = (db.partyPayments || []).filter(pm => !pm.voided && pm.kind === 'customer' && pm.partyId === id).reduce((s, pm) => s + Number(pm.amount || 0), 0);
    return Utils.round(Number(cus.openingBalance || 0) + billed - rec, 2);
  }
  function getTotalCustomersBalance(db) { return Utils.round((db.customers || []).reduce((s, x) => s + Math.max(0, getCustomerBalance(db, x.id)), 0), 2); }

  function getPendingChequesTotal(db) {
    const inPending = Utils.round((db.chequesIn || []).filter(c => !c.voided && c.status !== 'تم تحصيله' && c.status !== 'مرتد').reduce((s, c) => s + Number(c.amount || 0), 0), 2);
    const outPending = Utils.round((db.chequesOut || []).filter(c => !c.voided && c.status !== 'تم صرفه' && c.status !== 'مرتد').reduce((s, c) => s + Number(c.amount || 0), 0), 2);
    return { inPending, outPending, total: Utils.round(inPending + outPending, 2) };
  }

  function getTotalsByPeriod(db, period = 'all') {
    const now = new Date();
    const today = Utils.todayISO();
    const inP = (ds) => {
      if (!ds || period === 'all') return true;
      const d = new Date(ds + 'T00:00:00');
      const diff = (now - d) / 86400000;
      if (period === 'daily') return ds === today;
      if (period === 'weekly') return diff >= 0 && diff <= 7;
      if (period === 'monthly') return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
      if (period === 'yearly') return d.getFullYear() === now.getFullYear();
      return true;
    };
    const totalSales = Utils.round((db.sales || []).filter(x => !x.voided && inP(x.date)).reduce((s, x) => s + Number(x.total || 0), 0), 2);
    const totalPurchases = Utils.round((db.purchases || []).filter(x => !x.voided && inP(x.date)).reduce((s, x) => s + Number(x.total || 0), 0), 2);
    const operatingExpenses = Utils.round(
      (db.expenses || []).filter(x => !x.voided && inP(x.date) && !x.isCapex).reduce((s, x) => s + Number(x.amount || 0), 0) +
      (db.dailyLabor || []).filter(x => !x.voided && inP(x.date)).reduce((s, x) => s + Number(x.total || 0), 0),
      2
    );
    const capexExpenses = Utils.round((db.expenses || []).filter(x => !x.voided && inP(x.date) && x.isCapex).reduce((s, x) => s + Number(x.amount || 0), 0), 2);
    const totalOtherRevenues = Utils.round((db.revenues || []).filter(x => !x.voided && inP(x.date)).reduce((s, x) => s + Number(x.amount || 0), 0), 2);
    const estOperationalResult = Utils.round((totalSales + totalOtherRevenues) - (totalPurchases + operatingExpenses), 2);
    return { totalSales, totalPurchases, totalExpenses: operatingExpenses, capexExpenses, totalOtherRevenues, estOperationalResult, netProfit: estOperationalResult };
  }

  // ==================== 1. CASH FLOW FORECAST (7 / 30 / 90 DAYS) ====================
  function getCashFlowForecast(db, horizonDays = 30) {
    const today = Utils.todayISO();
    const endDate = Utils.addDaysISO(today, horizonDays);
    const currentCash = getTotalTreasuryBalance(db);
    const currentBank = getTotalBankBalance(db);
    const openingLiquidity = Utils.round(currentCash + currentBank, 2);

    // CONFIRMED INFLOWS: pending cheques in due within horizon + open customer receivables
    const confirmedChequesIn = Utils.round((db.chequesIn || []).filter(c => !c.voided && c.status === 'معلق' && c.dueDate <= endDate).reduce((s, c) => s + Number(c.amount || 0), 0), 2);
    const confirmedReceivables = getTotalCustomersBalance(db);

    // CONFIRMED OUTFLOWS: pending cheques out + supplier payables + monthly payroll + recurring rules
    const confirmedChequesOut = Utils.round((db.chequesOut || []).filter(c => !c.voided && c.status === 'معلق' && c.dueDate <= endDate).reduce((s, c) => s + Number(c.amount || 0), 0), 2);
    const confirmedPayables = getTotalSuppliersBalance(db);
    const monthsFactor = Math.max(0, Math.round(horizonDays / 30));
    const monthlySalaries = (db.employees || []).filter(e => e.active !== false).reduce((s, e) => s + Number(e.salary || 0), 0);
    const confirmedPayroll = Utils.round(monthlySalaries * (horizonDays >= 20 ? Math.max(1, monthsFactor) : 0), 2);
    const monthlyRecurring = (db.recurringRules || []).filter(r => r.active).reduce((s, r) => s + Number(r.amount || 0), 0);
    const confirmedRecurring = Utils.round(monthlyRecurring * (horizonDays >= 15 ? Math.max(1, monthsFactor) : (horizonDays / 30)), 2);

    // ESTIMATED ITEMS (clearly labeled as estimates!): projected feed purchases & projected cycle sales
    let estimatedFeedPurchases = 0;
    let estimatedHarvestRevenue = 0;
    const activeCycles = (db.cycles || []).filter(c => c.status === 'نشطة' && !c.locked);
    const feedStockKg = (db.items || []).filter(i => i.category === 'أعلاف').reduce((s, i) => s + Math.max(0, Number(i.qty || 0)), 0);
    const avgFeedCost = (() => {
      const fi = (db.items || []).filter(i => i.category === 'أعلاف' && Number(i.unitCost || 0) > 0);
      return fi.length ? fi.reduce((s, i) => s + Number(i.unitCost), 0) / fi.length : 22;
    })();

    let neededFeedKg = 0;
    activeCycles.forEach(c => {
      const fc = Production.forecastCycle(db, c, { harvestAgeDays: 35 });
      if (!fc) return;
      const daysInHorizon = Math.min(horizonDays, fc.remainingDays);
      const feedForHorizon = fc.dailyPlan.slice(0, daysInHorizon).reduce((s, d) => s + d.projectedFeedKg, 0);
      neededFeedKg += feedForHorizon;
      if (fc.remainingDays <= horizonDays && fc.priceScenarios[1]) {
        estimatedHarvestRevenue += fc.priceScenarios[1].revenue;
      }
    });
    const feedDeficitKg = Math.max(0, neededFeedKg - feedStockKg);
    estimatedFeedPurchases = Utils.round(feedDeficitKg * avgFeedCost, 2);
    estimatedHarvestRevenue = Utils.round(estimatedHarvestRevenue, 2);

    const confirmedNetChange = Utils.round((confirmedChequesIn + confirmedReceivables) - (confirmedChequesOut + confirmedPayables + confirmedPayroll + confirmedRecurring), 2);
    const confirmedEndingBalance = Utils.round(openingLiquidity + confirmedNetChange, 2);
    const fullProjectedBalance = Utils.round(confirmedEndingBalance + estimatedHarvestRevenue - estimatedFeedPurchases, 2);

    return {
      horizonDays,
      asOf: today,
      endDate,
      currentCash,
      currentBank,
      openingLiquidity,
      confirmed: {
        chequesIn: confirmedChequesIn,
        receivables: confirmedReceivables,
        chequesOut: confirmedChequesOut,
        payables: confirmedPayables,
        payroll: confirmedPayroll,
        recurring: confirmedRecurring,
        netChange: confirmedNetChange,
        endingBalance: confirmedEndingBalance
      },
      estimated: {
        feedNeedKg: Utils.round(neededFeedKg, 1),
        currentFeedStockKg: Utils.round(feedStockKg, 1),
        feedPurchaseCost: estimatedFeedPurchases,
        harvestRevenue: estimatedHarvestRevenue,
        endingBalance: fullProjectedBalance
      }
    };
  }

  // ==================== 2. BREAK-EVEN CALCULATOR ====================
  function calculateBreakEven(params) {
    const birdsPlaced = Math.max(1, Number(params.birdsPlaced || 5000));
    const mortalityPct = Math.min(99, Math.max(0, Number(params.mortalityPct || 5)));
    const finalBirds = Math.round(birdsPlaced * (1 - mortalityPct / 100));
    const avgWeightKg = Math.max(0.1, Number(params.avgWeightKg || 2.1));
    const totalLiveKg = Utils.round(finalBirds * avgWeightKg, 1);

    const chickPrice = Number(params.chickPrice || 32);
    const fcr = Math.max(0.5, Number(params.fcr || 1.55));
    const feedPricePerKg = Number(params.feedPricePerKg || 22);
    const feedKgTotal = Utils.round(totalLiveKg * fcr, 1);

    const chickCost = Utils.round(birdsPlaced * chickPrice, 2);
    const feedCost = Utils.round(feedKgTotal * feedPricePerKg, 2);
    const medCost = Number(params.medCost || 0);
    const elecFuelCost = Number(params.elecFuelCost || 0);
    const laborCost = Number(params.laborCost || 0);
    const rentAndFixed = Number(params.rentAndFixed || 0);
    const otherOpex = Number(params.otherOpex || 0);

    const variableCosts = Utils.round(chickCost + feedCost + medCost, 2);
    const fixedCosts = Utils.round(elecFuelCost + laborCost + rentAndFixed + otherOpex, 2);
    const totalCost = Utils.round(variableCosts + fixedCosts, 2);

    const sellingPricePerKg = Number(params.sellingPricePerKg || 76);
    const revenue = Utils.round(totalLiveKg * sellingPricePerKg, 2);
    const estimatedResult = Utils.round(revenue - totalCost, 2);

    const costPerKg = totalLiveKg > 0 ? Utils.round(totalCost / totalLiveKg, 2) : 0;
    const varCostPerKg = totalLiveKg > 0 ? Utils.round(variableCosts / totalLiveKg, 2) : 0;
    const contributionMarginPerKg = Utils.round(sellingPricePerKg - varCostPerKg, 2);
    const grossMarginPct = revenue > 0 ? Utils.round(((revenue - variableCosts) / revenue) * 100, 2) : 0;

    // Break-even metrics
    const breakEvenPricePerKg = costPerKg;
    const breakEvenSalesKg = contributionMarginPerKg > 0 ? Utils.round(fixedCosts / contributionMarginPerKg, 1) : 0;
    const breakEvenAvgWeightKg = (finalBirds > 0 && sellingPricePerKg > 0) ? Utils.round(totalCost / (finalBirds * sellingPricePerKg), 3) : 0;
    const workingCapitalRequired = totalCost;

    return {
      birdsPlaced, mortalityPct, finalBirds, avgWeightKg, totalLiveKg, feedKgTotal,
      chickCost, feedCost, medCost, elecFuelCost, laborCost, rentAndFixed, otherOpex,
      variableCosts, fixedCosts, totalCost, revenue, estimatedResult,
      costPerKg, varCostPerKg, contributionMarginPerKg, grossMarginPct,
      breakEvenPricePerKg, breakEvenSalesKg, breakEvenAvgWeightKg, workingCapitalRequired
    };
  }

  // ==================== 3. MANAGEMENT FINANCIAL STATEMENTS (DOUBLE-ENTRY PROJECTION) ====================
  function buildManagementStatements(db) {
    const journal = [];
    let jSeq = 1;
    const pushEntry = (date, ref, desc, lines) => {
      journal.push({
        entryNo: `JRN-${String(jSeq++).padStart(4, '0')}`,
        date: date || Utils.todayISO(),
        ref,
        description: desc,
        lines // [{ account, accountType, debit, credit }]
      });
    };

    // 1. Opening Balances
    const openCash = (db.treasuries || []).reduce((s, t) => s + Number(t.openingBalance || 0), 0);
    const openBank = (db.banks || []).reduce((s, b) => s + Number(b.openingBalance || 0), 0);
    const openStock = (db.items || []).reduce((s, i) => s + (Number(i.openingQty || 0) * Number(i.openingUnitCost || 0)), 0);
    const openFA = (db.fixedAssets || []).reduce((s, a) => s + Number(a.cost || 0), 0);
    const openAR = (db.customers || []).reduce((s, c) => s + Number(c.openingBalance || 0), 0);
    const openAP = (db.suppliers || []).reduce((s, sup) => s + Number(sup.openingBalance || 0), 0);
    const openEquity = Utils.round(openCash + openBank + openStock + openFA + openAR - openAP, 2);

    const openLines = [];
    if (openCash) openLines.push({ account: 'النقدية بالخزنة', accountType: 'Asset', debit: openCash, credit: 0 });
    if (openBank) openLines.push({ account: 'النقدية بالبنوك', accountType: 'Asset', debit: openBank, credit: 0 });
    if (openStock) openLines.push({ account: 'المخزون (أعلاف وأدوية)', accountType: 'Asset', debit: Utils.round(openStock, 2), credit: 0 });
    if (openFA) openLines.push({ account: 'الأصول الثابتة والمعدات', accountType: 'Asset', debit: openFA, credit: 0 });
    if (openAR) openLines.push({ account: 'ذمم العملاء (مدينون)', accountType: 'Asset', debit: openAR, credit: 0 });
    if (openAP) openLines.push({ account: 'ذمم الموردين (دائنون)', accountType: 'Liability', debit: 0, credit: openAP });
    if (openEquity > 0) openLines.push({ account: 'أرصدة افتتاحية وحقوق ملكية', accountType: 'Equity', debit: 0, credit: openEquity });
    else if (openEquity < 0) openLines.push({ account: 'أرصدة افتتاحية وحقوق ملكية', accountType: 'Equity', debit: Math.abs(openEquity), credit: 0 });
    if (openLines.length) pushEntry('افتتاحي', 'OPEN', 'القيد الافتتاحي للأصول والالتزامات', openLines);

    // 2. Partner Transactions (non-linked to prevent double-counting direct purchase/expense entries)
    (db.partnerTx || []).filter(t => !t.voided && !t.linkedRef).forEach(t => {
      const cashAcc = t.accountMethod === 'بنك' ? 'النقدية بالبنوك' : 'النقدية بالخزنة';
      const amt = Number(t.amount || 0);
      if (t.txType === 'INITIAL_CAPITAL' || t.txType === 'ADDITIONAL_CAPITAL') {
        pushEntry(t.date, t.id, `رأس مال شريك: ${t.notes || ''}`, [
          { account: cashAcc, accountType: 'Asset', debit: amt, credit: 0 },
          { account: 'رأس مال الشركاء', accountType: 'Equity', debit: 0, credit: amt }
        ]);
      } else if (t.txType === 'PARTNER_LOAN') {
        pushEntry(t.date, t.id, `قرض شريك: ${t.notes || ''}`, [
          { account: cashAcc, accountType: 'Asset', debit: amt, credit: 0 },
          { account: 'قروض الشركاء (التزام)', accountType: 'Liability', debit: 0, credit: amt }
        ]);
      } else if (t.txType === 'LOAN_REPAYMENT') {
        pushEntry(t.date, t.id, `سداد قرض شريك`, [
          { account: 'قروض الشركاء (التزام)', accountType: 'Liability', debit: amt, credit: 0 },
          { account: cashAcc, accountType: 'Asset', debit: 0, credit: amt }
        ]);
      } else if (t.txType === 'REFUNDABLE_DEPOSIT') {
        pushEntry(t.date, t.id, `تأمين مسترد: ${t.notes || ''}`, [
          { account: 'تأمينات مستردة لدى الغير', accountType: 'Asset', debit: amt, credit: 0 },
          { account: 'تأمينات مستردة للشركاء (التزام)', accountType: 'Liability', debit: 0, credit: amt }
        ]);
      } else if (t.txType === 'PARTNER_WITHDRAWAL' || t.txType === 'PROFIT_DISTRIBUTION') {
        pushEntry(t.date, t.id, `مسحوبات/توزيعات شريك`, [
          { account: 'مسحوبات وتوزيعات الشركاء', accountType: 'Equity', debit: amt, credit: 0 },
          { account: cashAcc, accountType: 'Asset', debit: 0, credit: amt }
        ]);
      } else if (t.txType === 'CAPITAL_REPAYMENT') {
        pushEntry(t.date, t.id, `رد رأس مال شريك`, [
          { account: 'رأس مال الشركاء', accountType: 'Equity', debit: amt, credit: 0 },
          { account: cashAcc, accountType: 'Asset', debit: 0, credit: amt }
        ]);
      }
    });

    // 3. Purchases
    (db.purchases || []).filter(p => !p.voided).forEach(p => {
      const debitAcc = p.itemId ? 'المخزون (أعلاف وأدوية)' : 'تكلفة مشتريات مباشرة (كتاكيت/تشغيل)';
      const debitType = p.itemId ? 'Asset' : 'Expense';
      const lines = [{ account: debitAcc, accountType: debitType, debit: Number(p.total || 0), credit: 0 }];
      if (Number(p.paid || 0) > 0) {
        const payAcc = p.paymentMethod === 'بنك' ? 'النقدية بالبنوك' : (p.paymentMethod === 'دفع مباشر من شريك' ? 'جاري الشركاء الدائن (مدفوعات مباشرة)' : 'النقدية بالخزنة');
        const payType = p.paymentMethod === 'دفع مباشر من شريك' ? 'Liability' : 'Asset';
        lines.push({ account: payAcc, accountType: payType, debit: 0, credit: Number(p.paid) });
      }
      if (Number(p.remaining || 0) > 0) {
        lines.push({ account: 'ذمم الموردين (دائنون)', accountType: 'Liability', debit: 0, credit: Number(p.remaining) });
      }
      pushEntry(p.date, p.id, `فاتورة شراء ${p.id} (${p.category})`, lines);
    });

    // 4. Consumed Stock Cost (COGS from MWAC replay!)
    (db.items || []).forEach(it => {
      const sim = Inventory.simulateItem(db, it.id);
      if (!sim || sim.totalConsumedCost <= 0) return;
      pushEntry(Utils.todayISO(), `COGS-${it.code}`, `تكلفة المخزون المنصرف (${it.name}) بالمتوسط المرجح`, [
        { account: 'تكلفة الأعلاف والأدوية المستهلكة (COGS)', accountType: 'Expense', debit: sim.totalConsumedCost, credit: 0 },
        { account: 'المخزون (أعلاف وأدوية)', accountType: 'Asset', debit: 0, credit: sim.totalConsumedCost }
      ]);
    });

    // 5. Sales
    (db.sales || []).filter(s => !s.voided).forEach(s => {
      const lines = [];
      if (Number(s.paid || 0) > 0) {
        lines.push({ account: s.paymentMethod === 'بنك' ? 'النقدية بالبنوك' : 'النقدية بالخزنة', accountType: 'Asset', debit: Number(s.paid), credit: 0 });
      }
      if (Number(s.remaining || 0) > 0) {
        lines.push({ account: 'ذمم العملاء (مدينون)', accountType: 'Asset', debit: Number(s.remaining), credit: 0 });
      }
      lines.push({ account: 'إيرادات المبيعات (لحم / سبلة)', accountType: 'Revenue', debit: 0, credit: Number(s.total || 0) });
      pushEntry(s.date, s.id, `فاتورة بيع ${s.id} (${s.saleType})`, lines);
    });

    // 6. Expenses & Daily Labor
    (db.expenses || []).filter(e => !e.voided).forEach(e => {
      const debitAcc = e.isCapex ? 'الأصول الثابتة والمعدات' : `مصروفات تشغيلية (${e.category})`;
      const debitType = e.isCapex ? 'Asset' : 'Expense';
      const creditAcc = e.paymentMethod === 'بنك' ? 'النقدية بالبنوك' : (e.paymentMethod === 'دفع مباشر من شريك' ? 'جاري الشركاء الدائن (مدفوعات مباشرة)' : 'النقدية بالخزنة');
      const creditType = e.paymentMethod === 'دفع مباشر من شريك' ? 'Liability' : 'Asset';
      const netCash = e.payrollMeta ? Number(e.payrollMeta.netCashPaid || 0) : Number(e.amount || 0);
      const advSettled = e.payrollMeta ? Number(e.payrollMeta.advancesSettled || 0) : 0;
      const lines = [{ account: debitAcc, accountType: debitType, debit: Number(e.amount || 0), credit: 0 }];
      if (netCash > 0) lines.push({ account: creditAcc, accountType: creditType, debit: 0, credit: netCash });
      if (advSettled > 0) lines.push({ account: 'سلف الموظفين (أصل متداول)', accountType: 'Asset', debit: 0, credit: advSettled });
      pushEntry(e.date, e.id, e.description || e.category, lines);
    });

    (db.dailyLabor || []).filter(l => !l.voided).forEach(l => {
      pushEntry(l.date, l.id, `عمالة يومية: ${l.workerName}`, [
        { account: 'مصروفات تشغيلية (رواتب وعمالة)', accountType: 'Expense', debit: Number(l.total || 0), credit: 0 },
        { account: l.paymentMethod === 'بنك' ? 'النقدية بالبنوك' : 'النقدية بالخزنة', accountType: 'Asset', debit: 0, credit: Number(l.total || 0) }
      ]);
    });

    // 7. Employee Advances (Asset until settled in payroll)
    (db.employeeLedger || []).filter(x => !x.voided && x.type === 'ADVANCE').forEach(x => {
      pushEntry(x.date, x.id, `سلفة موظف`, [
        { account: 'سلف الموظفين (أصل متداول)', accountType: 'Asset', debit: Number(x.amount || 0), credit: 0 },
        { account: x.accountMethod === 'بنك' ? 'النقدية بالبنوك' : 'النقدية بالخزنة', accountType: 'Asset', debit: 0, credit: Number(x.amount || 0) }
      ]);
    });

    // 8. Other Revenues
    (db.revenues || []).filter(r => !r.voided).forEach(r => {
      pushEntry(r.date, r.id, r.name || 'إيراد آخر', [
        { account: r.paymentMethod === 'بنك' ? 'النقدية بالبنوك' : 'النقدية بالخزنة', accountType: 'Asset', debit: Number(r.amount || 0), credit: 0 },
        { account: 'إيرادات تشغيلية أخرى', accountType: 'Revenue', debit: 0, credit: Number(r.amount || 0) }
      ]);
    });

    // 9. Party Payments
    (db.partyPayments || []).filter(pm => !pm.voided).forEach(pm => {
      const cashAcc = pm.method === 'بنك' || pm.method === 'شيك بنكي' ? 'النقدية بالبنوك' : 'النقدية بالخزنة';
      if (pm.kind === 'supplier') {
        pushEntry(pm.date, pm.id, 'سداد دفعة لمورد', [
          { account: 'ذمم الموردين (دائنون)', accountType: 'Liability', debit: Number(pm.amount || 0), credit: 0 },
          { account: cashAcc, accountType: 'Asset', debit: 0, credit: Number(pm.amount || 0) }
        ]);
      } else {
        pushEntry(pm.date, pm.id, 'تحصيل دفعة من عميل', [
          { account: cashAcc, accountType: 'Asset', debit: Number(pm.amount || 0), credit: 0 },
          { account: 'ذمم العملاء (مدينون)', accountType: 'Asset', debit: 0, credit: Number(pm.amount || 0) }
        ]);
      }
    });

    // 10. Fixed Asset Straight-Line Depreciation (Accrual)
    let totalDepreciation = 0;
    (db.fixedAssets || []).filter(a => a.status !== 'مستبعد').forEach(a => {
      const monthsElapsed = Math.max(0, Math.floor(Utils.diffDays(a.purchaseDate || Utils.todayISO(), Utils.todayISO()) / 30));
      const depreciable = Math.max(0, Number(a.cost || 0) - Number(a.salvageValue || 0));
      const life = Math.max(1, Number(a.usefulLifeMonths || 60));
      const accDep = Utils.round(Math.min(depreciable, (depreciable / life) * monthsElapsed), 2);
      totalDepreciation += accDep;
    });
    if (totalDepreciation > 0) {
      pushEntry(Utils.todayISO(), 'DEP-ACC', 'إهلاك الأصول الثابتة التقديري (قسط ثابت)', [
        { account: 'مصروف إهلاك الأصول الثابتة', accountType: 'Expense', debit: Utils.round(totalDepreciation, 2), credit: 0 },
        { account: 'مجمع إهلاك الأصول الثابتة', accountType: 'ContraAsset', debit: 0, credit: Utils.round(totalDepreciation, 2) }
      ]);
    }

    // Aggregate General Ledger & Trial Balance
    const ledgerMap = {};
    journal.forEach(j => {
      j.lines.forEach(l => {
        if (!ledgerMap[l.account]) {
          ledgerMap[l.account] = { account: l.account, accountType: l.accountType, debit: 0, credit: 0, entries: [] };
        }
        ledgerMap[l.account].debit = Utils.round(ledgerMap[l.account].debit + Number(l.debit || 0), 2);
        ledgerMap[l.account].credit = Utils.round(ledgerMap[l.account].credit + Number(l.credit || 0), 2);
        ledgerMap[l.account].entries.push({ entryNo: j.entryNo, date: j.date, ref: j.ref, description: j.description, debit: l.debit, credit: l.credit });
      });
    });

    const trialBalance = Object.values(ledgerMap).map(acc => {
      const net = Utils.round(acc.debit - acc.credit, 2);
      return {
        ...acc,
        debitBalance: net > 0 ? net : 0,
        creditBalance: net < 0 ? Math.abs(net) : 0
      };
    });

    const tbTotalDebit = Utils.round(trialBalance.reduce((s, r) => s + r.debit, 0), 2);
    const tbTotalCredit = Utils.round(trialBalance.reduce((s, r) => s + r.credit, 0), 2);

    // Income Statement (Management Basis)
    const revenues = trialBalance.filter(r => r.accountType === 'Revenue');
    const expenses = trialBalance.filter(r => r.accountType === 'Expense');
    const totalRev = Utils.round(revenues.reduce((s, r) => s + (r.credit - r.debit), 0), 2);
    const totalExp = Utils.round(expenses.reduce((s, r) => s + (r.debit - r.credit), 0), 2);
    const netIncome = Utils.round(totalRev - totalExp, 2);

    // Balance Sheet (Management Basis)
    const assets = trialBalance.filter(r => r.accountType === 'Asset' || r.accountType === 'ContraAsset');
    const liabilities = trialBalance.filter(r => r.accountType === 'Liability');
    const equity = trialBalance.filter(r => r.accountType === 'Equity');

    const totalAssets = Utils.round(assets.reduce((s, r) => s + (r.debit - r.credit), 0), 2);
    const totalLiabilities = Utils.round(liabilities.reduce((s, r) => s + (r.credit - r.debit), 0), 2);
    const totalBaseEquity = Utils.round(equity.reduce((s, r) => s + (r.credit - r.debit), 0), 2);
    const totalEquityWithIncome = Utils.round(totalBaseEquity + netIncome, 2);

    return {
      disclaimer: 'قوائم محاسبية إدارية (Management Statements) مشتقة من سجل العمليات وتكلفة المخزون المرجحة — لا تُعد قوائم مالية مدققة قانونياً دون مراجعة محاسب قانوني.',
      journal,
      trialBalance,
      tbTotalDebit,
      tbTotalCredit,
      isBalanced: Math.abs(tbTotalDebit - tbTotalCredit) < 0.05,
      incomeStatement: { revenues, expenses, totalRev, totalExp, netIncome },
      balanceSheet: {
        assets, liabilities, equity,
        totalAssets, totalLiabilities, totalBaseEquity, currentPeriodIncome: netIncome,
        totalEquity: totalEquityWithIncome,
        liabilitiesAndEquity: Utils.round(totalLiabilities + totalEquityWithIncome, 2),
        balanced: Math.abs(totalAssets - (totalLiabilities + totalEquityWithIncome)) < 0.1
      }
    };
  }

  ERP.Finance = {
    getTreasuryBalance, getTotalTreasuryBalance,
    getBankBalance, getTotalBankBalance,
    getSupplierBalance, getTotalSuppliersBalance,
    getCustomerBalance, getTotalCustomersBalance,
    getPendingChequesTotal, getTotalsByPeriod,
    getCashFlowForecast, calculateBreakEven,
    buildManagementStatements
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.Finance;
})(typeof window !== 'undefined' ? window : globalThis);
