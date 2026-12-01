(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});
  const Utils = ERP.Utils || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const Schema = ERP.Schema || (typeof require !== 'undefined' ? require('./schema.js') : null);
  const Production = ERP.Production || (typeof require !== 'undefined' ? require('./production.js') : null);
  const Finance = ERP.Finance || (typeof require !== 'undefined' ? require('./finance.js') : null);
  const Partners = ERP.Partners || (typeof require !== 'undefined' ? require('./partners.js') : null);

  function evaluateAlerts(db) {
    const cfg = Object.assign({}, Schema.DEFAULT_ALERT_CONFIG, db.settings?.alertConfig || {});
    const states = db.alertStates || {};
    const today = Utils.todayISO();
    const rawAlerts = [];

    const push = (id, severity, category, title, reason, targetSection, refId = '') => {
      const st = states[id] || { status: 'open' };
      rawAlerts.push({ id, severity, category, title, reason, targetSection, refId, status: st.status || 'open', updatedAt: st.at || '', updatedBy: st.by || '' });
    };

    // 1. Active Cycle Mortality, Weight Deviation, Missing Today Log, Upcoming Vaccines
    (db.cycles || []).filter(c => c.status === 'نشطة' && !c.locked).forEach(c => {
      const s = Production.getCycleStats(db, c);
      if (s.mortPct >= cfg.cumMortPctThreshold) {
        push(`ALT-MORT-CUM-${c.id}`, 'critical', 'الإنتاج', `نسبة نافق تراكمي مرتفعة: ${c.name}`, `وصل النافق التراكمي إلى ${Utils.fmtNum(s.mortPct, 2)}% (الحد المضبوط: ${cfg.cumMortPctThreshold}%).`, 'cycles', c.id);
      }
      const logs = Production.getSortedActiveLogs(c);
      const lastLog = logs[logs.length - 1];
      if (lastLog && s.alive > 0) {
        const dayMortPct = ((Number(lastLog.mortality || 0) + Number(lastLog.culling || 0)) / Math.max(1, s.alive)) * 100;
        if (dayMortPct >= cfg.dailyMortPctThreshold) {
          push(`ALT-MORT-DAY-${c.id}-${lastLog.date}`, 'critical', 'الإنتاج', `نافق يومي غير معتاد (${lastLog.date})`, `تم تسجيل ${lastLog.mortality} نافق (${Utils.fmtNum(dayMortPct, 2)}% يومي مقابل حد ${cfg.dailyMortPctThreshold}%).`, 'cycles', lastLog.id);
        }
      }
      if (!logs.some(l => l.date === today)) {
        push(`ALT-MISSLOG-${c.id}-${today}`, 'warning', 'الإنتاج', `يومية اليوم غير مسجلة: ${c.name}`, `لم يتم تسجيل قراءة النافق والعلف لتاريخ اليوم (${today}).`, 'cycles', c.id);
      }
      if (s.ageDays >= 7 && s.weightVariancePct <= -Math.abs(cfg.weightDeviationPct)) {
        push(`ALT-WT-${c.id}`, 'warning', 'الإنتاج', `تراجع متوسط الوزن عن القياسي: ${c.name}`, `الوزن الفعلي ${s.avgWeightG} جم مقابل المستهدف ${s.targetWeightG} جم (${s.weightVariancePct}%).`, 'weights', c.id);
      }
      (c.vaccines || []).filter(v => !v.done && Math.abs(Number(v.day) - s.ageDays) <= 1).forEach(v => {
        push(`ALT-VAC-${c.id}-${v.id || v.day}`, 'warning', 'التحصينات', `موعد تحصين مستحق: ${v.name}`, `دورة ${c.name} — عمر اليوم ${s.ageDays} وموعد التحصين يوم ${v.day}.`, 'cycles', c.id);
      });
      if (!s.reconciliationValid) {
        push(`ALT-RECON-${c.id}`, 'critical', 'سلامة البيانات', `عدم تطابق عدد الطيور: ${c.name}`, 'إجمالي النافق والفرز والمباع يتجاوز عدد الطيور المسكنة.', 'cycles', c.id);
      }
    });

    // 2. Low Feed & Inventory Stock + Expiry Alerts
    (db.items || []).forEach(it => {
      if (Number(it.qty || 0) <= Number(it.minQty || 0)) {
        push(`ALT-STK-${it.id}`, it.category === 'أعلاف' ? 'critical' : 'warning', 'المخزون', `انخفاض مخزون: ${it.name}`, `الرصيد الحالي ${Utils.fmtNum(it.qty, 1)} ${it.unit} أقل من الحد الأدنى (${it.minQty}).`, 'warehouses', it.id);
      }
      if (it.expiryDate && Utils.diffDays(today, it.expiryDate) <= 30) {
        push(`ALT-EXP-${it.id}`, 'warning', 'المخزون', `قرب انتهاء صلاحية: ${it.name}`, `تاريخ الصلاحية ${it.expiryDate} (متبقي ${Utils.diffDays(today, it.expiryDate)} يوماً).`, 'warehouses', it.id);
      }
    });

    // 3. Overdue Supplier Payables & Customer Receivables
    (db.purchases || []).filter(p => !p.voided && Number(p.remaining || 0) > 0 && p.dueDate && p.dueDate < today).forEach(p => {
      const sup = db.suppliers.find(s => s.id === p.supplierId)?.name || 'مورد';
      push(`ALT-AP-${p.id}`, 'warning', 'المالية', `دفعة مورد مستحقة: ${sup}`, `فاتورة ${p.id} متبقي عليها ${Utils.fmtMoney(p.remaining)} وتاريخ استحقاقها ${p.dueDate}.`, 'suppliers', p.id);
    });
    (db.customers || []).forEach(cus => {
      const bal = Finance.getCustomerBalance(db, cus.id);
      if (bal > 0) {
        push(`ALT-AR-${cus.id}`, 'info', 'المالية', `رصيد تحصيل لدى عميل: ${cus.name}`, `رصيد مستحق التحصيل بقيمة ${Utils.fmtMoney(bal)}.`, 'customers', cus.id);
      }
    });

    // 4. Low Treasury / Liquidity Alert
    const availCash = Finance.getTotalTreasuryBalance(db) + Finance.getTotalBankBalance(db);
    if (availCash < cfg.lowTreasuryThreshold) {
      push('ALT-CASH-LOW', 'critical', 'السيولة', 'انخفاض السيولة المتاحة بالخزنة والبنوك', `الرصيد الإجمالي المتاح ${Utils.fmtMoney(availCash)} أقل من حد الأمان (${Utils.fmtMoney(cfg.lowTreasuryThreshold)}).`, 'treasury');
    }

    // 5. Equipment Preventive Maintenance Due
    (db.equipment || []).forEach(eq => {
      if (eq.nextServiceDate && eq.nextServiceDate <= today) {
        push(`ALT-PM-${eq.id}`, 'warning', 'الصيانة', `صيانة وقائية مستحقة: ${eq.name}`, `تاريخ الصيانة المجدول ${eq.nextServiceDate} (الموقع: ${eq.location || '-'}).`, 'equipment', eq.id);
      }
    });

    // 6. Environmental Threshold Breach (Latest reading per shed)
    const latestEnv = (db.envLogs || []).slice().sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))[0];
    if (latestEnv) {
      if (Number(latestEnv.ammoniaPpm || 0) > cfg.ammoniaMaxPpm) {
        push(`ALT-NH3-${latestEnv.id}`, 'critical', 'البيئة', 'ارتفاع تركيز الأمونيا بالعنبر', `القراءة ${latestEnv.ammoniaPpm} ppm تتجاوز الحد الآمن (${cfg.ammoniaMaxPpm} ppm).`, 'environment', latestEnv.id);
      }
      if (Number(latestEnv.co2Ppm || 0) > cfg.co2MaxPpm) {
        push(`ALT-CO2-${latestEnv.id}`, 'warning', 'البيئة', 'ارتفاع ثاني أكسيد الكربون بالعنبر', `القراءة ${latestEnv.co2Ppm} ppm تتجاوز الحد (${cfg.co2MaxPpm} ppm).`, 'environment', latestEnv.id);
      }
    }

    // 7. Partner Ownership Sum Integrity Check
    const ownCheck = Partners.validateOwnershipTotals(db.partners, !!db.settings?.partnerAccountingPolicy?.allowUnallocatedOwnership);
    if (!ownCheck.ownershipValid) {
      push('ALT-OWN-SUM', 'critical', 'سلامة البيانات', 'مجموع نسب ملكية الشركاء لا يساوي 100%', `المجموع الحالي ${ownCheck.ownershipSum}%. راجع إعدادات الشركاء.`, 'partners');
    }

    // 8. Pending Worker Submissions
    const pendingWorkers = (db.pendingSubmissions || []).filter(p => p.status === 'pending');
    if (pendingWorkers.length) {
      push('ALT-WRK-PEND', 'info', 'اعتمادات العمال', `${pendingWorkers.length} إدخال عامل بانتظار المراجعة`, 'يوجد سجلات مرفوعة من وضع العامل تحتاج اعتماد المدير.', 'users');
    }

    const sevOrder = { critical: 0, warning: 1, info: 2 };
    return rawAlerts.sort((a, b) => (sevOrder[a.severity] ?? 9) - (sevOrder[b.severity] ?? 9));
  }

  ERP.Alerts = { evaluateAlerts };
  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.Alerts;
})(typeof window !== 'undefined' ? window : globalThis);
