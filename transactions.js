(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});
  const Utils = ERP.Utils || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const Inventory = ERP.Inventory || (typeof require !== 'undefined' ? require('./inventory.js') : null);
  const Partners = ERP.Partners || (typeof require !== 'undefined' ? require('./partners.js') : null);
  const Production = ERP.Production || (typeof require !== 'undefined' ? require('./production.js') : null);

  function addAudit(db, user, action, details, refId = '') {
    db.auditLogs = db.auditLogs || [];
    db.auditLogs.unshift({
      id: Utils.uid('AUD'),
      user: user?.name || 'System',
      userId: user?.id || 'SYS',
      action,
      details,
      refId,
      timestamp: Utils.nowReadable()
    });
    if (db.auditLogs.length > 1000) db.auditLogs.length = 1000;
  }

  function purgeLinkedCashAndPartnerEffects(db, refId, refType) {
    // Hard-remove derived child rows during edit rebuild (parent keeps stable ID and audit log preserves history)
    db.treasuryTx = (db.treasuryTx || []).filter(x => !(x.ref === refId && (!x.refType || x.refType === refType)));
    db.bankTx = (db.bankTx || []).filter(x => !(x.ref === refId && (!x.refType || x.refType === refType)));
    db.partnerTx = (db.partnerTx || []).filter(x => !(x.linkedRef === refId && x.linkedType === refType));
  }

  function voidLinkedCashAndPartnerEffects(db, refId, refType, reason, user) {
    const stamp = Utils.nowReadable();
    (db.treasuryTx || []).forEach(x => {
      if (x.ref === refId && (!x.refType || x.refType === refType)) {
        x.voided = true; x.voidReason = reason; x.voidedAt = stamp; x.voidedBy = user?.name || 'System';
      }
    });
    (db.bankTx || []).forEach(x => {
      if (x.ref === refId && (!x.refType || x.refType === refType)) {
        x.voided = true; x.voidReason = reason; x.voidedAt = stamp; x.voidedBy = user?.name || 'System';
      }
    });
    (db.partnerTx || []).forEach(x => {
      if (x.linkedRef === refId && x.linkedType === refType) {
        x.voided = true; x.voidReason = reason; x.voidedAt = stamp; x.voidedBy = user?.name || 'System';
      }
    });
  }

  function atomicRun(liveDb, mutator) {
    const candidate = Utils.deepClone(liveDb);
    const res = mutator(candidate);
    if (!res || res.ok === false) {
      return { ok: false, error: res?.error || 'فشل تنفيذ العملية' };
    }
    // Commit atomically into liveDb object reference
    Object.keys(liveDb).forEach(k => delete liveDb[k]);
    Object.assign(liveDb, candidate);
    return { ok: true, data: res.data, warnings: res.warnings || [] };
  }

  // ==================== 1. PURCHASES ====================
  function savePurchase(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const isEdit = !!payload.editId;
      const qty = Number(payload.qty || 0);
      const unitPrice = Number(payload.unitPrice || 0);
      const total = Utils.round(qty * unitPrice, 2);
      const paid = Utils.round(Number(payload.paid || 0), 2);
      if (qty <= 0 || unitPrice < 0) return { ok: false, error: 'الكمية يجب أن تكون أكبر من صفر والسعر غير سالب.' };
      if (paid < 0 || paid > total + 0.01) return { ok: false, error: 'المبلغ المدفوع لا يمكن أن يتجاوز إجمالي الفاتورة.' };

      const id = isEdit ? payload.editId : (payload.id?.trim() || ('PUR-' + (db.settings.nextPurchaseNum || 1001)));
      if (!isEdit && db.purchases.some(p => p.id === id)) return { ok: false, error: `رقم الفاتورة ${id} مستخدم بالفعل.` };

      const paymentMethod = payload.paymentMethod || 'خزنة';
      if (paid > 0 && paymentMethod === 'دفع مباشر من شريك' && !payload.partnerId) {
        return { ok: false, error: 'يجب اختيار الشريك عند الدفع المباشر من جيب الشريك.' };
      }

      const oldPur = isEdit ? db.purchases.find(p => p.id === id) : null;
      const oldItemId = oldPur?.itemId || '';
      const remaining = Utils.round(Math.max(0, total - paid), 2);
      const accountId = payload.accountId || (paymentMethod === 'خزنة' ? db.treasuries[0]?.id : (paymentMethod === 'بنك' ? db.banks[0]?.id : ''));

      const record = {
        id,
        date: payload.date || Utils.todayISO(),
        dueDate: payload.dueDate || payload.date || Utils.todayISO(),
        createdAt: oldPur?.createdAt || Utils.nowISO(),
        updatedAt: Utils.nowISO(),
        supplierId: payload.supplierId || '',
        cycleId: payload.cycleId || '',
        category: payload.category || 'أعلاف',
        itemId: payload.itemId || '',
        qty,
        unitPrice,
        total,
        paid,
        remaining,
        paymentMethod,
        accountId,
        partnerId: paymentMethod === 'دفع مباشر من شريك' ? (payload.partnerId || '') : '',
        receiptPhoto: payload.receiptPhoto !== undefined ? payload.receiptPhoto : (oldPur?.receiptPhoto || ''),
        notes: (payload.notes || '').trim(),
        createdBy: oldPur?.createdBy || user?.name || 'System',
        voided: false
      };

      if (isEdit) {
        purgeLinkedCashAndPartnerEffects(db, id, 'purchase');
        const idx = db.purchases.findIndex(p => p.id === id);
        if (idx >= 0) db.purchases[idx] = record;
      } else {
        db.purchases.unshift(record);
        db.settings.nextPurchaseNum = (db.settings.nextPurchaseNum || 1001) + 1;
      }

      // Generate atomic financial & partner side-effects
      const supName = db.suppliers.find(s => s.id === record.supplierId)?.name || 'مورد';
      if (paid > 0) {
        if (paymentMethod === 'خزنة' && accountId) {
          db.treasuryTx.unshift({ id: Utils.uid('TTX'), date: record.date, createdAt: record.createdAt, treasuryId: accountId, type: 'صرف', amount: paid, party: supName, ref: id, refType: 'purchase', notes: `سداد فاتورة شراء ${id} (${record.category})`, voided: false });
        } else if (paymentMethod === 'بنك' && accountId) {
          db.bankTx.unshift({ id: Utils.uid('BTX'), date: record.date, createdAt: record.createdAt, bankId: accountId, type: 'سحب', amount: paid, party: supName, ref: id, refType: 'purchase', notes: `سداد فاتورة شراء ${id} (${record.category})`, voided: false });
        } else if (paymentMethod === 'دفع مباشر من شريك' && record.partnerId) {
          db.partnerTx.unshift({
            id: Utils.uid('PTX'), date: record.date, createdAt: record.createdAt,
            partnerId: record.partnerId, txType: 'DIRECT_PURCHASE_PAYMENT', amount: paid,
            accountMethod: 'مباشر', accountId: '', cycleId: record.cycleId,
            linkedRef: id, linkedType: 'purchase',
            notes: `دفع مباشر لفاتورة شراء ${id} (${supName} - ${record.category})`,
            createdBy: user?.name || 'System', voided: false
          });
        }
      }

      // Recalculate & validate MWAC inventory for old and new items
      const affectedItems = [...new Set([oldItemId, record.itemId].filter(Boolean))];
      for (const itemId of affectedItems) {
        const chk = Inventory.validateStockAfterMutation(db, itemId);
        if (!chk.ok) return { ok: false, error: chk.error };
        Inventory.recalculateItem(db, itemId);
      }

      addAudit(db, user, isEdit ? 'تعديل فاتورة شراء' : 'إضافة فاتورة شراء', `${id} — ${supName} (${Utils.fmtMoney(total)})`, id);
      return { ok: true, data: record };
    });
  }

  function voidPurchase(liveDb, id, reason, user) {
    return atomicRun(liveDb, (db) => {
      const p = db.purchases.find(x => x.id === id);
      if (!p || p.voided) return { ok: false, error: 'الفاتورة غير موجودة أو ملغاة مسبقاً.' };
      p.voided = true;
      p.voidReason = reason || 'إلغاء / عكس قيد';
      p.voidedAt = Utils.nowReadable();
      p.voidedBy = user?.name || 'System';

      voidLinkedCashAndPartnerEffects(db, id, 'purchase', p.voidReason, user);

      if (p.itemId) {
        const chk = Inventory.validateStockAfterMutation(db, p.itemId);
        if (!chk.ok) return { ok: false, error: chk.error };
        Inventory.recalculateItem(db, p.itemId);
      }

      addAudit(db, user, 'إلغاء/عكس فاتورة شراء', `${id} — السبب: ${p.voidReason}`, id);
      return { ok: true, data: p };
    });
  }

  // ==================== 2. SALES ====================
  function saveSale(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const isEdit = !!payload.editId;
      const weightKg = Number(payload.weightKg || 0);
      const unitPrice = Number(payload.unitPrice || 0);
      const birdsCount = Number(payload.birdsCount || 0);
      const total = Utils.round(weightKg * unitPrice, 2);
      const paid = Utils.round(Number(payload.paid || 0), 2);
      if (weightKg <= 0 || unitPrice < 0) return { ok: false, error: 'الوزن يجب أن يكون أكبر من صفر.' };
      if (paid < 0 || paid > total + 0.01) return { ok: false, error: 'المبلغ المحصل لا يمكن أن يتجاوز الإجمالي.' };

      const id = isEdit ? payload.editId : (payload.id?.trim() || ('SAL-' + (db.settings.nextSaleNum || 2001)));
      if (!isEdit && db.sales.some(s => s.id === id)) return { ok: false, error: `رقم فاتورة البيع ${id} مستخدم بالفعل.` };

      const oldSale = isEdit ? db.sales.find(s => s.id === id) : null;
      const paymentMethod = payload.paymentMethod || 'خزنة';
      const accountId = payload.accountId || (paymentMethod === 'خزنة' ? db.treasuries[0]?.id : (paymentMethod === 'بنك' ? db.banks[0]?.id : ''));

      const record = {
        id,
        date: payload.date || Utils.todayISO(),
        dueDate: payload.dueDate || payload.date || Utils.todayISO(),
        createdAt: oldSale?.createdAt || Utils.nowISO(),
        updatedAt: Utils.nowISO(),
        customerId: payload.customerId || '',
        cycleId: payload.cycleId || '',
        saleType: payload.saleType || 'لحم فراخ',
        birdsCount,
        weightKg,
        unitPrice,
        total,
        paid,
        remaining: Utils.round(Math.max(0, total - paid), 2),
        paymentMethod,
        accountId,
        notes: (payload.notes || '').trim(),
        createdBy: oldSale?.createdBy || user?.name || 'System',
        voided: false
      };

      if (isEdit) {
        purgeLinkedCashAndPartnerEffects(db, id, 'sale');
        const idx = db.sales.findIndex(s => s.id === id);
        if (idx >= 0) db.sales[idx] = record;
      } else {
        db.sales.unshift(record);
        db.settings.nextSaleNum = (db.settings.nextSaleNum || 2001) + 1;
      }

      // Validate bird count reconciliation on affected cycles
      const cyclesToCheck = [...new Set([oldSale?.cycleId, record.cycleId].filter(Boolean))];
      for (const cid of cyclesToCheck) {
        const cyc = db.cycles.find(x => x.id === cid);
        if (cyc && !Production.reconcileBirdCounts(db, cyc).valid) {
          return { ok: false, error: `عدد الطيور المباعة يتجاوز العدد الحي المتاح في دورة "${cyc.name}".` };
        }
      }

      const cusName = db.customers.find(c => c.id === record.customerId)?.name || 'عميل';
      if (paid > 0) {
        if (paymentMethod === 'خزنة' && accountId) {
          db.treasuryTx.unshift({ id: Utils.uid('TTX'), date: record.date, createdAt: record.createdAt, treasuryId: accountId, type: 'قبض', amount: paid, party: cusName, ref: id, refType: 'sale', notes: `تحصيل بيع ${id} (${record.saleType})`, voided: false });
        } else if (paymentMethod === 'بنك' && accountId) {
          db.bankTx.unshift({ id: Utils.uid('BTX'), date: record.date, createdAt: record.createdAt, bankId: accountId, type: 'إيداع', amount: paid, party: cusName, ref: id, refType: 'sale', notes: `تحصيل بيع ${id} (${record.saleType})`, voided: false });
        }
      }

      addAudit(db, user, isEdit ? 'تعديل فاتورة بيع' : 'إضافة فاتورة بيع', `${id} — ${cusName} (${Utils.fmtMoney(total)})`, id);
      return { ok: true, data: record };
    });
  }

  function voidSale(liveDb, id, reason, user) {
    return atomicRun(liveDb, (db) => {
      const s = db.sales.find(x => x.id === id);
      if (!s || s.voided) return { ok: false, error: 'فاتورة البيع غير موجودة أو ملغاة مسبقاً.' };
      s.voided = true;
      s.voidReason = reason || 'إلغاء / عكس قيد';
      s.voidedAt = Utils.nowReadable();
      s.voidedBy = user?.name || 'System';
      voidLinkedCashAndPartnerEffects(db, id, 'sale', s.voidReason, user);
      addAudit(db, user, 'إلغاء/عكس فاتورة بيع', `${id} — السبب: ${s.voidReason}`, id);
      return { ok: true, data: s };
    });
  }

  // ==================== 3. EXPENSES ====================
  function saveExpense(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const isEdit = !!payload.editId;
      const amount = Utils.round(Number(payload.amount || 0), 2);
      if (amount <= 0) return { ok: false, error: 'مبلغ المصروف يجب أن يكون أكبر من صفر.' };
      const paymentMethod = payload.paymentMethod || 'خزنة';
      if (paymentMethod === 'دفع مباشر من شريك' && !payload.partnerId) {
        return { ok: false, error: 'يجب اختيار الشريك عند الدفع المباشر.' };
      }

      const id = isEdit ? payload.editId : Utils.uid('EXP');
      const oldExp = isEdit ? db.expenses.find(e => e.id === id) : null;
      const accountId = payload.accountId || (paymentMethod === 'خزنة' ? db.treasuries[0]?.id : (paymentMethod === 'بنك' ? db.banks[0]?.id : ''));

      const record = {
        id,
        date: payload.date || Utils.todayISO(),
        createdAt: oldExp?.createdAt || Utils.nowISO(),
        updatedAt: Utils.nowISO(),
        cycleId: payload.cycleId || '',
        category: payload.category || 'مصروفات أخرى',
        description: (payload.description || '').trim(),
        amount,
        isCapex: !!payload.isCapex,
        party: (payload.party || payload.category || '').trim(),
        paymentMethod,
        accountId,
        partnerId: paymentMethod === 'دفع مباشر من شريك' ? (payload.partnerId || '') : '',
        receiptPhoto: payload.receiptPhoto !== undefined ? payload.receiptPhoto : (oldExp?.receiptPhoto || ''),
        createdBy: oldExp?.createdBy || user?.name || 'System',
        voided: false
      };

      if (isEdit) {
        purgeLinkedCashAndPartnerEffects(db, id, 'expense');
        const idx = db.expenses.findIndex(e => e.id === id);
        if (idx >= 0) db.expenses[idx] = record;
      } else {
        db.expenses.unshift(record);
      }

      if (paymentMethod === 'خزنة' && accountId) {
        db.treasuryTx.unshift({ id: Utils.uid('TTX'), date: record.date, createdAt: record.createdAt, treasuryId: accountId, type: 'صرف', amount, party: record.category, ref: id, refType: 'expense', notes: record.description, voided: false });
      } else if (paymentMethod === 'بنك' && accountId) {
        db.bankTx.unshift({ id: Utils.uid('BTX'), date: record.date, createdAt: record.createdAt, bankId: accountId, type: 'سحب', amount, party: record.category, ref: id, refType: 'expense', notes: record.description, voided: false });
      } else if (paymentMethod === 'دفع مباشر من شريك' && record.partnerId) {
        db.partnerTx.unshift({
          id: Utils.uid('PTX'), date: record.date, createdAt: record.createdAt,
          partnerId: record.partnerId, txType: 'DIRECT_EXPENSE_PAYMENT', amount,
          accountMethod: 'مباشر', accountId: '', cycleId: record.cycleId,
          linkedRef: id, linkedType: 'expense',
          notes: `مصروف مباشر: ${record.description} (${record.category})`,
          createdBy: user?.name || 'System', voided: false
        });
      }

      addAudit(db, user, isEdit ? 'تعديل مصروف' : 'تسجيل مصروف', `${record.description} (${Utils.fmtMoney(amount)})`, id);
      return { ok: true, data: record };
    });
  }

  function voidExpense(liveDb, id, reason, user) {
    return atomicRun(liveDb, (db) => {
      const ex = db.expenses.find(x => x.id === id);
      if (!ex || ex.voided) return { ok: false, error: 'المصروف غير موجود أو ملغى مسبقاً.' };
      ex.voided = true;
      ex.voidReason = reason || 'إلغاء / عكس قيد';
      ex.voidedAt = Utils.nowReadable();
      ex.voidedBy = user?.name || 'System';
      voidLinkedCashAndPartnerEffects(db, id, 'expense', ex.voidReason, user);
      addAudit(db, user, 'إلغاء/عكس مصروف', `${ex.description} (${Utils.fmtMoney(ex.amount)})`, id);
      return { ok: true, data: ex };
    });
  }

  // ==================== 4. REVENUES ====================
  function saveRevenue(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const isEdit = !!payload.editId;
      const amount = Utils.round(Number(payload.amount || 0), 2);
      if (amount <= 0) return { ok: false, error: 'مبلغ الإيراد يجب أن يكون أكبر من صفر.' };
      const id = isEdit ? payload.editId : Utils.uid('REV');
      const old = isEdit ? db.revenues.find(r => r.id === id) : null;
      const paymentMethod = payload.paymentMethod || 'خزنة';
      const accountId = payload.accountId || (paymentMethod === 'خزنة' ? db.treasuries[0]?.id : db.banks[0]?.id || '');

      const record = {
        id, date: payload.date || Utils.todayISO(), createdAt: old?.createdAt || Utils.nowISO(),
        name: (payload.name || '').trim(), category: payload.category || 'إيرادات أخرى',
        cycleId: payload.cycleId || '', amount, paymentMethod, accountId,
        notes: (payload.notes || '').trim(), createdBy: old?.createdBy || user?.name || 'System', voided: false
      };

      if (isEdit) {
        purgeLinkedCashAndPartnerEffects(db, id, 'revenue');
        const idx = db.revenues.findIndex(r => r.id === id);
        if (idx >= 0) db.revenues[idx] = record;
      } else {
        db.revenues.unshift(record);
      }

      if (paymentMethod === 'خزنة' && accountId) {
        db.treasuryTx.unshift({ id: Utils.uid('TTX'), date: record.date, createdAt: record.createdAt, treasuryId: accountId, type: 'قبض', amount, party: record.category, ref: id, refType: 'revenue', notes: record.name, voided: false });
      } else if (paymentMethod === 'بنك' && accountId) {
        db.bankTx.unshift({ id: Utils.uid('BTX'), date: record.date, createdAt: record.createdAt, bankId: accountId, type: 'إيداع', amount, party: record.category, ref: id, refType: 'revenue', notes: record.name, voided: false });
      }

      addAudit(db, user, isEdit ? 'تعديل إيراد' : 'تسجيل إيراد', `${record.name} (${Utils.fmtMoney(amount)})`, id);
      return { ok: true, data: record };
    });
  }

  function voidRevenue(liveDb, id, reason, user) {
    return atomicRun(liveDb, (db) => {
      const r = db.revenues.find(x => x.id === id);
      if (!r || r.voided) return { ok: false, error: 'الإيراد غير موجود أو ملغى.' };
      r.voided = true; r.voidReason = reason || 'إلغاء قيد'; r.voidedAt = Utils.nowReadable(); r.voidedBy = user?.name || 'System';
      voidLinkedCashAndPartnerEffects(db, id, 'revenue', r.voidReason, user);
      addAudit(db, user, 'إلغاء إيراد', `${r.name} (${Utils.fmtMoney(r.amount)})`, id);
      return { ok: true, data: r };
    });
  }

  // ==================== 5. PARTNERS & OWNERSHIP HISTORY ====================
  function savePartner(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const isEdit = !!payload.editId;
      const name = (payload.name || '').trim();
      if (!name) return { ok: false, error: 'اسم الشريك مطلوب.' };
      const ownershipPct = Utils.round(Number(payload.ownershipPct || 0), 2);
      const profitSharePct = Utils.round(Number(payload.profitSharePct ?? ownershipPct), 2);
      if (ownershipPct < 0 || ownershipPct > 100 || profitSharePct < 0 || profitSharePct > 100) {
        return { ok: false, error: 'النسب يجب أن تكون بين 0% و 100%.' };
      }

      if (isEdit) {
        const p = db.partners.find(x => x.id === payload.editId);
        if (!p) return { ok: false, error: 'الشريك غير موجود.' };
        const prevOwn = Number(p.ownershipPct || 0);
        const prevProf = Number(p.profitSharePct ?? prevOwn);
        p.name = name;
        p.phone = (payload.phone || '').trim();
        p.notes = (payload.notes || '').trim();
        p.ownershipPct = ownershipPct;
        p.profitSharePct = profitSharePct;
        if (prevOwn !== ownershipPct || prevProf !== profitSharePct) {
          db.ownershipHistory = db.ownershipHistory || [];
          db.ownershipHistory.unshift({
            id: Utils.uid('OWN'),
            effectiveDate: payload.effectiveDate || Utils.todayISO(),
            partnerId: p.id,
            prevOwnershipPct: prevOwn,
            newOwnershipPct: ownershipPct,
            prevProfitSharePct: prevProf,
            newProfitSharePct: profitSharePct,
            reason: (payload.changeReason || 'تحديث اتفاق الشراكة').trim(),
            authorizedBy: user?.name || 'System',
            timestamp: Utils.nowReadable()
          });
        }
        addAudit(db, user, 'تعديل شريك / نسب ملكية', `${name}: ملكية ${ownershipPct}%، أرباح ${profitSharePct}%`, p.id);
        return { ok: true, data: p };
      } else {
        const id = Utils.uid('PRT');
        const rec = { id, name, phone: (payload.phone || '').trim(), notes: (payload.notes || '').trim(), ownershipPct, profitSharePct };
        db.partners.push(rec);
        db.ownershipHistory = db.ownershipHistory || [];
        db.ownershipHistory.unshift({
          id: Utils.uid('OWN'),
          effectiveDate: payload.effectiveDate || Utils.todayISO(),
          partnerId: id,
          prevOwnershipPct: 0, newOwnershipPct: ownershipPct,
          prevProfitSharePct: 0, newProfitSharePct: profitSharePct,
          reason: (payload.changeReason || 'انضمام شريك جديد').trim(),
          authorizedBy: user?.name || 'System',
          timestamp: Utils.nowReadable()
        });
        addAudit(db, user, 'إضافة شريك', `${name}: ملكية ${ownershipPct}%، أرباح ${profitSharePct}%`, id);
        return { ok: true, data: rec };
      }
    });
  }

  function deletePartner(liveDb, partnerId, user) {
    return atomicRun(liveDb, (db) => {
      const hasTx = (db.partnerTx || []).some(t => t.partnerId === partnerId && !t.voided);
      if (hasTx) return { ok: false, error: 'لا يمكن حذف شريك لديه حركات مالية نشطة. قم بإلغاء الحركات أولاً أو أرشفة الشريك.' };
      const p = db.partners.find(x => x.id === partnerId);
      db.partners = db.partners.filter(x => x.id !== partnerId);
      addAudit(db, user, 'حذف شريك', p?.name || partnerId, partnerId);
      return { ok: true };
    });
  }

  function savePartnerTx(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const isEdit = !!payload.editId;
      const amount = Utils.round(Math.abs(Number(payload.amount || 0)), 2);
      if (amount <= 0) return { ok: false, error: 'المبلغ يجب أن يكون أكبر من صفر.' };
      const prt = db.partners.find(p => p.id === payload.partnerId);
      if (!prt) return { ok: false, error: 'يجب اختيار الشريك.' };
      const txType = payload.txType || 'ADDITIONAL_CAPITAL';
      const meta = Partners.PARTNER_TX_TYPES[txType];
      if (!meta) return { ok: false, error: 'نوع حركة الشريك غير صالح.' };

      const id = isEdit ? payload.editId : Utils.uid('PTX');
      const old = isEdit ? db.partnerTx.find(t => t.id === id) : null;
      if (old && old.linkedRef) {
        return { ok: false, error: `هذه الحركة مرتبطة تلقائياً بسجل (${old.linkedRef}). عدّل السجل الأصلي للحفاظ على تطابق الحسابات.` };
      }

      const accountMethod = meta.affectsCash === 'NONE' ? 'مباشر' : (payload.accountMethod || 'خزنة');
      const accountId = accountMethod === 'مباشر' ? '' : (payload.accountId || (accountMethod === 'خزنة' ? db.treasuries[0]?.id : db.banks[0]?.id || ''));

      const record = {
        id,
        date: payload.date || Utils.todayISO(),
        createdAt: old?.createdAt || Utils.nowISO(),
        updatedAt: Utils.nowISO(),
        partnerId: prt.id,
        txType,
        direction: payload.direction || (meta.side === 'DEBIT' ? 'DEBIT' : 'CREDIT'),
        amount,
        accountMethod,
        accountId,
        cycleId: payload.cycleId || '',
        linkedRef: old?.linkedRef || '',
        linkedType: old?.linkedType || '',
        notes: (payload.notes || '').trim(),
        createdBy: old?.createdBy || user?.name || 'System',
        voided: false
      };

      if (isEdit) {
        purgeLinkedCashAndPartnerEffects(db, id, 'partnerTx');
        const idx = db.partnerTx.findIndex(t => t.id === id);
        if (idx >= 0) db.partnerTx[idx] = record;
      } else {
        db.partnerTx.unshift(record);
      }

      // Cash side-effects (Ownership % is NEVER modified!)
      const isIn = meta.affectsCash === 'IN' || (meta.affectsCash === 'OPTIONAL' && accountMethod !== 'مباشر');
      const isOut = meta.affectsCash === 'OUT';
      if ((isIn || isOut) && accountMethod !== 'مباشر' && accountId) {
        if (accountMethod === 'خزنة') {
          db.treasuryTx.unshift({ id: Utils.uid('TTX'), date: record.date, createdAt: record.createdAt, treasuryId: accountId, type: isIn ? 'قبض' : 'صرف', amount, party: prt.name, ref: id, refType: 'partnerTx', notes: `${meta.label}: ${record.notes}`, voided: false });
        } else if (accountMethod === 'بنك') {
          db.bankTx.unshift({ id: Utils.uid('BTX'), date: record.date, createdAt: record.createdAt, bankId: accountId, type: isIn ? 'إيداع' : 'سحب', amount, party: prt.name, ref: id, refType: 'partnerTx', notes: `${meta.label}: ${record.notes}`, voided: false });
        }
      }

      addAudit(db, user, isEdit ? 'تعديل حركة شريك' : 'تسجيل حركة شريك', `${prt.name} — ${meta.label} (${Utils.fmtMoney(amount)})`, id);
      return { ok: true, data: record };
    });
  }

  function voidPartnerTx(liveDb, id, reason, user) {
    return atomicRun(liveDb, (db) => {
      const tx = db.partnerTx.find(x => x.id === id);
      if (!tx || tx.voided) return { ok: false, error: 'الحركة غير موجودة أو ملغاة مسبقاً.' };
      if (tx.linkedRef) {
        return { ok: false, error: `هذه الحركة مرتبطة بسجل (${tx.linkedRef}). قم بإلغاء السجل الأصلي لعكس جميع الآثار معاً.` };
      }
      tx.voided = true; tx.voidReason = reason || 'إلغاء قيد'; tx.voidedAt = Utils.nowReadable(); tx.voidedBy = user?.name || 'System';
      voidLinkedCashAndPartnerEffects(db, id, 'partnerTx', tx.voidReason, user);
      addAudit(db, user, 'إلغاء حركة شريك', `${id} (${Utils.fmtMoney(tx.amount)})`, id);
      return { ok: true, data: tx };
    });
  }

  // ==================== 6. DAILY PRODUCTION LOGS ====================
  function saveDailyLog(liveDb, cycleId, payload, user) {
    return atomicRun(liveDb, (db) => {
      const c = db.cycles.find(x => x.id === cycleId);
      if (!c) return { ok: false, error: 'الدورة غير موجودة.' };
      if (c.locked) return { ok: false, error: 'الدورة مقفلة ولا يمكن تعديل يومياتها.' };

      const isEdit = !!payload.editLogId;
      const id = isEdit ? payload.editLogId : Utils.uid('LOG');
      const old = isEdit ? c.logs.find(l => l.id === id) : null;
      const oldFeedItemId = old?.feedItemId || '';

      const record = {
        id,
        date: payload.date || Utils.todayISO(),
        createdAt: old?.createdAt || Utils.nowISO(),
        updatedAt: Utils.nowISO(),
        mortality: Math.max(0, Number(payload.mortality || 0)),
        culling: Math.max(0, Number(payload.culling || 0)),
        transfersIn: Math.max(0, Number(payload.transfersIn || 0)),
        transfersOut: Math.max(0, Number(payload.transfersOut || 0)),
        feedKg: Math.max(0, Number(payload.feedKg || 0)),
        waterLiters: Math.max(0, Number(payload.waterLiters || 0)),
        avgWeightG: Math.max(0, Number(payload.avgWeightG || 0)),
        tempC: payload.tempC !== '' && payload.tempC !== undefined ? Number(payload.tempC) : '',
        humidityPct: payload.humidityPct !== '' && payload.humidityPct !== undefined ? Number(payload.humidityPct) : '',
        feedItemId: payload.feedItemId || '',
        medicine: (payload.medicine || '').trim(),
        notes: (payload.notes || '').trim(),
        photo: payload.photo !== undefined ? payload.photo : (old?.photo || ''),
        createdBy: old?.createdBy || user?.name || 'System',
        voided: false
      };

      if (isEdit) {
        const idx = c.logs.findIndex(l => l.id === id);
        if (idx >= 0) c.logs[idx] = record;
      } else {
        c.logs.push(record);
      }

      // Enforce bird count reconciliation!
      const recon = Production.reconcileBirdCounts(db, c);
      if (!recon.valid) {
        return { ok: false, error: 'خطأ في تسوية عدد الطيور: إجمالي النافق والفرز والمباع يتجاوز عدد الطيور المسكنة.' };
      }

      // Recalculate & validate MWAC feed inventory (NO duplicate stockTx rows created!)
      const affectedItems = [...new Set([oldFeedItemId, record.feedItemId].filter(Boolean))];
      for (const itemId of affectedItems) {
        const chk = Inventory.validateStockAfterMutation(db, itemId);
        if (!chk.ok) return { ok: false, error: chk.error };
        Inventory.recalculateItem(db, itemId);
      }

      addAudit(db, user, isEdit ? 'تعديل يومية عنبر' : 'تسجيل يومية عنبر', `${c.name} (${record.date}): نافق ${record.mortality}، فرز ${record.culling}، علف ${record.feedKg} كجم`, id);
      return { ok: true, data: record };
    });
  }

  function voidDailyLog(liveDb, cycleId, logId, reason, user) {
    return atomicRun(liveDb, (db) => {
      const c = db.cycles.find(x => x.id === cycleId);
      if (!c || c.locked) return { ok: false, error: 'الدورة غير موجودة أو مقفلة.' };
      const l = c.logs.find(x => x.id === logId);
      if (!l || l.voided) return { ok: false, error: 'اليومية غير موجودة أو ملغاة.' };
      l.voided = true; l.voidReason = reason || 'إلغاء يومية'; l.voidedAt = Utils.nowReadable(); l.voidedBy = user?.name || 'System';
      if (l.feedItemId) Inventory.recalculateItem(db, l.feedItemId);
      addAudit(db, user, 'إلغاء يومية عنبر', `${c.name} (${l.date})`, logId);
      return { ok: true, data: l };
    });
  }

  // ==================== 7. STOCK ADJUSTMENTS ====================
  function saveStockAdjustment(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const isEdit = !!payload.editId;
      const it = db.items.find(i => i.id === payload.itemId);
      if (!it) return { ok: false, error: 'الصنف غير موجود.' };
      const qty = Math.abs(Number(payload.qty || 0));
      if (qty <= 0) return { ok: false, error: 'الكمية يجب أن تكون أكبر من صفر.' };

      const id = isEdit ? payload.editId : Utils.uid('STX');
      const old = isEdit ? db.stockTx.find(x => x.id === id) : null;
      const type = payload.type || 'تسوية جرد بالنقص';
      const direction = payload.direction || (type.includes('إضافة') || type.includes('زيادة') ? 'IN' : 'OUT');

      const record = {
        id, date: payload.date || Utils.todayISO(), createdAt: old?.createdAt || Utils.nowISO(),
        itemId: it.id, type, direction, qty,
        unitCost: payload.unitCost !== '' && payload.unitCost !== undefined ? Number(payload.unitCost) : null,
        cycleId: payload.cycleId || '',
        notes: (payload.notes || '').trim(),
        source: 'manual_adjustment',
        createdBy: old?.createdBy || user?.name || 'System',
        voided: false
      };

      if (isEdit) {
        const idx = db.stockTx.findIndex(x => x.id === id);
        if (idx >= 0) db.stockTx[idx] = record;
      } else {
        db.stockTx.unshift(record);
      }

      const chk = Inventory.validateStockAfterMutation(db, it.id);
      if (!chk.ok) return { ok: false, error: chk.error };
      Inventory.recalculateItem(db, it.id);

      addAudit(db, user, isEdit ? 'تعديل حركة مخزن' : 'تسوية مخزون', `${it.name}: ${type} (${qty} ${it.unit})`, id);
      return { ok: true, data: record };
    });
  }

  function voidStockAdjustment(liveDb, id, reason, user) {
    return atomicRun(liveDb, (db) => {
      const st = db.stockTx.find(x => x.id === id);
      if (!st || st.voided) return { ok: false, error: 'الحركة غير موجودة أو ملغاة.' };
      st.voided = true; st.voidReason = reason || 'إلغاء تسوية'; st.voidedAt = Utils.nowReadable(); st.voidedBy = user?.name || 'System';
      const chk = Inventory.validateStockAfterMutation(db, st.itemId);
      if (!chk.ok) return { ok: false, error: chk.error };
      Inventory.recalculateItem(db, st.itemId);
      addAudit(db, user, 'إلغاء حركة مخزن', `${id}`, id);
      return { ok: true, data: st };
    });
  }

  // ==================== 8. PARTY PAYMENTS (SUPPLIERS / CUSTOMERS) ====================
  function savePartyPayment(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const isEdit = !!payload.editId;
      const amount = Utils.round(Number(payload.amount || 0), 2);
      if (amount <= 0) return { ok: false, error: 'مبلغ الدفعة يجب أن يكون أكبر من صفر.' };
      const isSup = payload.kind === 'supplier';
      const party = (isSup ? db.suppliers : db.customers).find(x => x.id === payload.partyId);
      if (!party) return { ok: false, error: 'الطرف غير موجود.' };

      const id = isEdit ? payload.editId : Utils.uid('PAY');
      const old = isEdit ? db.partyPayments.find(x => x.id === id) : null;
      const method = payload.method || 'خزنة';
      const accountId = payload.accountId || (method === 'خزنة' ? db.treasuries[0]?.id : db.banks[0]?.id || '');

      const record = {
        id, kind: payload.kind, partyId: party.id,
        date: payload.date || Utils.todayISO(), createdAt: old?.createdAt || Utils.nowISO(),
        amount, method, accountId,
        notes: (payload.notes || '').trim(),
        createdBy: old?.createdBy || user?.name || 'System',
        voided: false
      };

      if (isEdit) {
        purgeLinkedCashAndPartnerEffects(db, id, 'partyPayment');
        const idx = db.partyPayments.findIndex(x => x.id === id);
        if (idx >= 0) db.partyPayments[idx] = record;
      } else {
        db.partyPayments.unshift(record);
      }

      if (method === 'خزنة' && accountId) {
        db.treasuryTx.unshift({ id: Utils.uid('TTX'), date: record.date, createdAt: record.createdAt, treasuryId: accountId, type: isSup ? 'صرف' : 'قبض', amount, party: party.name, ref: id, refType: 'partyPayment', notes: record.notes || (isSup ? 'سداد مورد' : 'تحصيل عميل'), voided: false });
      } else if (method === 'بنك' && accountId) {
        db.bankTx.unshift({ id: Utils.uid('BTX'), date: record.date, createdAt: record.createdAt, bankId: accountId, type: isSup ? 'سحب' : 'إيداع', amount, party: party.name, ref: id, refType: 'partyPayment', notes: record.notes || (isSup ? 'سداد مورد' : 'تحصيل عميل'), voided: false });
      }

      addAudit(db, user, isSup ? 'سداد دفعة مورد' : 'تحصيل دفعة عميل', `${party.name}: ${Utils.fmtMoney(amount)}`, id);
      return { ok: true, data: record };
    });
  }

  function voidPartyPayment(liveDb, id, reason, user) {
    return atomicRun(liveDb, (db) => {
      const pm = db.partyPayments.find(x => x.id === id);
      if (!pm || pm.voided) return { ok: false, error: 'الدفعة غير موجودة أو ملغاة.' };
      pm.voided = true; pm.voidReason = reason || 'إلغاء دفعة'; pm.voidedAt = Utils.nowReadable(); pm.voidedBy = user?.name || 'System';
      voidLinkedCashAndPartnerEffects(db, id, 'partyPayment', pm.voidReason, user);
      addAudit(db, user, 'إلغاء دفعة طرف', `${id} (${Utils.fmtMoney(pm.amount)})`, id);
      return { ok: true, data: pm };
    });
  }

  // ==================== 9. TREASURY, BANKS, TRANSFERS & CHEQUES ====================
  function saveManualCashTx(liveDb, accountKind, payload, user) {
    return atomicRun(liveDb, (db) => {
      const isEdit = !!payload.editId;
      const amount = Utils.round(Number(payload.amount || 0), 2);
      if (amount <= 0) return { ok: false, error: 'المبلغ يجب أن يكون أكبر من صفر.' };
      const arr = accountKind === 'treasury' ? db.treasuryTx : db.bankTx;
      const id = isEdit ? payload.editId : Utils.uid(accountKind === 'treasury' ? 'TTX' : 'BTX');
      const old = isEdit ? arr.find(x => x.id === id) : null;
      if (old && old.ref) return { ok: false, error: `هذه الحركة مرتبطة بسجل أصلي (${old.ref}). عدّل السجل الأصلي.` };

      const record = accountKind === 'treasury'
        ? { id, date: payload.date || Utils.todayISO(), createdAt: old?.createdAt || Utils.nowISO(), treasuryId: payload.accountId || db.treasuries[0]?.id, type: payload.type || 'قبض', amount, party: (payload.party || 'حركة يدوية').trim(), ref: '', refType: 'manual', notes: (payload.notes || '').trim(), voided: false }
        : { id, date: payload.date || Utils.todayISO(), createdAt: old?.createdAt || Utils.nowISO(), bankId: payload.accountId || db.banks[0]?.id, type: payload.type || 'إيداع', amount, party: (payload.party || 'حركة يدوية').trim(), ref: '', refType: 'manual', notes: (payload.notes || '').trim(), voided: false };

      if (isEdit) {
        const idx = arr.findIndex(x => x.id === id);
        if (idx >= 0) arr[idx] = record;
      } else {
        arr.unshift(record);
      }
      addAudit(db, user, isEdit ? 'تعديل حركة نقدية' : 'حركة نقدية يدوية', `${record.type} ${Utils.fmtMoney(amount)} — ${record.notes}`, id);
      return { ok: true, data: record };
    });
  }

  function voidManualCashTx(liveDb, accountKind, id, reason, user) {
    return atomicRun(liveDb, (db) => {
      const arr = accountKind === 'treasury' ? db.treasuryTx : db.bankTx;
      const tx = arr.find(x => x.id === id);
      if (!tx || tx.voided) return { ok: false, error: 'الحركة غير موجودة أو ملغاة.' };
      if (tx.ref) return { ok: false, error: `هذه الحركة مرتبطة بسجل أصلي (${tx.ref}). قم بإلغاء السجل الأصلي.` };
      tx.voided = true; tx.voidReason = reason || 'إلغاء حركة'; tx.voidedAt = Utils.nowReadable(); tx.voidedBy = user?.name || 'System';
      addAudit(db, user, 'إلغاء حركة نقدية', `${id}`, id);
      return { ok: true, data: tx };
    });
  }

  function saveTransfer(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const amount = Utils.round(Number(payload.amount || 0), 2);
      if (amount <= 0) return { ok: false, error: 'مبلغ التحويل يجب أن يكون أكبر من صفر.' };
      const id = payload.editId || Utils.uid('TRF');
      const date = payload.date || Utils.todayISO();
      const tr = db.treasuries.find(t => t.id === (payload.treasuryId || db.treasuries[0]?.id));
      const bk = db.banks.find(b => b.id === (payload.bankId || db.banks[0]?.id));
      if (!tr || !bk) return { ok: false, error: 'يجب وجود خزنة وحساب بنكي لإتمام التحويل.' };

      if (payload.editId) purgeLinkedCashAndPartnerEffects(db, id, 'transfer');
      const rec = { id, date, createdAt: Utils.nowISO(), direction: payload.direction, treasuryId: tr.id, bankId: bk.id, amount, notes: (payload.notes || '').trim(), voided: false };
      db.transfers = db.transfers || [];
      if (payload.editId) {
        const idx = db.transfers.findIndex(x => x.id === id);
        if (idx >= 0) db.transfers[idx] = rec; else db.transfers.unshift(rec);
      } else {
        db.transfers.unshift(rec);
      }

      if (payload.direction === 't2b') {
        db.treasuryTx.unshift({ id: Utils.uid('TTX'), date, createdAt: rec.createdAt, treasuryId: tr.id, type: 'تحويل صادر', amount, party: bk.bankName, ref: id, refType: 'transfer', notes: rec.notes || 'إيداع بنكي', voided: false });
        db.bankTx.unshift({ id: Utils.uid('BTX'), date, createdAt: rec.createdAt, bankId: bk.id, type: 'تحويل وارد', amount, party: tr.name, ref: id, refType: 'transfer', notes: rec.notes || 'تحويل من الخزنة', voided: false });
      } else {
        db.bankTx.unshift({ id: Utils.uid('BTX'), date, createdAt: rec.createdAt, bankId: bk.id, type: 'تحويل صادر', amount, party: tr.name, ref: id, refType: 'transfer', notes: rec.notes || 'سحب للخزنة', voided: false });
        db.treasuryTx.unshift({ id: Utils.uid('TTX'), date, createdAt: rec.createdAt, treasuryId: tr.id, type: 'تحويل وارد', amount, party: bk.bankName, ref: id, refType: 'transfer', notes: rec.notes || 'تمويل من البنك', voided: false });
      }
      addAudit(db, user, 'تحويل بين الخزنة والبنك', `${payload.direction === 't2b' ? 'خزنة ← بنك' : 'بنك ← خزنة'}: ${Utils.fmtMoney(amount)}`, id);
      return { ok: true, data: rec };
    });
  }

  function clearCheque(liveDb, dir, chequeId, bankId, user) {
    return atomicRun(liveDb, (db) => {
      const arr = dir === 'in' ? db.chequesIn : db.chequesOut;
      const c = arr.find(x => x.id === chequeId);
      if (!c || c.voided) return { ok: false, error: 'الشيك غير موجود.' };
      if (c.status === 'تم تحصيله' || c.status === 'تم صرفه') return { ok: false, error: 'تم تنفيذ الشيك مسبقاً.' };
      const targetBank = db.banks.find(b => b.id === (bankId || c.bankId || db.banks[0]?.id));
      if (!targetBank) return { ok: false, error: 'أضف حساباً بنكياً أولاً لتحصيل/صرف الشيك.' };
      c.status = dir === 'in' ? 'تم تحصيله' : 'تم صرفه';
      c.clearedDate = Utils.todayISO();
      c.bankId = targetBank.id;
      db.bankTx.unshift({ id: Utils.uid('BTX'), date: c.clearedDate, createdAt: Utils.nowISO(), bankId: targetBank.id, type: dir === 'in' ? 'إيداع' : 'سحب', amount: c.amount, party: c.party, ref: c.id, refType: 'cheque', notes: `شيك رقم ${c.no}`, voided: false });
      if (c.partyId) {
        db.partyPayments.unshift({ id: Utils.uid('PAY'), kind: dir === 'in' ? 'customer' : 'supplier', partyId: c.partyId, date: c.clearedDate, createdAt: Utils.nowISO(), amount: c.amount, method: 'شيك بنكي', accountId: targetBank.id, linkedChequeId: c.id, notes: `سداد شيك رقم ${c.no}`, voided: false });
      }
      addAudit(db, user, dir === 'in' ? 'تحصيل شيك وارد' : 'صرف شيك صادر', `شيك ${c.no} (${Utils.fmtMoney(c.amount)})`, c.id);
      return { ok: true, data: c };
    });
  }

  // ==================== 10. PAYROLL, ADVANCES & DAILY LABOR ====================
  function saveEmployeeLedger(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const emp = db.employees.find(e => e.id === payload.employeeId);
      if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
      const amount = Utils.round(Number(payload.amount || 0), 2);
      if (amount <= 0) return { ok: false, error: 'المبلغ يجب أن يكون أكبر من صفر.' };
      const id = payload.editId || Utils.uid('EML');
      const accountMethod = payload.accountMethod || 'خزنة';
      const accountId = payload.accountId || (accountMethod === 'خزنة' ? db.treasuries[0]?.id : db.banks[0]?.id || '');

      const rec = {
        id, date: payload.date || Utils.todayISO(), createdAt: Utils.nowISO(),
        employeeId: emp.id, type: payload.type, amount, accountMethod, accountId,
        settled: false, notes: (payload.notes || '').trim(), voided: false
      };
      db.employeeLedger = db.employeeLedger || [];
      if (payload.editId) {
        purgeLinkedCashAndPartnerEffects(db, id, 'employeeLedger');
        const idx = db.employeeLedger.findIndex(x => x.id === id);
        if (idx >= 0) db.employeeLedger[idx] = rec;
      } else {
        db.employeeLedger.unshift(rec);
      }

      if (rec.type === 'ADVANCE') {
        if (accountMethod === 'خزنة' && accountId) {
          db.treasuryTx.unshift({ id: Utils.uid('TTX'), date: rec.date, createdAt: rec.createdAt, treasuryId: accountId, type: 'صرف', amount, party: emp.name, ref: id, refType: 'employeeLedger', notes: `سلفة موظف: ${emp.name}`, voided: false });
        } else if (accountMethod === 'بنك' && accountId) {
          db.bankTx.unshift({ id: Utils.uid('BTX'), date: rec.date, createdAt: rec.createdAt, bankId: accountId, type: 'سحب', amount, party: emp.name, ref: id, refType: 'employeeLedger', notes: `سلفة موظف: ${emp.name}`, voided: false });
        }
      }
      addAudit(db, user, 'حركة موظف', `${emp.name}: ${rec.type} (${Utils.fmtMoney(amount)})`, id);
      return { ok: true, data: rec };
    });
  }

  function runEmployeePayroll(liveDb, employeeId, payload, user) {
    return atomicRun(liveDb, (db) => {
      const emp = db.employees.find(e => e.id === employeeId);
      if (!emp) return { ok: false, error: 'الموظف غير موجود.' };
      const unsettled = (db.employeeLedger || []).filter(x => x.employeeId === emp.id && !x.voided && !x.settled);
      const advances = unsettled.filter(x => x.type === 'ADVANCE').reduce((s, x) => s + Number(x.amount || 0), 0);
      const bonuses = unsettled.filter(x => x.type === 'BONUS').reduce((s, x) => s + Number(x.amount || 0), 0);
      const deductions = unsettled.filter(x => x.type === 'DEDUCTION').reduce((s, x) => s + Number(x.amount || 0), 0);

      // Accounting Fix (from v2 audit):
      // Gross payroll expense = salary + bonuses - deductions (full labor cost!)
      // Net cash disbursed now = max(0, gross - advances) (since advances were already paid from cash!)
      const grossExpense = Utils.round(Math.max(0, Number(emp.salary || 0) + bonuses - deductions), 2);
      const netCashPaid = Utils.round(Math.max(0, grossExpense - advances), 2);
      const date = payload.date || Utils.todayISO();
      const accountMethod = payload.accountMethod || 'خزنة';
      const accountId = payload.accountId || (accountMethod === 'خزنة' ? db.treasuries[0]?.id : db.banks[0]?.id || '');
      const cycleId = payload.cycleId || db.cycles.find(c => c.status === 'نشطة')?.id || '';
      const expId = Utils.uid('EXP');

      // Record FULL gross payroll expense (so P&L is never understated by prior advances!)
      db.expenses.unshift({
        id: expId, date, createdAt: Utils.nowISO(), cycleId,
        category: 'رواتب وعمالة',
        description: `راتب ${emp.name} (إجمالي ${Utils.fmtNum(grossExpense)} • تسوية سلف ${Utils.fmtNum(advances)} • صرف نقدي ${Utils.fmtNum(netCashPaid)})`,
        amount: grossExpense, isCapex: false, party: emp.name,
        paymentMethod: accountMethod, accountId, partnerId: '',
        payrollMeta: { employeeId: emp.id, salary: emp.salary, bonuses, deductions, advancesSettled: advances, netCashPaid },
        createdBy: user?.name || 'System', voided: false
      });

      // Only disburse NET cash remaining after deducting already-paid advances
      if (netCashPaid > 0) {
        if (accountMethod === 'خزنة' && accountId) {
          db.treasuryTx.unshift({ id: Utils.uid('TTX'), date, createdAt: Utils.nowISO(), treasuryId: accountId, type: 'صرف', amount: netCashPaid, party: emp.name, ref: expId, refType: 'expense', notes: `صرف صافي راتب ${emp.name}`, voided: false });
        } else if (accountMethod === 'بنك' && accountId) {
          db.bankTx.unshift({ id: Utils.uid('BTX'), date, createdAt: Utils.nowISO(), bankId: accountId, type: 'سحب', amount: netCashPaid, party: emp.name, ref: expId, refType: 'expense', notes: `صرف صافي راتب ${emp.name}`, voided: false });
        }
      }

      unsettled.forEach(x => { x.settled = true; x.settledPayrollId = expId; });
      db.employeeLedger.unshift({ id: Utils.uid('EML'), date, createdAt: Utils.nowISO(), employeeId: emp.id, type: 'PAYROLL', amount: grossExpense, netCashPaid, advancesSettled: advances, settled: true, ref: expId, notes: 'صرف راتب شهري', voided: false });

      addAudit(db, user, 'صرف راتب شهري', `${emp.name}: مصروف ${Utils.fmtMoney(grossExpense)}، صافي نقدي ${Utils.fmtMoney(netCashPaid)}`, expId);
      return { ok: true, data: { expId, grossExpense, netCashPaid, advances } };
    });
  }

  function saveDailyLabor(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const isEdit = !!payload.editId;
      const days = Number(payload.days || 0), rate = Number(payload.rate || 0);
      const total = Utils.round(days * rate, 2);
      if (total <= 0) return { ok: false, error: 'إجمالي أجر العمالة يجب أن يكون أكبر من صفر.' };
      const id = isEdit ? payload.editId : Utils.uid('DLB');
      const old = isEdit ? db.dailyLabor.find(x => x.id === id) : null;
      const paymentMethod = payload.paymentMethod || 'خزنة';
      const accountId = payload.accountId || (paymentMethod === 'خزنة' ? db.treasuries[0]?.id : db.banks[0]?.id || '');

      const rec = {
        id, date: payload.date || Utils.todayISO(), createdAt: old?.createdAt || Utils.nowISO(),
        workerName: (payload.workerName || '').trim(), workType: (payload.workType || '').trim(),
        cycleId: payload.cycleId || '', days, rate, total, paymentMethod, accountId,
        paidFromCash: payload.paidFromCash !== false,
        createdBy: old?.createdBy || user?.name || 'System', voided: false
      };

      if (isEdit) {
        purgeLinkedCashAndPartnerEffects(db, id, 'dailyLabor');
        const idx = db.dailyLabor.findIndex(x => x.id === id);
        if (idx >= 0) db.dailyLabor[idx] = rec;
      } else {
        db.dailyLabor.unshift(rec);
      }

      if (rec.paidFromCash && accountId) {
        if (paymentMethod === 'خزنة') {
          db.treasuryTx.unshift({ id: Utils.uid('TTX'), date: rec.date, createdAt: rec.createdAt, treasuryId: accountId, type: 'صرف', amount: total, party: rec.workerName, ref: id, refType: 'dailyLabor', notes: `عمالة يومية: ${rec.workType}`, voided: false });
        } else if (paymentMethod === 'بنك') {
          db.bankTx.unshift({ id: Utils.uid('BTX'), date: rec.date, createdAt: rec.createdAt, bankId: accountId, type: 'سحب', amount: total, party: rec.workerName, ref: id, refType: 'dailyLabor', notes: `عمالة يومية: ${rec.workType}`, voided: false });
        }
      }
      addAudit(db, user, isEdit ? 'تعديل عمالة يومية' : 'تسجيل عمالة يومية', `${rec.workerName} (${rec.workType}): ${Utils.fmtMoney(total)}`, id);
      return { ok: true, data: rec };
    });
  }

  function voidDailyLabor(liveDb, id, reason, user) {
    return atomicRun(liveDb, (db) => {
      const l = db.dailyLabor.find(x => x.id === id);
      if (!l || l.voided) return { ok: false, error: 'السجل غير موجود أو ملغى.' };
      l.voided = true; l.voidReason = reason || 'إلغاء سجل عمالة'; l.voidedAt = Utils.nowReadable(); l.voidedBy = user?.name || 'System';
      voidLinkedCashAndPartnerEffects(db, id, 'dailyLabor', l.voidReason, user);
      addAudit(db, user, 'إلغاء عمالة يومية', `${l.workerName} (${Utils.fmtMoney(l.total)})`, id);
      return { ok: true, data: l };
    });
  }

  // ==================== 11. MAINTENANCE + SPARE PARTS + EXPENSE LINK ====================
  function saveMaintenanceLog(liveDb, payload, user) {
    return atomicRun(liveDb, (db) => {
      const eq = (db.equipment || []).find(e => e.id === payload.equipmentId);
      if (!eq) return { ok: false, error: 'المعدة غير موجودة.' };
      const id = payload.editId || Utils.uid('MNT');
      const cost = Utils.round(Number(payload.cost || 0), 2);
      const date = payload.date || Utils.todayISO();

      const rec = {
        id, equipmentId: eq.id, equipmentName: eq.name, date, createdAt: Utils.nowISO(),
        type: payload.type || 'صيانة وقائية', status: payload.status || 'مكتملة',
        assignedTo: (payload.assignedTo || '').trim(),
        sparePartItemId: payload.sparePartItemId || '', sparePartQty: Number(payload.sparePartQty || 0),
        cost, notes: (payload.notes || '').trim(), createdBy: user?.name || 'System', voided: false
      };

      db.maintenanceLogs = db.maintenanceLogs || [];
      db.maintenanceLogs.unshift(rec);

      if (rec.status === 'مكتملة') {
        eq.lastServiceDate = date;
        eq.nextServiceDate = Utils.addDaysISO(date, Number(eq.pmIntervalDays || 30));
        eq.status = 'يعمل';
      } else if (rec.type === 'عطل طارئ') {
        eq.status = 'تحت الصيانة';
      }

      // Deduct spare part from inventory if used
      if (rec.sparePartItemId && rec.sparePartQty > 0) {
        db.stockTx.unshift({ id: Utils.uid('STX'), date, createdAt: rec.createdAt, itemId: rec.sparePartItemId, type: 'صرف قطع غيار صيانة', direction: 'OUT', qty: rec.sparePartQty, notes: `صيانة ${eq.name}`, source: 'maintenance', ref: id, voided: false });
        const chk = Inventory.validateStockAfterMutation(db, rec.sparePartItemId);
        if (!chk.ok) return { ok: false, error: chk.error };
        Inventory.recalculateItem(db, rec.sparePartItemId);
      }

      // Optionally record linked maintenance expense
      if (cost > 0 && payload.recordExpense !== false) {
        const expId = Utils.uid('EXP');
        const accountId = payload.accountId || db.treasuries[0]?.id || '';
        db.expenses.unshift({ id: expId, date, createdAt: rec.createdAt, cycleId: payload.cycleId || '', category: 'صيانة وتطهير', description: `${rec.type}: ${eq.name} — ${rec.notes}`, amount: cost, isCapex: false, party: rec.assignedTo || 'صيانة', paymentMethod: 'خزنة', accountId, partnerId: '', linkedRef: id, createdBy: user?.name || 'System', voided: false });
        if (accountId) {
          db.treasuryTx.unshift({ id: Utils.uid('TTX'), date, createdAt: rec.createdAt, treasuryId: accountId, type: 'صرف', amount: cost, party: 'صيانة وتطهير', ref: expId, refType: 'expense', notes: `صيانة ${eq.name}`, voided: false });
        }
      }

      addAudit(db, user, 'سجل صيانة معدة', `${eq.name} — ${rec.type} (${Utils.fmtMoney(cost)})`, id);
      return { ok: true, data: rec };
    });
  }

  ERP.Transactions = {
    atomicRun,
    addAudit,
    savePurchase, voidPurchase,
    saveSale, voidSale,
    saveExpense, voidExpense,
    saveRevenue, voidRevenue,
    savePartner, deletePartner,
    savePartnerTx, voidPartnerTx,
    saveDailyLog, voidDailyLog,
    saveStockAdjustment, voidStockAdjustment,
    savePartyPayment, voidPartyPayment,
    saveManualCashTx, voidManualCashTx,
    saveTransfer,
    clearCheque,
    saveEmployeeLedger, runEmployeePayroll,
    saveDailyLabor, voidDailyLabor,
    saveMaintenanceLog
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.Transactions;
})(typeof window !== 'undefined' ? window : globalThis);
