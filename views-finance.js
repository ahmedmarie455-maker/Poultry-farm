(function (root) {
  'use strict';
  const ERP = root.Mar3yERP;
  const U = ERP.Utils;
  const Store = ERP.Store;
  const Tx = ERP.Transactions;
  const Fin = ERP.Finance;
  const Prt = ERP.Partners;
  const Prod = ERP.Production;
  const UI = (root.Mar3yUI = root.Mar3yUI || {});

  let selectedLedgerPartnerId = '';
  let ledgerFilters = { fromDate: '', toDate: '', txType: '', search: '' };
  let cfHorizon = 30;
  let simParams = { birdsPlaced: 5000, mortalityPct: 5, avgWeightKg: 2.15, chickPrice: 32, fcr: 1.55, feedPricePerKg: 22, medCost: 12000, elecFuelCost: 14000, laborCost: 12000, rentAndFixed: 12000, otherOpex: 5000, sellingPricePerKg: 76 };
  let activeStmtTab = 'income';

  // ==================== 1. PARTNERS, OWNERSHIP & ACCOUNTING LEDGER ====================
  UI.renderPartners = (container) => {
    const st = Store.getState();
    const allowUnalloc = !!st.settings.partnerAccountingPolicy?.allowUnallocatedOwnership;
    const ownVal = Prt.validateOwnershipTotals(st.partners, allowUnalloc);
    if (!selectedLedgerPartnerId && st.partners.length) selectedLedgerPartnerId = st.partners[0].id;
    const ledgerPartner = st.partners.find(p => p.id === selectedLedgerPartnerId) || st.partners[0];
    const ledger = ledgerPartner ? Prt.getPartnerLedger(st, ledgerPartner.id, ledgerFilters) : null;

    const totalCapital = st.partners.reduce((s, p) => s + Prt.getPartnerSummary(st, p.id).totalCapitalContributed, 0);
    const totalLoans = st.partners.reduce((s, p) => s + Prt.getPartnerSummary(st, p.id).netLoansPayable, 0);
    const totalDeposits = st.partners.reduce((s, p) => s + Prt.getPartnerSummary(st, p.id).refundableDeposits, 0);

    container.innerHTML = `
      <div class="erp-card flex flex-wrap items-center justify-between gap-3 no-print">
        <div class="flex flex-wrap gap-4 text-xs font-semibold">
          <span>مجموع الملكية: <strong class="num ${ownVal.ownershipValid ? 'text-emerald-600' : 'text-red-600'}">${ownVal.ownershipSum}%</strong></span>
          <span>مجموع الأرباح: <strong class="num ${ownVal.profitValid ? 'text-emerald-600' : 'text-red-600'}">${ownVal.profitSum}%</strong></span>
          <span>إجمالي رأس المال: <strong class="num">${U.fmtMoney(totalCapital)}</strong></span>
          <span>قروض الشركاء (التزام): <strong class="num text-amber-600">${U.fmtMoney(totalLoans)}</strong></span>
          <span>تأمينات مستردة: <strong class="num">${U.fmtMoney(totalDeposits)}</strong></span>
        </div>
        ${UI.can('add') ? `<div class="flex flex-wrap gap-2">
          <button onclick="Mar3yUI.openPartnerModal()" class="btn btn-secondary btn-sm">+ إضافة شريك</button>
          <button onclick="Mar3yUI.openPartnerTxModal()" class="btn btn-primary btn-sm">+ حركة شريك (12 تصنيفاً)</button>
        </div>` : ''}
      </div>

      ${!ownVal.ownershipValid ? `<div class="erp-card text-xs font-semibold" style="background:var(--status-danger-bg);color:var(--status-danger);">تنبيه حوكمة: مجموع نسب الملكية (${ownVal.ownershipSum}%) لا يساوي 100%. عدّل نسب الشركاء أو فعّل خيار الحصة غير المخصصة من الإعدادات.</div>` : ''}

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${st.partners.map(p => {
          const sm = Prt.getPartnerSummary(st, p.id);
          return `<div class="erp-card space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div>
                <h3 class="font-bold text-base">${U.esc(p.name)}</h3>
                <div class="flex flex-wrap gap-1.5 mt-1">
                  <span class="badge badge-info">ملكية تعاقدية: <strong class="num">${sm.ownershipPct}%</strong></span>
                  <span class="badge badge-success">توزيع أرباح: <strong class="num">${sm.profitSharePct}%</strong></span>
                </div>
              </div>
              <div class="flex gap-1 no-print">
                <button onclick="Mar3yUI.selectPartnerLedger('${p.id}')" class="btn btn-secondary btn-sm">دفتر الحساب</button>
                ${UI.can('edit') ? `<button onclick="Mar3yUI.openPartnerModal('${p.id}')" class="btn btn-secondary btn-sm">تعديل</button>` : ''}
                ${UI.can('delete') ? `<button onclick="Mar3yUI.deletePartnerUI('${p.id}')" class="btn btn-danger btn-sm">حذف</button>` : ''}
              </div>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              <div class="p-2.5 rounded-lg" style="background:var(--bg-subtle);"><div style="color:var(--text-muted);">رأس المال المساهم</div><strong class="num">${U.fmtMoney(sm.totalCapitalContributed)}</strong></div>
              <div class="p-2.5 rounded-lg" style="background:var(--bg-subtle);"><div style="color:var(--text-muted);">دفع مباشر عن المزرعة</div><strong class="num">${U.fmtMoney(sm.directPayments)}</strong></div>
              <div class="p-2.5 rounded-lg" style="background:var(--bg-subtle);"><div style="color:var(--text-muted);">قروض للمزرعة (التزام)</div><strong class="num text-amber-600">${U.fmtMoney(sm.netLoansPayable)}</strong></div>
              <div class="p-2.5 rounded-lg" style="background:var(--bg-subtle);"><div style="color:var(--text-muted);">مسحوبات جارية</div><strong class="num text-red-600">${U.fmtMoney(sm.withdrawals)}</strong></div>
              <div class="p-2.5 rounded-lg" style="background:var(--bg-subtle);"><div style="color:var(--text-muted);">تأمينات مستردة</div><strong class="num">${U.fmtMoney(sm.refundableDeposits)}</strong></div>
              <div class="p-2.5 rounded-lg" style="background:var(--bg-subtle);"><div style="color:var(--text-muted);">أرباح مخصصة / موزعة</div><strong class="num">${U.fmtNum(sm.allocatedProfit,0)} / ${U.fmtNum(sm.distributedProfit,0)}</strong></div>
            </div>
            <div class="p-3 rounded-xl flex justify-between items-center text-xs font-bold" style="background:var(--brand-soft);color:var(--brand-soft-text);">
              <span>${sm.currentAccountBalance >= 0 ? 'صافي الرصيد الدائن المستحق للشريك:' : 'صافي الرصيد المدين المستحق على الشريك:'}</span>
              <span class="num text-sm">${U.fmtMoney(Math.abs(sm.currentAccountBalance))}</span>
            </div>
          </div>`;
        }).join('')}
      </div>

      ${ledgerPartner ? `
        <div class="erp-card space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b" style="border-color:var(--border-subtle);">
            <div>
              <h3 class="font-bold text-sm">دفتر حساب الشريك المحاسبي (Partner Ledger): ${U.esc(ledgerPartner.name)}</h3>
              <p class="text-[11px]" style="color:var(--text-muted);">القاعدة المحاسبية: الدائن (Credit) يزيد مستحقات ورأس مال الشريك، والمدين (Debit) يمثل المسحوبات والسدادات والتوزيعات.</p>
            </div>
            <div class="flex flex-wrap gap-2 no-print">
              <select onchange="Mar3yUI.selectPartnerLedger(this.value)" class="erp-select w-auto py-1.5 text-xs">${st.partners.map(p => `<option value="${p.id}" ${p.id === ledgerPartner.id ? 'selected' : ''}>${U.esc(p.name)}</option>`).join('')}</select>
              <button onclick="Mar3yUI.exportPartnerLedgerCSV('${ledgerPartner.id}')" class="btn btn-secondary btn-sm">تصدير CSV</button>
              <button onclick="window.print()" class="btn btn-secondary btn-sm">طباعة كشف</button>
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 no-print">
            <input type="date" value="${ledgerFilters.fromDate}" onchange="Mar3yUI.setLedgerFilter('fromDate',this.value)" class="erp-input py-1.5 text-xs num" title="من تاريخ" />
            <input type="date" value="${ledgerFilters.toDate}" onchange="Mar3yUI.setLedgerFilter('toDate',this.value)" class="erp-input py-1.5 text-xs num" title="إلى تاريخ" />
            <select onchange="Mar3yUI.setLedgerFilter('txType',this.value)" class="erp-select py-1.5 text-xs">
              <option value="">كل أنواع الحركات</option>
              ${Object.entries(Prt.PARTNER_TX_TYPES).map(([k, v]) => `<option value="${k}" ${ledgerFilters.txType === k ? 'selected' : ''}>${U.esc(v.label)}</option>`).join('')}
            </select>
            <input type="text" value="${U.esc(ledgerFilters.search)}" oninput="Mar3yUI.setLedgerFilter('search',this.value)" placeholder="بحث في البيان أو المرجع..." class="erp-input py-1.5 text-xs" />
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div class="p-2.5 rounded-lg" style="background:var(--bg-subtle);">الرصيد الافتتاحي للفترة: <strong class="num block">${U.fmtMoney(ledger.openingBalance)}</strong></div>
            <div class="p-2.5 rounded-lg" style="background:var(--bg-subtle);">إجمالي الدائن (Credit): <strong class="num text-emerald-600 block">${U.fmtMoney(ledger.totalCredit)}</strong></div>
            <div class="p-2.5 rounded-lg" style="background:var(--bg-subtle);">إجمالي المدين (Debit): <strong class="num text-red-600 block">${U.fmtMoney(ledger.totalDebit)}</strong></div>
            <div class="p-2.5 rounded-lg" style="background:var(--brand-soft);color:var(--brand-soft-text);">الرصيد الختامي: <strong class="num block">${U.fmtMoney(ledger.closingBalance)}</strong></div>
          </div>

          <div class="erp-table-wrap">
            <table class="erp-table">
              <thead><tr><th>التاريخ</th><th>رقم الحركة</th><th>النوع</th><th>البيان</th><th>مدين (Debit)</th><th>دائن (Credit)</th><th>الرصيد الجاري</th><th>المرجع</th><th>المستخدم</th><th class="no-print">إجراءات</th></tr></thead>
              <tbody>
                ${!ledger.entries.length ? '<tr><td colspan="10" class="p-6 text-center" style="color:var(--text-muted);">لا توجد حركات مطابقة</td></tr>' :
                  ledger.entries.map(e => `<tr>
                    <td class="num">${U.esc(e.date)}</td>
                    <td class="num text-[11px]">${U.esc(e.id.slice(0, 14))}</td>
                    <td><span class="badge badge-neutral">${U.esc(e.txTypeLabel)}</span></td>
                    <td>${U.esc(e.description)}</td>
                    <td class="num text-red-600">${e.debit ? U.fmtMoney(e.debit) : '-'}</td>
                    <td class="num text-emerald-600">${e.credit ? U.fmtMoney(e.credit) : '-'}</td>
                    <td class="num font-bold">${U.fmtMoney(e.runningBalance)}</td>
                    <td class="num text-[11px]">${U.esc(e.linkedRef || '-')}</td>
                    <td class="text-[11px]">${U.esc(e.createdBy)}</td>
                    <td class="no-print">${e.linkedRef ? '<span class="text-[10.5px]" style="color:var(--text-muted);">مرتبط بسجل</span>' : `<div class="flex gap-1">
                      ${UI.can('edit') ? `<button onclick="Mar3yUI.openPartnerTxModal('${e.id}')" class="btn btn-secondary btn-sm">تعديل</button>` : ''}
                      ${UI.can('void') ? `<button onclick="Mar3yUI.voidPartnerTxUI('${e.id}')" class="btn btn-danger btn-sm">إلغاء</button>` : ''}
                    </div>`}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>` : ''}

      <!-- سجل تاريخ تغييرات الملكية والأرباح -->
      <div class="erp-card-flush">
        <div class="p-3.5 border-b font-bold text-xs" style="border-color:var(--border-subtle);background:var(--bg-subtle);">سجل تاريخ تعديلات نسب الملكية والأرباح (Ownership Audit History)</div>
        <div class="erp-table-wrap"><table class="erp-table">
          <thead><tr><th>تاريخ السريان</th><th>الشريك</th><th>الملكية (قبل ← بعد)</th><th>الأرباح (قبل ← بعد)</th><th>السبب</th><th>المُعتمد</th></tr></thead>
          <tbody>${(st.ownershipHistory || []).map(h => `<tr>
            <td class="num">${U.esc(h.effectiveDate)}</td>
            <td class="font-semibold">${U.esc(st.partners.find(p => p.id === h.partnerId)?.name || h.partnerId)}</td>
            <td class="num">${h.prevOwnershipPct}% ← <strong>${h.newOwnershipPct}%</strong></td>
            <td class="num">${h.prevProfitSharePct}% ← <strong>${h.newProfitSharePct}%</strong></td>
            <td>${U.esc(h.reason)}</td>
            <td>${U.esc(h.authorizedBy)}</td>
          </tr>`).join('') || '<tr><td colspan="6" class="p-5 text-center" style="color:var(--text-muted);">لا توجد تغييرات مسجلة</td></tr>'}</tbody>
        </table></div>
      </div>`;
  };

  UI.selectPartnerLedger = (pid) => { selectedLedgerPartnerId = pid; UI.renderCurrentSection(); };
  UI.setLedgerFilter = (k, v) => { ledgerFilters[k] = v; UI.renderCurrentSection(); };
  UI.exportPartnerLedgerCSV = (pid) => {
    const st = Store.getState(); const p = st.partners.find(x => x.id === pid);
    const l = Prt.getPartnerLedger(st, pid, ledgerFilters);
    U.exportCSV(`دفتر_شريك_${p?.name || pid}`, ['التاريخ', 'رقم الحركة', 'النوع', 'البيان', 'مدين', 'دائن', 'الرصيد الجاري', 'المرجع', 'المستخدم'],
      l.entries.map(e => [e.date, e.id, e.txTypeLabel, e.description, e.debit, e.credit, e.runningBalance, e.linkedRef, e.createdBy]));
    UI.showToast('تم تصدير دفتر الشريك بنجاح');
  };

  UI.openPartnerModal = (editId = '') => {
    const st = Store.getState();
    const p = editId ? st.partners.find(x => x.id === editId) : null;
    UI.openModal(p ? 'تعديل بيانات ونسب الشريك' : 'إضافة شريك جديد', `<form onsubmit="Mar3yUI.savePartnerUI(event,'${editId}')" class="space-y-3">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label class="erp-label">اسم الشريك *</label><input id="prt-name" value="${U.esc(p?.name||'')}" required class="erp-input" /></div>
        <div><label class="erp-label">رقم الهاتف</label><input id="prt-phone" value="${U.esc(p?.phone||'')}" class="erp-input num" /></div>
        <div><label class="erp-label">نسبة الملكية التعاقدية (%) *</label><input type="number" step="0.01" min="0" max="100" id="prt-own" value="${p?.ownershipPct ?? 50}" required class="erp-input num font-bold" /></div>
        <div><label class="erp-label">نسبة توزيع الأرباح (%) *</label><input type="number" step="0.01" min="0" max="100" id="prt-prof" value="${p?.profitSharePct ?? p?.ownershipPct ?? 50}" required class="erp-input num font-bold" /></div>
      </div>
      <div class="p-3 rounded-xl text-[11.5px]" style="background:var(--brand-soft);color:var(--brand-soft-text);">نسبة الملكية ونسبة الأرباح مستقلتان تماماً عن المساهمات النقدية، ولن تتغيرا تلقائياً عند إيداع رأس مال إضافي أو قرض.</div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label class="erp-label">تاريخ سريان النسبة</label><input type="date" id="prt-eff" value="${U.todayISO()}" class="erp-input num" /></div>
        <div><label class="erp-label">سبب التعديل / التأسيس *</label><input id="prt-reason" value="${p ? 'تحديث اتفاق الشراكة' : 'تأسيس الشراكة'}" required class="erp-input" /></div>
      </div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ وتوثيق السجل</button></div>
    </form>`);
  };

  UI.savePartnerUI = (e, editId = '') => {
    e.preventDefault();
    const res = Tx.savePartner(Store.getState(), {
      editId, name: document.getElementById('prt-name').value, phone: document.getElementById('prt-phone').value,
      ownershipPct: document.getElementById('prt-own').value, profitSharePct: document.getElementById('prt-prof').value,
      effectiveDate: document.getElementById('prt-eff').value, changeReason: document.getElementById('prt-reason').value
    }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('partner:saved'); UI.closeModal(true); UI.showToast('تم حفظ بيانات الشريك وتوثيق سجل الملكية');
  };

  UI.deletePartnerUI = (id) => {
    if (!UI.requireManagerPin('حذف الشريك')) return;
    const res = Tx.deletePartner(Store.getState(), id, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('partner:deleted'); UI.showToast('تم حذف الشريك');
  };

  UI.openPartnerTxModal = (editId = '') => {
    const st = Store.getState();
    if (!st.partners.length) return UI.showToast('أضف شريكاً أولاً.', 'warning');
    const tx = editId ? st.partnerTx.find(x => x.id === editId) : null;
    UI.openModal(tx ? 'تعديل حركة شريك' : 'تسجيل حركة شريك محاسبية', `<form onsubmit="Mar3yUI.savePartnerTxUI(event,'${editId}')" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div><label class="erp-label">الشريك *</label><select id="ptx-prt" class="erp-select">${st.partners.map(p => `<option value="${p.id}" ${tx?.partnerId === p.id ? 'selected' : ''}>${U.esc(p.name)}</option>`).join('')}</select></div>
      <div><label class="erp-label">تصنيف الحركة *</label><select id="ptx-type" class="erp-select">${Object.entries(Prt.PARTNER_TX_TYPES).map(([k, v]) => `<option value="${k}" ${tx?.txType === k ? 'selected' : ''}>${U.esc(v.label)}</option>`).join('')}</select></div>
      <div><label class="erp-label">المبلغ (EGP) *</label><input type="number" step="0.01" min="0.01" id="ptx-amt" value="${tx?.amount || ''}" required class="erp-input num font-bold" /></div>
      <div><label class="erp-label">التاريخ *</label><input type="date" id="ptx-date" value="${tx?.date || U.todayISO()}" required class="erp-input num" /></div>
      <div><label class="erp-label">طريقة الدفع / الإيداع</label><select id="ptx-method" class="erp-select">${['خزنة','بنك','مباشر'].map(m => `<option ${tx?.accountMethod === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
      <div><label class="erp-label">الحساب (خزنة/بنك)</label><select id="ptx-acc" class="erp-select">
        ${st.treasuries.map(t => `<option value="${t.id}" ${tx?.accountId === t.id ? 'selected' : ''}>خزنة: ${U.esc(t.name)}</option>`).join('')}
        ${st.banks.map(b => `<option value="${b.id}" ${tx?.accountId === b.id ? 'selected' : ''}>بنك: ${U.esc(b.bankName)}</option>`).join('')}
      </select></div>
      <div class="sm:col-span-2"><label class="erp-label">البيان / الملاحظات *</label><input id="ptx-notes" value="${U.esc(tx?.notes || '')}" required class="erp-input" /></div>
      <div class="sm:col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">اعتماد الحركة</button></div>
    </form>`);
  };

  UI.savePartnerTxUI = (e, editId = '') => {
    e.preventDefault();
    const res = Tx.savePartnerTx(Store.getState(), {
      editId, partnerId: document.getElementById('ptx-prt').value, txType: document.getElementById('ptx-type').value,
      amount: document.getElementById('ptx-amt').value, date: document.getElementById('ptx-date').value,
      accountMethod: document.getElementById('ptx-method').value, accountId: document.getElementById('ptx-acc').value,
      notes: document.getElementById('ptx-notes').value
    }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('partnerTx:saved'); UI.closeModal(true); UI.showToast('تم حفظ حركة الشريك وتحديث الأرصدة');
  };

  UI.voidPartnerTxUI = (id) => {
    if (!UI.requireManagerPin('إلغاء حركة الشريك وعكس أثرها')) return;
    const res = Tx.voidPartnerTx(Store.getState(), id, prompt('سبب الإلغاء:', 'تصحيح قيد') || 'إلغاء', Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('partnerTx:voided'); UI.showToast('تم إلغاء الحركة وعكس أثرها النقدي');
  };

  // ==================== 2. PURCHASES (UNIVERSAL EDIT + VOID) ====================
  UI.renderPurchases = (container) => {
    const st = Store.getState();
    const active = st.purchases.filter(p => !p.voided);
    container.innerHTML = `
      <div class="erp-card flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap gap-4 text-xs font-semibold">
          <span>إجمالي المشتريات النشطة: <strong class="num">${U.fmtMoney(active.reduce((s, p) => s + p.total, 0))}</strong></span>
          <span>المتبقي للموردين: <strong class="num text-amber-600">${U.fmtMoney(active.reduce((s, p) => s + p.remaining, 0))}</strong></span>
        </div>
        ${UI.can('add') ? `<button onclick="Mar3yUI.openPurchaseModal()" class="btn btn-primary btn-sm">+ فاتورة شراء جديدة</button>` : ''}
      </div>
      ${UI.renderDataTable('tbl-purchases', {
        exportName: 'المشتريات',
        rows: st.purchases,
        columns: [
          { key: 'id', label: 'رقم الفاتورة', tdClass: 'num font-bold' },
          { key: 'date', label: 'التاريخ', tdClass: 'num' },
          { key: 'sup', label: 'المورد', raw: r => st.suppliers.find(s => s.id === r.supplierId)?.name || '-', render: r => U.esc(st.suppliers.find(s => s.id === r.supplierId)?.name || '-') },
          { key: 'category', label: 'التصنيف' },
          { key: 'qty', label: 'الكمية', tdClass: 'num', render: r => U.fmtNum(r.qty, 1) },
          { key: 'total', label: 'الإجمالي', tdClass: 'num font-bold', render: r => U.fmtMoney(r.total) },
          { key: 'paid', label: 'المدفوع', tdClass: 'num text-emerald-600', render: r => U.fmtMoney(r.paid) },
          { key: 'remaining', label: 'المتبقي', tdClass: 'num text-amber-600', render: r => U.fmtMoney(r.remaining) },
          { key: 'paymentMethod', label: 'الدفع' },
          {
            key: '_act', label: 'إجراءات', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print',
            render: r => r.voided ? '<span class="badge badge-danger">ملغاة</span>' : `<div class="flex gap-1">
              ${UI.can('edit') ? `<button onclick="Mar3yUI.openPurchaseModal('${r.id}')" class="btn btn-secondary btn-sm">تعديل</button>` : ''}
              ${UI.can('void') ? `<button onclick="Mar3yUI.voidPurchaseUI('${r.id}')" class="btn btn-danger btn-sm">إلغاء</button>` : ''}
            </div>`
          }
        ]
      })}`;
  };

  UI.openPurchaseModal = (editId = '') => {
    const st = Store.getState();
    const p = editId ? st.purchases.find(x => x.id === editId) : null;
    const nextId = p ? p.id : ('PUR-' + (st.settings.nextPurchaseNum || 1001));
    UI.openModal(p ? `تعديل فاتورة شراء: ${p.id}` : 'فاتورة شراء جديدة', `<form onsubmit="Mar3yUI.savePurchaseUI(event,'${editId}')" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div><label class="erp-label">رقم الفاتورة *</label><input id="pur-id" value="${U.esc(nextId)}" ${p ? 'readonly' : ''} required class="erp-input num font-bold" /></div>
      <div><label class="erp-label">التاريخ *</label><input type="date" id="pur-date" value="${p?.date || U.todayISO()}" required class="erp-input num" /></div>
      <div><label class="erp-label">المورد</label><select id="pur-sup" class="erp-select"><option value="">-- اختر مورد --</option>${st.suppliers.map(s => `<option value="${s.id}" ${p?.supplierId === s.id ? 'selected' : ''}>${U.esc(s.name)}</option>`).join('')}</select></div>
      <div><label class="erp-label">الدورة</label><select id="pur-cyc" class="erp-select"><option value="">-- عام --</option>${st.cycles.map(c => `<option value="${c.id}" ${p?.cycleId === c.id ? 'selected' : ''}>${U.esc(c.name)}</option>`).join('')}</select></div>
      <div><label class="erp-label">التصنيف</label><select id="pur-cat" class="erp-select">${['أعلاف','كتاكيت','أدوية','مطهرات','مستلزمات','قطع غيار'].map(c => `<option ${p?.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <div><label class="erp-label">الصنف بالمخزن (يحدّث المتوسط المرجح)</label><select id="pur-item" class="erp-select"><option value="">-- بدون صنف مخزني --</option>${st.items.map(i => `<option value="${i.id}" ${p?.itemId === i.id ? 'selected' : ''}>${U.esc(i.name)} (${U.esc(i.unit)})</option>`).join('')}</select></div>
      <div><label class="erp-label">الكمية *</label><input type="number" step="0.1" min="0.1" id="pur-qty" value="${p?.qty || 1}" oninput="document.getElementById('pur-tot').value=(Number(this.value||0)*Number(document.getElementById('pur-price').value||0)).toFixed(2)" required class="erp-input num" /></div>
      <div><label class="erp-label">سعر الوحدة (EGP) *</label><input type="number" step="0.01" min="0" id="pur-price" value="${p?.unitPrice || 0}" oninput="document.getElementById('pur-tot').value=(Number(document.getElementById('pur-qty').value||0)*Number(this.value||0)).toFixed(2)" required class="erp-input num" /></div>
      <div><label class="erp-label">الإجمالي (EGP)</label><input id="pur-tot" value="${p ? p.total.toFixed(2) : '0.00'}" readonly class="erp-input num font-bold" /></div>
      <div><label class="erp-label">المدفوع الآن (EGP)</label><input type="number" step="0.01" min="0" id="pur-paid" value="${p?.paid ?? 0}" class="erp-input num" /></div>
      <div><label class="erp-label">طريقة الدفع</label><select id="pur-method" class="erp-select">${['خزنة','بنك','دفع مباشر من شريك','آجل'].map(m => `<option ${p?.paymentMethod === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
      <div><label class="erp-label">الحساب / الشريك الدافع</label><select id="pur-acc" class="erp-select">
        <option value="">-- تلقائي --</option>
        ${st.treasuries.map(t => `<option value="TR:${t.id}" ${p?.accountId === t.id ? 'selected' : ''}>خزنة: ${U.esc(t.name)}</option>`).join('')}
        ${st.banks.map(b => `<option value="BK:${b.id}" ${p?.accountId === b.id ? 'selected' : ''}>بنك: ${U.esc(b.bankName)}</option>`).join('')}
        ${st.partners.map(pr => `<option value="PR:${pr.id}" ${p?.partnerId === pr.id ? 'selected' : ''}>شريك: ${U.esc(pr.name)}</option>`).join('')}
      </select></div>
      <div class="sm:col-span-2"><label class="erp-label">ملاحظات</label><input id="pur-notes" value="${U.esc(p?.notes || '')}" class="erp-input" /></div>
      <div class="sm:col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ الفاتورة وتحديث كافة الوحدات</button></div>
    </form>`);
  };

  UI.savePurchaseUI = (e, editId = '') => {
    e.preventDefault();
    const rawAcc = document.getElementById('pur-acc').value;
    const accountId = rawAcc.startsWith('TR:') || rawAcc.startsWith('BK:') ? rawAcc.slice(3) : '';
    const partnerId = rawAcc.startsWith('PR:') ? rawAcc.slice(3) : '';
    const res = Tx.savePurchase(Store.getState(), {
      editId, id: document.getElementById('pur-id').value, date: document.getElementById('pur-date').value,
      supplierId: document.getElementById('pur-sup').value, cycleId: document.getElementById('pur-cyc').value,
      category: document.getElementById('pur-cat').value, itemId: document.getElementById('pur-item').value,
      qty: document.getElementById('pur-qty').value, unitPrice: document.getElementById('pur-price').value,
      paid: document.getElementById('pur-paid').value, paymentMethod: document.getElementById('pur-method').value,
      accountId, partnerId, notes: document.getElementById('pur-notes').value
    }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('purchase:saved'); UI.closeModal(true); UI.showToast('تم حفظ الفاتورة وتحديث المخزون والمورد والحسابات');
  };

  UI.voidPurchaseUI = (id) => {
    if (!UI.requireManagerPin('إلغاء فاتورة الشراء وعكس آثارها')) return;
    const res = Tx.voidPurchase(Store.getState(), id, prompt('سبب الإلغاء:', 'إلغاء فاتورة') || 'إلغاء', Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('purchase:voided'); UI.showToast('تم إلغاء الفاتورة وعكس آثار المخزون والشركاء والخزنة');
  };

  // ==================== 3. SALES (UNIVERSAL EDIT + VOID) ====================
  UI.renderSales = (container) => {
    const st = Store.getState();
    const active = st.sales.filter(s => !s.voided);
    container.innerHTML = `
      <div class="erp-card flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap gap-4 text-xs font-semibold">
          <span>إجمالي المبيعات النشطة: <strong class="num text-emerald-600">${U.fmtMoney(active.reduce((s, x) => s + x.total, 0))}</strong></span>
          <span>مستحق لدى العملاء: <strong class="num text-amber-600">${U.fmtMoney(active.reduce((s, x) => s + x.remaining, 0))}</strong></span>
        </div>
        ${UI.can('add') ? `<button onclick="Mar3yUI.openSaleModal()" class="btn btn-primary btn-sm">+ تسجيل نقلة بيع لحم / سبلة</button>` : ''}
      </div>
      ${UI.renderDataTable('tbl-sales', {
        exportName: 'المبيعات',
        rows: st.sales,
        columns: [
          { key: 'id', label: 'الرقم', tdClass: 'num font-bold' },
          { key: 'date', label: 'التاريخ', tdClass: 'num' },
          { key: 'cus', label: 'العميل', raw: r => st.customers.find(c => c.id === r.customerId)?.name || '-', render: r => U.esc(st.customers.find(c => c.id === r.customerId)?.name || '-') },
          { key: 'saleType', label: 'النوع' },
          { key: 'weightKg', label: 'العدد / الوزن', tdClass: 'num', render: r => `${r.birdsCount ? r.birdsCount + ' طائر • ' : ''}${U.fmtNum(r.weightKg, 1)} kg` },
          { key: 'total', label: 'الإجمالي', tdClass: 'num font-bold text-emerald-600', render: r => U.fmtMoney(r.total) },
          { key: 'paid', label: 'المحصل', tdClass: 'num', render: r => U.fmtMoney(r.paid) },
          { key: 'remaining', label: 'المتبقي', tdClass: 'num text-amber-600', render: r => U.fmtMoney(r.remaining) },
          {
            key: '_act', label: 'إجراءات', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print',
            render: r => r.voided ? '<span class="badge badge-danger">ملغاة</span>' : `<div class="flex gap-1">
              ${UI.can('edit') ? `<button onclick="Mar3yUI.openSaleModal('${r.id}')" class="btn btn-secondary btn-sm">تعديل</button>` : ''}
              ${UI.can('void') ? `<button onclick="Mar3yUI.voidSaleUI('${r.id}')" class="btn btn-danger btn-sm">إلغاء</button>` : ''}
            </div>`
          }
        ]
      })}`;
  };

  UI.openSaleModal = (editId = '') => {
    const st = Store.getState();
    const s = editId ? st.sales.find(x => x.id === editId) : null;
    const nextId = s ? s.id : ('SAL-' + (st.settings.nextSaleNum || 2001));
    UI.openModal(s ? `تعديل فاتورة بيع: ${s.id}` : 'فاتورة بيع / نقلة جديدة', `<form onsubmit="Mar3yUI.saveSaleUI(event,'${editId}')" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div><label class="erp-label">رقم الفاتورة *</label><input id="sal-id" value="${U.esc(nextId)}" ${s ? 'readonly' : ''} required class="erp-input num font-bold" /></div>
      <div><label class="erp-label">التاريخ *</label><input type="date" id="sal-date" value="${s?.date || U.todayISO()}" required class="erp-input num" /></div>
      <div><label class="erp-label">العميل / التاجر</label><select id="sal-cus" class="erp-select">${st.customers.map(c => `<option value="${c.id}" ${s?.customerId === c.id ? 'selected' : ''}>${U.esc(c.name)}</option>`).join('')}</select></div>
      <div><label class="erp-label">الدورة</label><select id="sal-cyc" class="erp-select">${st.cycles.map(c => `<option value="${c.id}" ${s?.cycleId === c.id ? 'selected' : ''}>${U.esc(c.name)}</option>`).join('')}</select></div>
      <div><label class="erp-label">نوع البيع</label><select id="sal-type" class="erp-select">${['لحم فراخ','سبلة ومخلفات'].map(t => `<option ${s?.saleType === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div><label class="erp-label">عدد الطيور</label><input type="number" min="0" id="sal-birds" value="${s?.birdsCount ?? 0}" class="erp-input num" /></div>
      <div><label class="erp-label">الوزن الكلي (كجم) *</label><input type="number" step="0.1" min="0.1" id="sal-wt" value="${s?.weightKg ?? 0}" oninput="document.getElementById('sal-tot').value=(Number(this.value||0)*Number(document.getElementById('sal-price').value||0)).toFixed(2)" required class="erp-input num" /></div>
      <div><label class="erp-label">سعر الكيلو (EGP) *</label><input type="number" step="0.01" min="0" id="sal-price" value="${s?.unitPrice ?? 76}" oninput="document.getElementById('sal-tot').value=(Number(document.getElementById('sal-wt').value||0)*Number(this.value||0)).toFixed(2)" required class="erp-input num" /></div>
      <div><label class="erp-label">الإجمالي (EGP)</label><input id="sal-tot" value="${s ? s.total.toFixed(2) : '0.00'}" readonly class="erp-input num font-bold" /></div>
      <div><label class="erp-label">المحصل الآن (EGP)</label><input type="number" step="0.01" min="0" id="sal-paid" value="${s?.paid ?? 0}" class="erp-input num" /></div>
      <div><label class="erp-label">طريقة التحصيل</label><select id="sal-method" class="erp-select">${['خزنة','بنك','آجل'].map(m => `<option ${s?.paymentMethod === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
      <div><label class="erp-label">الحساب</label><select id="sal-acc" class="erp-select"><option value="">-- تلقائي --</option>${st.treasuries.map(t => `<option value="${t.id}" ${s?.accountId === t.id ? 'selected' : ''}>خزنة: ${U.esc(t.name)}</option>`).join('')}${st.banks.map(b => `<option value="${b.id}" ${s?.accountId === b.id ? 'selected' : ''}>بنك: ${U.esc(b.bankName)}</option>`).join('')}</select></div>
      <div class="sm:col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ الفاتورة</button></div>
    </form>`);
  };

  UI.saveSaleUI = (e, editId = '') => {
    e.preventDefault();
    const res = Tx.saveSale(Store.getState(), {
      editId, id: document.getElementById('sal-id').value, date: document.getElementById('sal-date').value,
      customerId: document.getElementById('sal-cus').value, cycleId: document.getElementById('sal-cyc').value,
      saleType: document.getElementById('sal-type').value, birdsCount: document.getElementById('sal-birds').value,
      weightKg: document.getElementById('sal-wt').value, unitPrice: document.getElementById('sal-price').value,
      paid: document.getElementById('sal-paid').value, paymentMethod: document.getElementById('sal-method').value,
      accountId: document.getElementById('sal-acc').value
    }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('sale:saved'); UI.closeModal(true); UI.showToast('تم حفظ فاتورة البيع وتحديث أرصدة العميل والدورة');
  };

  UI.voidSaleUI = (id) => {
    if (!UI.requireManagerPin('إلغاء فاتورة البيع')) return;
    const res = Tx.voidSale(Store.getState(), id, prompt('سبب الإلغاء:', 'إلغاء بيع') || 'إلغاء', Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('sale:voided'); UI.showToast('تم إلغاء فاتورة البيع وعكس أثرها');
  };

  // ==================== 4. EXPENSES & REVENUES (UNIVERSAL EDIT + VOID) ====================
  UI.renderExpenses = (container) => {
    const st = Store.getState();
    const active = st.expenses.filter(e => !e.voided);
    container.innerHTML = `
      <div class="erp-card flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap gap-4 text-xs font-semibold">
          <span>تشغيلية: <strong class="num text-red-600">${U.fmtMoney(active.filter(x => !x.isCapex).reduce((s, x) => s + x.amount, 0))}</strong></span>
          <span>تأسيسية / أصول: <strong class="num text-amber-600">${U.fmtMoney(active.filter(x => x.isCapex).reduce((s, x) => s + x.amount, 0))}</strong></span>
        </div>
        ${UI.can('add') ? `<button onclick="Mar3yUI.openExpenseModal()" class="btn btn-primary btn-sm">+ تسجيل مصروف</button>` : ''}
      </div>
      ${UI.renderDataTable('tbl-expenses', {
        exportName: 'المصروفات',
        rows: st.expenses,
        columns: [
          { key: 'date', label: 'التاريخ', tdClass: 'num' },
          { key: 'category', label: 'التصنيف', tdClass: 'font-semibold' },
          { key: 'isCapex', label: 'النوع', render: r => `<span class="badge ${r.isCapex ? 'badge-warn' : 'badge-neutral'}">${r.isCapex ? 'تأسيسي' : 'تشغيلي'}</span>` },
          { key: 'description', label: 'البيان' },
          { key: 'amount', label: 'المبلغ', tdClass: 'num font-bold text-red-600', render: r => U.fmtMoney(r.amount) },
          { key: 'paymentMethod', label: 'الدفع' },
          {
            key: '_act', label: 'إجراءات', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print',
            render: r => r.voided ? '<span class="badge badge-danger">ملغى</span>' : `<div class="flex gap-1">
              ${UI.can('edit') ? `<button onclick="Mar3yUI.openExpenseModal('${r.id}')" class="btn btn-secondary btn-sm">تعديل</button>` : ''}
              ${UI.can('void') ? `<button onclick="Mar3yUI.voidExpenseUI('${r.id}')" class="btn btn-danger btn-sm">إلغاء</button>` : ''}
            </div>`
          }
        ]
      })}`;
  };

  UI.openExpenseModal = (editId = '') => {
    const st = Store.getState();
    const ex = editId ? st.expenses.find(x => x.id === editId) : null;
    UI.openModal(ex ? 'تعديل مصروف' : 'تسجيل مصروف جديد', `<form onsubmit="Mar3yUI.saveExpenseUI(event,'${editId}')" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div><label class="erp-label">التاريخ *</label><input type="date" id="ex-date" value="${ex?.date || U.todayISO()}" required class="erp-input num" /></div>
      <div><label class="erp-label">التصنيف</label><select id="ex-cat" class="erp-select">${st.settings.expenseCategories.map(c => `<option ${ex?.category === c ? 'selected' : ''}>${U.esc(c)}</option>`).join('')}</select></div>
      <div class="sm:col-span-2"><label class="erp-label">البيان *</label><input id="ex-desc" value="${U.esc(ex?.description || '')}" required class="erp-input" /></div>
      <div><label class="erp-label">المبلغ (EGP) *</label><input type="number" step="0.01" min="0.01" id="ex-amt" value="${ex?.amount || ''}" required class="erp-input num font-bold" /></div>
      <div><label class="erp-label">الدورة</label><select id="ex-cyc" class="erp-select"><option value="">-- عام --</option>${st.cycles.map(c => `<option value="${c.id}" ${ex?.cycleId === c.id ? 'selected' : ''}>${U.esc(c.name)}</option>`).join('')}</select></div>
      <div><label class="erp-label">طريقة الدفع</label><select id="ex-method" class="erp-select">${['خزنة','بنك','دفع مباشر من شريك'].map(m => `<option ${ex?.paymentMethod === m ? 'selected' : ''}>${m}</option>`).join('')}</select></div>
      <div><label class="erp-label">الحساب / الشريك الدافع</label><select id="ex-acc" class="erp-select">
        <option value="">-- تلقائي --</option>
        ${st.treasuries.map(t => `<option value="TR:${t.id}" ${ex?.accountId === t.id ? 'selected' : ''}>خزنة: ${U.esc(t.name)}</option>`).join('')}
        ${st.banks.map(b => `<option value="BK:${b.id}" ${ex?.accountId === b.id ? 'selected' : ''}>بنك: ${U.esc(b.bankName)}</option>`).join('')}
        ${st.partners.map(p => `<option value="PR:${p.id}" ${ex?.partnerId === p.id ? 'selected' : ''}>شريك: ${U.esc(p.name)}</option>`).join('')}
      </select></div>
      <div class="sm:col-span-2"><label class="flex items-center gap-2 font-semibold cursor-pointer p-2.5 rounded-lg" style="background:var(--bg-subtle);"><input type="checkbox" id="ex-capex" ${ex?.isCapex ? 'checked' : ''} class="accent-emerald-600" /> مصروف تأسيسي / معدات (يُفصل عن تكلفة تشغيل الدورة)</label></div>
      <div class="sm:col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ المصروف</button></div>
    </form>`);
  };

  UI.saveExpenseUI = (e, editId = '') => {
    e.preventDefault();
    const rawAcc = document.getElementById('ex-acc').value;
    const res = Tx.saveExpense(Store.getState(), {
      editId, date: document.getElementById('ex-date').value, category: document.getElementById('ex-cat').value,
      description: document.getElementById('ex-desc').value, amount: document.getElementById('ex-amt').value,
      cycleId: document.getElementById('ex-cyc').value, paymentMethod: document.getElementById('ex-method').value,
      accountId: (rawAcc.startsWith('TR:') || rawAcc.startsWith('BK:')) ? rawAcc.slice(3) : '',
      partnerId: rawAcc.startsWith('PR:') ? rawAcc.slice(3) : '',
      isCapex: document.getElementById('ex-capex').checked
    }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('expense:saved'); UI.closeModal(true); UI.showToast('تم حفظ المصروف وتحديث الأرصدة');
  };

  UI.voidExpenseUI = (id) => {
    if (!UI.requireManagerPin('إلغاء المصروف')) return;
    const res = Tx.voidExpense(Store.getState(), id, prompt('سبب الإلغاء:', 'تصحيح قيد') || 'إلغاء', Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('expense:voided'); UI.showToast('تم إلغاء المصروف وعكس أثره');
  };

  UI.renderRevenues = (container) => {
    const st = Store.getState();
    container.innerHTML = `
      <div class="erp-card flex justify-between items-center">
        <div class="text-xs font-semibold">إجمالي الإيرادات الأخرى: <strong class="num text-emerald-600">${U.fmtMoney(st.revenues.filter(r => !r.voided).reduce((s, x) => s + x.amount, 0))}</strong></div>
        ${UI.can('add') ? `<button onclick="Mar3yUI.openRevModal()" class="btn btn-primary btn-sm">+ تسجيل إيراد</button>` : ''}
      </div>
      ${UI.renderDataTable('tbl-revs', {
        exportName: 'الإيرادات',
        rows: st.revenues,
        columns: [
          { key: 'date', label: 'التاريخ', tdClass: 'num' },
          { key: 'name', label: 'البيان', tdClass: 'font-semibold' },
          { key: 'amount', label: 'المبلغ', tdClass: 'num font-bold text-emerald-600', render: r => U.fmtMoney(r.amount) },
          { key: 'paymentMethod', label: 'طريقة التحصيل' },
          {
            key: '_act', label: 'إجراءات', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print',
            render: r => r.voided ? '<span class="badge badge-danger">ملغى</span>' : `<div class="flex gap-1">
              ${UI.can('edit') ? `<button onclick="Mar3yUI.openRevModal('${r.id}')" class="btn btn-secondary btn-sm">تعديل</button>` : ''}
              ${UI.can('void') ? `<button onclick="Mar3yUI.voidRevUI('${r.id}')" class="btn btn-danger btn-sm">إلغاء</button>` : ''}
            </div>`
          }
        ]
      })}`;
  };

  UI.openRevModal = (editId = '') => {
    const st = Store.getState(); const r = editId ? st.revenues.find(x => x.id === editId) : null;
    UI.openModal(r ? 'تعديل إيراد' : 'تسجيل إيراد آخر', `<form onsubmit="Mar3yUI.saveRevUI(event,'${editId}')" class="space-y-3">
      <div><label class="erp-label">البيان *</label><input id="rv-name" value="${U.esc(r?.name || '')}" required class="erp-input" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">المبلغ (EGP) *</label><input type="number" step="0.01" min="0.01" id="rv-amt" value="${r?.amount || ''}" required class="erp-input num" /></div>
        <div><label class="erp-label">التاريخ</label><input type="date" id="rv-date" value="${r?.date || U.todayISO()}" class="erp-input num" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">التحصيل</label><select id="rv-method" class="erp-select"><option ${r?.paymentMethod==='خزنة'?'selected':''}>خزنة</option><option ${r?.paymentMethod==='بنك'?'selected':''}>بنك</option></select></div>
        <div><label class="erp-label">الدورة</label><select id="rv-cyc" class="erp-select"><option value="">-- عام --</option>${st.cycles.map(c => `<option value="${c.id}" ${r?.cycleId === c.id ? 'selected' : ''}>${U.esc(c.name)}</option>`).join('')}</select></div>
      </div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ</button></div>
    </form>`, 'max-w-lg');
  };
  UI.saveRevUI = (e, editId = '') => {
    e.preventDefault();
    const res = Tx.saveRevenue(Store.getState(), { editId, name: document.getElementById('rv-name').value, amount: document.getElementById('rv-amt').value, date: document.getElementById('rv-date').value, paymentMethod: document.getElementById('rv-method').value, cycleId: document.getElementById('rv-cyc').value }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('revenue:saved'); UI.closeModal(true); UI.showToast('تم حفظ الإيراد');
  };
  UI.voidRevUI = (id) => {
    if (!UI.requireManagerPin('إلغاء الإيراد')) return;
    const res = Tx.voidRevenue(Store.getState(), id, 'إلغاء', Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('revenue:voided'); UI.showToast('تم إلغاء الإيراد');
  };

  // ==================== 5. SUPPLIERS & CUSTOMERS ====================
  UI.renderParties = (container, kind) => {
    const st = Store.getState(); const isSup = kind === 'supplier';
    const arr = isSup ? st.suppliers : st.customers;
    container.innerHTML = `
      <div class="erp-card flex justify-between items-center">
        <div class="text-xs font-semibold">إجمالي الأرصدة: <strong class="num">${U.fmtMoney(isSup ? Fin.getTotalSuppliersBalance(st) : Fin.getTotalCustomersBalance(st))}</strong></div>
        ${UI.can('add') ? `<button onclick="Mar3yUI.openPartyModal('${kind}')" class="btn btn-primary btn-sm">+ إضافة ${isSup ? 'مورد' : 'عميل'}</button>` : ''}
      </div>
      ${UI.renderDataTable('tbl-' + kind, {
        exportName: isSup ? 'الموردون' : 'العملاء',
        rows: arr.map(x => ({ ...x, bal: isSup ? Fin.getSupplierBalance(st, x.id) : Fin.getCustomerBalance(st, x.id) })),
        columns: [
          { key: 'code', label: 'الكود', tdClass: 'num font-semibold' },
          { key: 'name', label: 'الاسم', tdClass: 'font-semibold' },
          { key: 'phone', label: 'الهاتف', tdClass: 'num' },
          { key: 'bal', label: 'الرصيد الحالي', tdClass: 'num font-bold', render: r => U.fmtMoney(r.bal) },
          {
            key: '_act', label: 'إجراءات', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print',
            render: r => `<div class="flex gap-1">
              ${UI.can('add') ? `<button onclick="Mar3yUI.openPartyPayModal('${kind}','${r.id}')" class="btn btn-primary btn-sm">${isSup ? 'سداد' : 'تحصيل'}</button>` : ''}
              <button onclick="Mar3yUI.openPartyStatementDrawer('${kind}','${r.id}')" class="btn btn-secondary btn-sm">كشف حساب</button>
            </div>`
          }
        ]
      })}`;
  };

  UI.openPartyModal = (kind) => {
    const isSup = kind === 'supplier';
    UI.openModal(`إضافة ${isSup ? 'مورد' : 'عميل'}`, `<form onsubmit="Mar3yUI.savePartyUI(event,'${kind}')" class="space-y-3">
      <div><label class="erp-label">الاسم *</label><input id="pt-name" required class="erp-input" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">الهاتف</label><input id="pt-phone" class="erp-input num" /></div>
        <div><label class="erp-label">رصيد افتتاحي (EGP)</label><input type="number" step="0.01" id="pt-open" value="0" class="erp-input num" /></div>
      </div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ</button></div>
    </form>`, 'max-w-md');
  };
  UI.savePartyUI = (e, kind) => {
    e.preventDefault(); const st = Store.getState(); const isSup = kind === 'supplier'; const arr = isSup ? st.suppliers : st.customers;
    arr.push({ id: U.uid(isSup ? 'SUP' : 'CUS'), code: (isSup ? 'SUP-' : 'CUS-') + (arr.length + 1), name: document.getElementById('pt-name').value.trim(), phone: document.getElementById('pt-phone').value.trim(), openingBalance: Number(document.getElementById('pt-open').value || 0) });
    Store.commit('party:saved'); UI.closeModal(true); UI.showToast('تم الحفظ');
  };
  UI.openPartyPayModal = (kind, partyId) => {
    const st = Store.getState(); const isSup = kind === 'supplier';
    const p = (isSup ? st.suppliers : st.customers).find(x => x.id === partyId);
    UI.openModal(`${isSup ? 'سداد دفعة لمورد' : 'تحصيل دفعة من عميل'}: ${p?.name}`, `<form onsubmit="Mar3yUI.savePartyPayUI(event,'${kind}','${partyId}')" class="space-y-3">
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">المبلغ (EGP) *</label><input type="number" step="0.01" min="0.01" id="pp-amt" required class="erp-input num font-bold" /></div>
        <div><label class="erp-label">التاريخ</label><input type="date" id="pp-date" value="${U.todayISO()}" class="erp-input num" /></div>
      </div>
      <div><label class="erp-label">الطريقة</label><select id="pp-method" class="erp-select"><option>خزنة</option><option>بنك</option></select></div>
      <div><label class="erp-label">ملاحظات</label><input id="pp-notes" class="erp-input" /></div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">اعتماد الدفعة</button></div>
    </form>`, 'max-w-md');
  };
  UI.savePartyPayUI = (e, kind, partyId) => {
    e.preventDefault();
    const res = Tx.savePartyPayment(Store.getState(), { kind, partyId, amount: document.getElementById('pp-amt').value, date: document.getElementById('pp-date').value, method: document.getElementById('pp-method').value, notes: document.getElementById('pp-notes').value }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('partyPay:saved'); UI.closeModal(true); UI.showToast('تم تسجيل الدفعة وتحديث الرصيد');
  };
  UI.openPartyStatementDrawer = (kind, partyId) => {
    const st = Store.getState(); const isSup = kind === 'supplier';
    const p = (isSup ? st.suppliers : st.customers).find(x => x.id === partyId);
    const docs = isSup ? st.purchases.filter(x => !x.voided && x.supplierId === partyId) : st.sales.filter(x => !x.voided && x.customerId === partyId);
    const pays = (st.partyPayments || []).filter(x => !x.voided && x.kind === kind && x.partyId === partyId);
    UI.openDrawer(`كشف حساب: ${p?.name}`, `
      <div class="space-y-3">
        <div class="erp-card p-3 flex justify-between font-bold"><span>الرصيد القائم:</span><span class="num">${U.fmtMoney(isSup ? Fin.getSupplierBalance(st, partyId) : Fin.getCustomerBalance(st, partyId))}</span></div>
        <div class="erp-card-flush"><table class="erp-table"><thead><tr><th>التاريخ</th><th>البيان</th><th>القيمة</th><th>مسدد/محصل</th></tr></thead><tbody>
          ${docs.map(d => `<tr><td class="num">${d.date}</td><td>${U.esc(d.id)}</td><td class="num">${U.fmtMoney(d.total)}</td><td class="num">${U.fmtMoney(d.paid)}</td></tr>`).join('')}
          ${pays.map(pm => `<tr><td class="num">${pm.date}</td><td>دفعة (${U.esc(pm.method)})</td><td>-</td><td class="num font-bold text-emerald-600">${U.fmtMoney(pm.amount)}</td></tr>`).join('')}
        </tbody></table></div>
      </div>`);
  };

  // ==================== 6. TREASURY, BANKS, CHEQUES & RECURRING ====================
  UI.renderTreasury = (container) => {
    const st = Store.getState();
    container.innerHTML = `
      <div class="erp-card flex flex-wrap justify-between items-center gap-2">
        <div class="text-xs font-semibold">إجمالي الخزائن: <strong class="num text-emerald-600">${U.fmtMoney(Fin.getTotalTreasuryBalance(st))}</strong></div>
        ${UI.can('add') ? `<div class="flex gap-2"><button onclick="Mar3yUI.openTransferModal()" class="btn btn-secondary btn-sm">تحويل خزنة ⇄ بنك</button><button onclick="Mar3yUI.openManualCashModal('treasury')" class="btn btn-primary btn-sm">+ حركة خزنة يدوية</button></div>` : ''}
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">${st.treasuries.map(t => UI.kpiCard({ label: t.name, value: U.fmtMoney(Fin.getTreasuryBalance(st, t.id)), icon: 'wallet', tone: 'brand' })).join('')}</div>
      ${UI.renderDataTable('tbl-tr', {
        exportName: 'حركات_الخزنة', rows: st.treasuryTx,
        columns: [
          { key: 'date', label: 'التاريخ', tdClass: 'num' },
          { key: 'type', label: 'النوع', render: r => `<span class="badge ${['قبض','إيداع','تحويل وارد'].includes(r.type)?'badge-success':'badge-danger'}">${U.esc(r.type)}</span>` },
          { key: 'party', label: 'الطرف / البيان', render: r => `${U.esc(r.party || '')} — ${U.esc(r.notes || '')}` },
          { key: 'amount', label: 'المبلغ', tdClass: 'num font-bold', render: r => U.fmtMoney(r.amount) },
          { key: 'ref', label: 'المرجع', tdClass: 'num text-[11px]' },
          { key: '_act', label: 'إجراء', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print', render: r => r.voided ? '<span class="badge badge-danger">ملغى</span>' : (r.ref ? '<span class="text-[10.5px]" style="color:var(--text-muted);">مرتبط بسجل</span>' : (UI.can('void') ? `<button onclick="Mar3yUI.voidCashTxUI('treasury','${r.id}')" class="btn btn-danger btn-sm">إلغاء</button>` : '-')) }
        ]
      })}`;
  };

  UI.renderBanks = (container) => {
    const st = Store.getState();
    container.innerHTML = `
      <div class="erp-card flex flex-wrap justify-between items-center gap-2">
        <div class="text-xs font-semibold">إجمالي البنوك: <strong class="num text-blue-600">${U.fmtMoney(Fin.getTotalBankBalance(st))}</strong></div>
        ${UI.can('add') ? `<div class="flex gap-2"><button onclick="Mar3yUI.openTransferModal()" class="btn btn-secondary btn-sm">تحويل خزنة ⇄ بنك</button><button onclick="Mar3yUI.openBankModal()" class="btn btn-secondary btn-sm">+ حساب بنكي</button><button onclick="Mar3yUI.openManualCashModal('bank')" class="btn btn-primary btn-sm">+ حركة بنكية</button></div>` : ''}
      </div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">${st.banks.map(b => UI.kpiCard({ label: `${b.bankName} — ${b.accountName}`, value: U.fmtMoney(Fin.getBankBalance(st, b.id)), icon: 'landmark', tone: 'info' })).join('')}</div>
      ${UI.renderDataTable('tbl-bk', {
        exportName: 'حركات_البنوك', rows: st.bankTx,
        columns: [
          { key: 'date', label: 'التاريخ', tdClass: 'num' },
          { key: 'type', label: 'النوع' },
          { key: 'party', label: 'الطرف / البيان', render: r => `${U.esc(r.party || '')} — ${U.esc(r.notes || '')}` },
          { key: 'amount', label: 'المبلغ', tdClass: 'num font-bold', render: r => U.fmtMoney(r.amount) },
          { key: 'ref', label: 'المرجع', tdClass: 'num text-[11px]' }
        ]
      })}`;
  };

  UI.openManualCashModal = (kind) => {
    const st = Store.getState(); const isTr = kind === 'treasury';
    UI.openModal(isTr ? 'حركة خزنة يدوية' : 'حركة بنكية يدوية', `<form onsubmit="Mar3yUI.saveManualCashUI(event,'${kind}')" class="space-y-3">
      <div><label class="erp-label">الحساب</label><select id="mc-acc" class="erp-select">${(isTr ? st.treasuries : st.banks).map(x => `<option value="${x.id}">${U.esc(isTr ? x.name : x.bankName)}</option>`).join('')}</select></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">النوع</label><select id="mc-type" class="erp-select">${isTr ? '<option value="قبض">قبض</option><option value="صرف">صرف</option>' : '<option value="إيداع">إيداع</option><option value="سحب">سحب</option>'}</select></div>
        <div><label class="erp-label">المبلغ (EGP) *</label><input type="number" step="0.01" min="0.01" id="mc-amt" required class="erp-input num" /></div>
      </div>
      <div><label class="erp-label">البيان *</label><input id="mc-notes" required class="erp-input" /></div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ</button></div>
    </form>`, 'max-w-md');
  };
  UI.saveManualCashUI = (e, kind) => {
    e.preventDefault();
    const res = Tx.saveManualCashTx(Store.getState(), kind, { accountId: document.getElementById('mc-acc').value, type: document.getElementById('mc-type').value, amount: document.getElementById('mc-amt').value, notes: document.getElementById('mc-notes').value }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('cash:saved'); UI.closeModal(true); UI.showToast('تم تسجيل الحركة النقدية');
  };
  UI.voidCashTxUI = (kind, id) => {
    if (!UI.requireManagerPin('إلغاء الحركة النقدية')) return;
    const res = Tx.voidManualCashTx(Store.getState(), kind, id, 'إلغاء', Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('cash:voided'); UI.showToast('تم إلغاء الحركة');
  };
  UI.openBankModal = () => {
    UI.openModal('إضافة حساب بنكي', `<form onsubmit="Mar3yUI.saveBankUI(event)" class="space-y-3">
      <div><label class="erp-label">اسم البنك *</label><input id="bk-name" required class="erp-input" /></div>
      <div><label class="erp-label">اسم الحساب *</label><input id="bk-acc" required class="erp-input" /></div>
      <div><label class="erp-label">الرصيد الافتتاحي</label><input type="number" step="0.01" id="bk-open" value="0" class="erp-input num" /></div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ</button></div>
    </form>`, 'max-w-md');
  };
  UI.saveBankUI = (e) => {
    e.preventDefault(); const st = Store.getState();
    st.banks.push({ id: U.uid('BNK'), bankName: document.getElementById('bk-name').value.trim(), accountName: document.getElementById('bk-acc').value.trim(), openingBalance: Number(document.getElementById('bk-open').value || 0) });
    Store.commit('bank:added'); UI.closeModal(true); UI.showToast('تم إضافة الحساب البنكي');
  };
  UI.openTransferModal = () => {
    const st = Store.getState();
    UI.openModal('تحويل بين الخزنة والبنك', `<form onsubmit="Mar3yUI.saveTransferUI(event)" class="space-y-3">
      <div><label class="erp-label">الاتجاه</label><select id="trf-dir" class="erp-select"><option value="t2b">من الخزنة إلى البنك</option><option value="b2t">من البنك إلى الخزنة</option></select></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">الخزنة</label><select id="trf-tr" class="erp-select">${st.treasuries.map(t => `<option value="${t.id}">${U.esc(t.name)}</option>`).join('')}</select></div>
        <div><label class="erp-label">البنك</label><select id="trf-bk" class="erp-select">${st.banks.map(b => `<option value="${b.id}">${U.esc(b.bankName)}</option>`).join('')}</select></div>
      </div>
      <div><label class="erp-label">المبلغ (EGP) *</label><input type="number" step="0.01" min="0.01" id="trf-amt" required class="erp-input num" /></div>
      <div><label class="erp-label">ملاحظات</label><input id="trf-notes" class="erp-input" /></div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">تنفيذ التحويل</button></div>
    </form>`, 'max-w-md');
  };
  UI.saveTransferUI = (e) => {
    e.preventDefault();
    const res = Tx.saveTransfer(Store.getState(), { direction: document.getElementById('trf-dir').value, treasuryId: document.getElementById('trf-tr').value, bankId: document.getElementById('trf-bk').value, amount: document.getElementById('trf-amt').value, notes: document.getElementById('trf-notes').value }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('transfer:saved'); UI.closeModal(true); UI.showToast('تم تنفيذ التحويل بنجاح');
  };

  UI.renderCheques = (container) => {
    const st = Store.getState(); const ch = Fin.getPendingChequesTotal(st);
    container.innerHTML = `
      <div class="erp-card flex flex-wrap justify-between items-center gap-3">
        <div class="flex gap-4 text-xs font-semibold"><span>واردة معلقة: <strong class="num text-emerald-600">${U.fmtMoney(ch.inPending)}</strong></span><span>صادرة معلقة: <strong class="num text-red-600">${U.fmtMoney(ch.outPending)}</strong></span></div>
        ${UI.can('add') ? `<div class="flex gap-2"><button onclick="Mar3yUI.openChequeModal('in')" class="btn btn-primary btn-sm">+ شيك وارد</button><button onclick="Mar3yUI.openChequeModal('out')" class="btn btn-secondary btn-sm">+ شيك صادر</button></div>` : ''}
      </div>
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${[['in','الشيكات الواردة (من عملاء)', st.chequesIn], ['out','الشيكات الصادرة (لموردين)', st.chequesOut]].map(([dir, lbl, arr]) => `
          <div class="erp-card-flush"><div class="p-3 font-bold text-xs border-b" style="background:var(--bg-subtle);border-color:var(--border-subtle);">${lbl}</div>
          <div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>الرقم</th><th>الطرف</th><th>الاستحقاق</th><th>المبلغ</th><th>الحالة</th></tr></thead><tbody>
            ${arr.map(c => `<tr><td class="num font-semibold">${U.esc(c.no)}</td><td>${U.esc(c.party)}</td><td class="num">${U.esc(c.dueDate)}</td><td class="num font-bold">${U.fmtMoney(c.amount)}</td><td>${c.status==='معلق' ? `<button onclick="Mar3yUI.clearChequeUI('${dir}','${c.id}')" class="btn btn-primary btn-sm">${dir==='in'?'تحصيل':'صرف'}</button>` : `<span class="badge badge-success">${U.esc(c.status)}</span>`}</td></tr>`).join('') || '<tr><td colspan="5" class="p-5 text-center" style="color:var(--text-muted);">لا توجد شيكات</td></tr>'}
          </tbody></table></div></div>`).join('')}
      </div>`;
  };
  UI.openChequeModal = (dir) => {
    UI.openModal(dir === 'in' ? 'تسجيل شيك وارد' : 'تسجيل شيك صادر', `<form onsubmit="Mar3yUI.saveChequeUI(event,'${dir}')" class="space-y-3">
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">رقم الشيك *</label><input id="chq-no" required class="erp-input num" /></div>
        <div><label class="erp-label">تاريخ الاستحقاق *</label><input type="date" id="chq-due" value="${U.todayISO()}" required class="erp-input num" /></div>
      </div>
      <div><label class="erp-label">الطرف *</label><input id="chq-party" required class="erp-input" /></div>
      <div><label class="erp-label">المبلغ (EGP) *</label><input type="number" step="0.01" min="0.01" id="chq-amt" required class="erp-input num" /></div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ</button></div>
    </form>`, 'max-w-md');
  };
  UI.saveChequeUI = (e, dir) => {
    e.preventDefault(); const st = Store.getState();
    const obj = { id: U.uid('CHQ'), no: document.getElementById('chq-no').value.trim(), party: document.getElementById('chq-party').value.trim(), dueDate: document.getElementById('chq-due').value, amount: Number(document.getElementById('chq-amt').value || 0), status: 'معلق', voided: false };
    (dir === 'in' ? st.chequesIn : st.chequesOut).unshift(obj);
    Store.commit('cheque:saved'); UI.closeModal(true); UI.showToast('تم حفظ الشيك');
  };
  UI.clearChequeUI = (dir, id) => {
    const res = Tx.clearCheque(Store.getState(), dir, id, '', Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('cheque:cleared'); UI.showToast('تم تنفيذ الشيك وتحديث رصيد البنك');
  };

  UI.renderRecurring = (container) => {
    const st = Store.getState();
    container.innerHTML = `
      <div class="erp-card flex justify-between items-center">
        <div><h3 class="font-bold text-sm">المعاملات والمصروفات المتكررة (إيجار، إنترنت، اشتراكات)</h3><p class="text-xs" style="color:var(--text-muted);">قم بترحيل الاستحقاق الشهري بضغطة واحدة مع منع التكرار في نفس الشهر.</p></div>
        ${UI.can('add') ? `<button onclick="Mar3yUI.openRecurringModal()" class="btn btn-primary btn-sm">+ قاعدة متكررة جديدة</button>` : ''}
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        ${(st.recurringRules || []).map(r => `<div class="erp-card space-y-2">
          <div class="flex justify-between"><span class="badge badge-info">يوم ${r.dayOfMonth} من كل شهر</span><span class="text-[11px] num" style="color:var(--text-muted);">آخر ترحيل: ${r.lastGeneratedMonth || 'لم يُرحّل'}</span></div>
          <div class="font-bold text-sm">${U.esc(r.name)}</div>
          <div class="text-base font-bold num text-emerald-600">${U.fmtMoney(r.amount)} <span class="text-xs font-normal">(${U.esc(r.paymentMethod)})</span></div>
          <div class="flex gap-2 pt-1">
            <button onclick="Mar3yUI.postRecurringNow('${r.id}')" class="btn btn-primary btn-sm flex-1">ترحيل قيد الشهر الحالي</button>
            ${UI.can('delete') ? `<button onclick="Mar3yUI.deleteRecurring('${r.id}')" class="btn btn-danger btn-sm">حذف</button>` : ''}
          </div>
        </div>`).join('')}
      </div>`;
  };
  UI.openRecurringModal = () => {
    const st = Store.getState();
    UI.openModal('إضافة مصروف متكرر', `<form onsubmit="Mar3yUI.saveRecurringUI(event)" class="space-y-3">
      <div><label class="erp-label">الاسم *</label><input id="rec-name" required class="erp-input" placeholder="مثال: إيجار المزرعة" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">التصنيف</label><select id="rec-cat" class="erp-select">${st.settings.expenseCategories.map(c => `<option>${U.esc(c)}</option>`).join('')}</select></div>
        <div><label class="erp-label">المبلغ (EGP) *</label><input type="number" step="0.01" id="rec-amt" required class="erp-input num" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">يوم الاستحقاق بالشهر</label><input type="number" min="1" max="28" id="rec-day" value="1" class="erp-input num" /></div>
        <div><label class="erp-label">الدفع</label><select id="rec-method" class="erp-select"><option>خزنة</option><option>بنك</option></select></div>
      </div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ القاعدة</button></div>
    </form>`, 'max-w-md');
  };
  UI.saveRecurringUI = (e) => {
    e.preventDefault(); const st = Store.getState();
    st.recurringRules = st.recurringRules || [];
    st.recurringRules.unshift({ id: U.uid('REC'), name: document.getElementById('rec-name').value.trim(), category: document.getElementById('rec-cat').value, amount: Number(document.getElementById('rec-amt').value || 0), dayOfMonth: Number(document.getElementById('rec-day').value || 1), paymentMethod: document.getElementById('rec-method').value, active: true, lastGeneratedMonth: '' });
    Store.commit('recurring:saved'); UI.closeModal(true); UI.showToast('تم حفظ القاعدة المتكررة');
  };
  UI.postRecurringNow = (id) => {
    const st = Store.getState(); const r = st.recurringRules.find(x => x.id === id); if (!r) return;
    const ym = U.todayISO().slice(0, 7);
    if (r.lastGeneratedMonth === ym && !confirm('تم ترحيل هذا المصروف بالفعل خلال هذا الشهر. هل تريد ترحيله مجدداً؟')) return;
    const res = Tx.saveExpense(st, { date: U.todayISO(), category: r.category, description: `${r.name} (متكرر ${ym})`, amount: r.amount, paymentMethod: r.paymentMethod, isCapex: false }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    r.lastGeneratedMonth = ym;
    Store.commit('recurring:posted'); UI.showToast('تم ترحيل المصروف المتكرر وتحديث الأرصدة');
  };
  UI.deleteRecurring = (id) => { const st = Store.getState(); st.recurringRules = st.recurringRules.filter(x => x.id !== id); Store.commit('recurring:deleted'); };

  // ==================== 7. FINANCIAL INTELLIGENCE (CASH FLOW, BREAK-EVEN, SCENARIO SIMULATOR) ====================
  UI.renderFinancialIntel = (container) => {
    const st = Store.getState();
    const cf = Fin.getCashFlowForecast(st, cfHorizon);
    const be = Fin.calculateBreakEven(simParams);

    container.innerHTML = `
      <!-- 1. توقعات التدفق النقدي 7 / 30 / 90 يوم -->
      <div class="erp-card space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div><h3 class="font-bold text-sm">توقعات التدفق النقدي (Cash Flow Forecast)</h3><p class="text-xs" style="color:var(--text-muted);">تمييز واضح بين المبالغ المؤكدة والتدفقات التقديرية.</p></div>
          <div class="flex gap-1.5">${[7, 30, 90].map(d => `<button onclick="Mar3yUI.setCFHorizon(${d})" class="btn btn-sm ${cfHorizon === d ? 'btn-primary' : 'btn-secondary'}">${d} يوم</button>`).join('')}</div>
        </div>
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          ${UI.kpiCard({ label: 'السيولة الحالية', value: U.fmtMoney(cf.openingLiquidity), sub: `خزنة ${U.fmtNum(cf.currentCash,0)} • بنك ${U.fmtNum(cf.currentBank,0)}`, icon: 'wallet', tone: 'brand' })}
          ${UI.kpiCard({ label: 'تحصيلات مؤكدة (عملاء + شيكات)', value: U.fmtMoney(cf.confirmed.receivables + cf.confirmed.chequesIn), icon: 'arrow-down-left', tone: 'success' })}
          ${UI.kpiCard({ label: 'التزامات مؤكدة (موردين/رواتب/إيجار)', value: U.fmtMoney(cf.confirmed.payables + cf.confirmed.chequesOut + cf.confirmed.payroll + cf.confirmed.recurring), icon: 'arrow-up-right', tone: 'danger' })}
          ${UI.kpiCard({ label: `الرصيد المتوقع (${cfHorizon} يوم)`, value: U.fmtMoney(cf.estimated.endingBalance), sub: `المؤكد فقط: ${U.fmtMoney(cf.confirmed.endingBalance)}`, icon: 'line-chart', tone: cf.estimated.endingBalance >= 0 ? 'info' : 'danger' })}
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div class="p-3 rounded-xl border space-y-1" style="border-color:var(--border-subtle);background:var(--bg-subtle);">
            <div class="font-bold">البنود المؤكدة (Confirmed)</div>
            <div class="flex justify-between"><span>مستحقات موردين قائمة</span><strong class="num">${U.fmtMoney(cf.confirmed.payables)}</strong></div>
            <div class="flex justify-between"><span>شيكات صادرة خلال الفترة</span><strong class="num">${U.fmtMoney(cf.confirmed.chequesOut)}</strong></div>
            <div class="flex justify-between"><span>رواتب ومصروفات متكررة</span><strong class="num">${U.fmtMoney(cf.confirmed.payroll + cf.confirmed.recurring)}</strong></div>
            <div class="flex justify-between"><span>تحصيلات عملاء وشيكات واردة</span><strong class="num text-emerald-600">+${U.fmtMoney(cf.confirmed.receivables + cf.confirmed.chequesIn)}</strong></div>
          </div>
          <div class="p-3 rounded-xl border space-y-1" style="border-color:var(--border-subtle);background:var(--bg-subtle);">
            <div class="font-bold">البنود التقديرية (Estimates)</div>
            <div class="flex justify-between"><span>احتياج العلف المتوقع (${cf.estimated.feedNeedKg} كجم مقابل رصيد ${cf.estimated.currentFeedStockKg})</span><strong class="num text-amber-600">-${U.fmtMoney(cf.estimated.feedPurchaseCost)}</strong></div>
            <div class="flex justify-between"><span>إيرادات بيع دورات متوقعة خلال الفترة</span><strong class="num text-emerald-600">+${U.fmtMoney(cf.estimated.harvestRevenue)}</strong></div>
          </div>
        </div>
      </div>

      <!-- 2. حاسبة التعادل ومحاكاة السيناريوهات -->
      <div class="erp-card space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div><h3 class="font-bold text-sm">حاسبة نقطة التعادل ومحاكاة السيناريوهات (Break-Even & What-If Simulator)</h3></div>
          <div class="flex gap-2">
            <button onclick="Mar3yUI.loadActiveCycleToSim()" class="btn btn-secondary btn-sm">تحميل من الدورة النشطة</button>
            <button onclick="Mar3yUI.saveScenarioUI()" class="btn btn-primary btn-sm">حفظ السيناريو للمقارنة</button>
          </div>
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          ${[
            ['birdsPlaced','عدد الكتاكيت',1],['chickPrice','سعر الكتكوت',0.5],['mortalityPct','النافق %',0.5],
            ['avgWeightKg','متوسط الوزن (كجم)',0.05],['fcr','معامل FCR',0.02],['feedPricePerKg','سعر العلف (كجم)',0.5],
            ['sellingPricePerKg','سعر البيع (كجم)',0.5],['medCost','أدوية وتحصين',500],['elecFuelCost','كهرباء ووقود',500],
            ['laborCost','عمالة ورواتب',500],['rentAndFixed','إيجار وثابت',500],['otherOpex','مصاريف أخرى',500]
          ].map(([k, lbl, step]) => `<div><label class="erp-label">${lbl}</label><input type="number" step="${step}" value="${simParams[k]}" onchange="Mar3yUI.updateSimParam('${k}',this.value)" class="erp-input py-1.5 num text-xs" /></div>`).join('')}
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2">
          ${UI.kpiCard({ label: 'سعر التعادل (EGP/كجم)', value: U.fmtMoney(be.breakEvenPricePerKg), icon: 'target', tone: 'brand' })}
          ${UI.kpiCard({ label: 'وزن التعادل للطائر', value: `${be.breakEvenAvgWeightKg} كجم`, icon: 'scale', tone: 'info' })}
          ${UI.kpiCard({ label: 'رأس المال العامل المطلوب', value: U.fmtMoney(be.workingCapitalRequired), icon: 'wallet', tone: 'warn' })}
          ${UI.kpiCard({ label: 'الإيراد المتوقع', value: U.fmtMoney(be.revenue), sub: `${U.fmtNum(be.totalLiveKg,0)} كجم حي`, icon: 'trending-up', tone: 'neutral' })}
          ${UI.kpiCard({ label: 'هامش المساهمة / كجم', value: U.fmtMoney(be.contributionMarginPerKg), sub: `هامش إجمالي ${be.grossMarginPct}%`, icon: 'percent', tone: 'info' })}
          ${UI.kpiCard({ label: 'الربح / الخسارة المتوقعة', value: U.fmtMoney(be.estimatedResult), icon: 'calculator', tone: be.estimatedResult >= 0 ? 'success' : 'danger' })}
        </div>

        ${(st.scenarios || []).length ? `
          <div class="pt-2">
            <div class="font-bold text-xs mb-2">السيناريوهات المحفوظة للمقارنة</div>
            <div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>اسم السيناريو</th><th>سعر العلف</th><th>النافق %</th><th>سعر البيع</th><th>التعادل/كجم</th><th>التكلفة الكلية</th><th>النتيجة المتوقعة</th></tr></thead><tbody>
              ${st.scenarios.map(sc => `<tr><td class="font-semibold">${U.esc(sc.name)}</td><td class="num">${sc.params.feedPricePerKg}</td><td class="num">${sc.params.mortalityPct}%</td><td class="num">${sc.params.sellingPricePerKg}</td><td class="num font-bold">${U.fmtMoney(sc.result.breakEvenPricePerKg)}</td><td class="num">${U.fmtMoney(sc.result.totalCost)}</td><td class="num font-bold ${sc.result.estimatedResult>=0?'text-emerald-600':'text-red-600'}">${U.fmtMoney(sc.result.estimatedResult)}</td></tr>`).join('')}
            </tbody></table></div>
          </div>` : ''}
      </div>`;
  };
  UI.setCFHorizon = (d) => { cfHorizon = d; UI.renderCurrentSection(); };
  UI.updateSimParam = (k, v) => { simParams[k] = Number(v || 0); UI.renderCurrentSection(); };
  UI.loadActiveCycleToSim = () => {
    const st = Store.getState(); const c = st.cycles.find(x => x.status === 'نشطة') || st.cycles[0]; if (!c) return;
    const s = Prod.getCycleStats(st, c);
    simParams.birdsPlaced = c.initialCount || 5000; simParams.chickPrice = c.chickPrice || 32;
    simParams.mortalityPct = Math.max(3, s.mortPct || 5); simParams.fcr = s.economicFCR > 0.8 ? s.economicFCR : 1.55;
    simParams.rentAndFixed = c.allocatedRent || 12000; simParams.medCost = s.medCost || 10000; simParams.elecFuelCost = s.energyCost || 12000; simParams.laborCost = s.laborCost || 12000;
    UI.renderCurrentSection(); UI.showToast('تم تحميل بيانات الدورة النشطة في المحاكي');
  };
  UI.saveScenarioUI = () => {
    const name = prompt('اسم السيناريو:', `سيناريو علف ${simParams.feedPricePerKg} / بيع ${simParams.sellingPricePerKg}`);
    if (!name) return;
    const st = Store.getState(); st.scenarios = st.scenarios || [];
    st.scenarios.unshift({ id: U.uid('SCN'), name: name.trim(), params: U.deepClone(simParams), result: Fin.calculateBreakEven(simParams), createdAt: U.nowReadable() });
    Store.commit('scenario:saved'); UI.showToast('تم حفظ السيناريو');
  };

  // ==================== 8. MANAGEMENT FINANCIAL STATEMENTS & FIXED ASSETS ====================
  UI.renderStatements = (container) => {
    const st = Store.getState();
    const stmt = Fin.buildManagementStatements(st);
    const tabs = [
      ['income', 'قائمة الدخل الإدارية'], ['balance', 'الميزانية العمومية'],
      ['tb', 'ميزان المراجعة'], ['journal', 'اليومية العامة'], ['assets', 'الأصول الثابتة والإهلاك']
    ];

    let bodyHtml = '';
    if (activeStmtTab === 'income') {
      bodyHtml = `<div class="erp-card space-y-3">
        <h4 class="font-bold text-sm">قائمة الدخل الإدارية (Management Income Statement)</h4>
        <div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>الحساب</th><th>القيمة (EGP)</th></tr></thead><tbody>
          ${stmt.incomeStatement.revenues.map(r => `<tr><td class="font-semibold">${U.esc(r.account)}</td><td class="num text-emerald-600 font-bold">${U.fmtMoney(r.credit - r.debit)}</td></tr>`).join('')}
          <tr style="background:var(--bg-subtle);"><td class="font-bold">إجمالي الإيرادات</td><td class="num font-bold text-emerald-600">${U.fmtMoney(stmt.incomeStatement.totalRev)}</td></tr>
          ${stmt.incomeStatement.expenses.map(e => `<tr><td>${U.esc(e.account)}</td><td class="num text-red-600">(${U.fmtMoney(e.debit - e.credit)})</td></tr>`).join('')}
          <tr style="background:var(--bg-subtle);"><td class="font-bold">إجمالي المصروفات والتكاليف (شاملة تكلفة المخزون المستهلك والإهلاك)</td><td class="num font-bold text-red-600">(${U.fmtMoney(stmt.incomeStatement.totalExp)})</td></tr>
          <tr style="background:var(--brand-soft);color:var(--brand-soft-text);"><td class="font-bold text-sm">صافي نتيجة الفترة (إدارياً)</td><td class="num font-bold text-sm">${U.fmtMoney(stmt.incomeStatement.netIncome)}</td></tr>
        </tbody></table></div>
      </div>`;
    } else if (activeStmtTab === 'balance') {
      const bs = stmt.balanceSheet;
      bodyHtml = `<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="erp-card-flush"><div class="p-3 font-bold text-xs border-b" style="background:var(--bg-subtle);border-color:var(--border-subtle);">الأصول (Assets)</div>
          <table class="erp-table"><tbody>${bs.assets.map(a => `<tr><td>${U.esc(a.account)}</td><td class="num font-semibold">${U.fmtMoney(a.debit - a.credit)}</td></tr>`).join('')}
          <tr style="background:var(--brand-soft);color:var(--brand-soft-text);"><td class="font-bold">إجمالي الأصول</td><td class="num font-bold">${U.fmtMoney(bs.totalAssets)}</td></tr></tbody></table></div>
        <div class="erp-card-flush"><div class="p-3 font-bold text-xs border-b" style="background:var(--bg-subtle);border-color:var(--border-subtle);">الالتزامات وحقوق الملكية (Liabilities & Equity)</div>
          <table class="erp-table"><tbody>
          ${bs.liabilities.map(l => `<tr><td>${U.esc(l.account)}</td><td class="num">${U.fmtMoney(l.credit - l.debit)}</td></tr>`).join('')}
          ${bs.equity.map(eq => `<tr><td>${U.esc(eq.account)}</td><td class="num">${U.fmtMoney(eq.credit - eq.debit)}</td></tr>`).join('')}
          <tr><td>صافي نتيجة الفترة الجارية</td><td class="num">${U.fmtMoney(bs.currentPeriodIncome)}</td></tr>
          <tr style="background:var(--brand-soft);color:var(--brand-soft-text);"><td class="font-bold">إجمالي الالتزامات وحقوق الملكية</td><td class="num font-bold">${U.fmtMoney(bs.liabilitiesAndEquity)}</td></tr></tbody></table></div>
      </div>`;
    } else if (activeStmtTab === 'tb') {
      bodyHtml = `<div class="erp-card-flush"><div class="p-3 border-b flex justify-between items-center text-xs" style="background:var(--bg-subtle);border-color:var(--border-subtle);"><strong>ميزان المراجعة</strong><span class="badge ${stmt.isBalanced ? 'badge-success' : 'badge-danger'}">${stmt.isBalanced ? 'متزن ✓' : 'غير متزن'}</span></div>
        <div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>الحساب</th><th>التصنيف</th><th>مدين</th><th>دائن</th><th>رصيد مدين</th><th>رصيد دائن</th></tr></thead><tbody>
          ${stmt.trialBalance.map(r => `<tr><td class="font-semibold">${U.esc(r.account)}</td><td>${U.esc(r.accountType)}</td><td class="num">${U.fmtMoney(r.debit)}</td><td class="num">${U.fmtMoney(r.credit)}</td><td class="num">${r.debitBalance ? U.fmtMoney(r.debitBalance) : '-'}</td><td class="num">${r.creditBalance ? U.fmtMoney(r.creditBalance) : '-'}</td></tr>`).join('')}
          <tr style="background:var(--bg-subtle);"><td colspan="2" class="font-bold">الإجمالي</td><td class="num font-bold">${U.fmtMoney(stmt.tbTotalDebit)}</td><td class="num font-bold">${U.fmtMoney(stmt.tbTotalCredit)}</td><td colspan="2"></td></tr>
        </tbody></table></div></div>`;
    } else if (activeStmtTab === 'journal') {
      bodyHtml = `<div class="erp-card-flush"><div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>رقم القيد</th><th>التاريخ</th><th>المرجع</th><th>البيان</th><th>تفاصيل القيد (مدين / دائن)</th></tr></thead><tbody>
        ${stmt.journal.slice().reverse().map(j => `<tr><td class="num font-bold">${U.esc(j.entryNo)}</td><td class="num">${U.esc(j.date)}</td><td class="num text-[11px]">${U.esc(j.ref)}</td><td>${U.esc(j.description)}</td><td class="text-[11px]">${j.lines.map(l => `<div>${U.esc(l.account)}: ${l.debit ? `<span class="text-emerald-600 num">مدين ${U.fmtNum(l.debit)}</span>` : `<span class="text-amber-600 num">دائن ${U.fmtNum(l.credit)}</span>`}</div>`).join('')}</td></tr>`).join('')}
      </tbody></table></div></div>`;
    } else {
      bodyHtml = `<div class="space-y-3">
        <div class="flex justify-end">${UI.can('add') ? `<button onclick="Mar3yUI.openFixedAssetModal()" class="btn btn-primary btn-sm">+ إضافة أصل ثابت</button>` : ''}</div>
        ${UI.renderDataTable('tbl-assets', {
          exportName: 'الأصول_الثابتة', rows: st.fixedAssets || [],
          columns: [
            { key: 'name', label: 'الأصل', tdClass: 'font-semibold' },
            { key: 'category', label: 'الفئة' },
            { key: 'purchaseDate', label: 'تاريخ الشراء', tdClass: 'num' },
            { key: 'cost', label: 'التكلفة', tdClass: 'num font-bold', render: r => U.fmtMoney(r.cost) },
            { key: 'salvageValue', label: 'قيمة الخردة', tdClass: 'num', render: r => U.fmtMoney(r.salvageValue || 0) },
            { key: 'usefulLifeMonths', label: 'العمر (شهر)', tdClass: 'num' },
            { key: 'monthlyDep', label: 'الإهلاك الشهري', tdClass: 'num', raw: r => (r.cost - (r.salvageValue||0)) / Math.max(1, r.usefulLifeMonths||60), render: r => U.fmtMoney((r.cost - (r.salvageValue||0)) / Math.max(1, r.usefulLifeMonths||60)) }
          ]
        })}
      </div>`;
    }

    container.innerHTML = `
      <div class="erp-card text-xs" style="background:var(--status-info-bg);color:var(--status-info);">${U.esc(stmt.disclaimer)}</div>
      <div class="erp-card flex flex-wrap gap-1.5 no-print">${tabs.map(([id, lbl]) => `<button onclick="Mar3yUI.setStmtTab('${id}')" class="btn btn-sm ${activeStmtTab === id ? 'btn-primary' : 'btn-secondary'}">${lbl}</button>`).join('')}</div>
      ${bodyHtml}`;
  };
  UI.setStmtTab = (t) => { activeStmtTab = t; UI.renderCurrentSection(); };
  UI.openFixedAssetModal = () => {
    UI.openModal('إضافة أصل ثابت', `<form onsubmit="Mar3yUI.saveFixedAssetUI(event)" class="grid grid-cols-2 gap-3">
      <div class="col-span-2"><label class="erp-label">اسم الأصل *</label><input id="fa-name" required class="erp-input" /></div>
      <div><label class="erp-label">الفئة</label><input id="fa-cat" value="معدات تربية" class="erp-input" /></div>
      <div><label class="erp-label">تاريخ الشراء</label><input type="date" id="fa-date" value="${U.todayISO()}" class="erp-input num" /></div>
      <div><label class="erp-label">التكلفة (EGP) *</label><input type="number" id="fa-cost" required class="erp-input num" /></div>
      <div><label class="erp-label">قيمة الخردة</label><input type="number" id="fa-salv" value="0" class="erp-input num" /></div>
      <div><label class="erp-label">العمر الإنتاجي (شهر)</label><input type="number" id="fa-life" value="60" class="erp-input num" /></div>
      <div class="col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ</button></div>
    </form>`, 'max-w-lg');
  };
  UI.saveFixedAssetUI = (e) => {
    e.preventDefault(); const st = Store.getState(); st.fixedAssets = st.fixedAssets || [];
    st.fixedAssets.unshift({ id: U.uid('FA'), name: document.getElementById('fa-name').value.trim(), category: document.getElementById('fa-cat').value.trim(), purchaseDate: document.getElementById('fa-date').value, cost: Number(document.getElementById('fa-cost').value || 0), salvageValue: Number(document.getElementById('fa-salv').value || 0), usefulLifeMonths: Number(document.getElementById('fa-life').value || 60), status: 'نشط' });
    Store.commit('asset:saved'); UI.closeModal(true); UI.showToast('تم إضافة الأصل الثابت');
  };
})(window);
