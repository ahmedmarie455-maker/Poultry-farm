(function (root) {
  'use strict';
  const ERP = root.Mar3yERP;
  const U = ERP.Utils;
  const Store = ERP.Store;
  const Tx = ERP.Transactions;
  const Inv = ERP.Inventory;
  const Prod = ERP.Production;
  const UI = (root.Mar3yUI = root.Mar3yUI || {});

  // ==================== 1. WAREHOUSES & MWAC STOCK LEDGER ====================
  UI.renderWarehouses = (container) => {
    const st = Store.getState();
    container.innerHTML = `
      <div class="erp-card flex flex-wrap items-center justify-between gap-3">
        <div class="text-xs font-semibold">إجمالي تقييم المخزون (بالمتوسط المرجح المتحرك MWAC): <strong class="num text-emerald-600">${U.fmtMoney(Inv.getTotalStockValue(st))}</strong></div>
        ${UI.can('add') ? `<div class="flex flex-wrap gap-2">
          <button onclick="Mar3yUI.openStockAdjustModal()" class="btn btn-secondary btn-sm">تسوية جرد / تالف / هالك</button>
          <button onclick="Mar3yUI.openItemModal()" class="btn btn-primary btn-sm">+ صنف جديد</button>
        </div>` : ''}
      </div>
      ${UI.renderDataTable('tbl-items', {
        exportName: 'المخازن_والتقييم',
        rows: st.items,
        columns: [
          { key: 'code', label: 'الكود', tdClass: 'num font-semibold' },
          { key: 'name', label: 'الصنف', tdClass: 'font-semibold' },
          { key: 'category', label: 'الفئة' },
          { key: 'qty', label: 'الرصيد', tdClass: 'num font-bold', render: r => `<span class="${r.qty <= r.minQty ? 'text-red-600' : 'text-emerald-600'}">${U.fmtNum(r.qty, 1)} ${U.esc(r.unit)}</span>` },
          { key: 'unitCost', label: 'المتوسط المرجح', tdClass: 'num', render: r => U.fmtMoney(r.unitCost) },
          { key: 'val', label: 'القيمة', tdClass: 'num font-bold', raw: r => r.qty * r.unitCost, render: r => U.fmtMoney(r.qty * r.unitCost) },
          { key: 'batchNo', label: 'التشغيلة / الصلاحية', tdClass: 'num text-[11px]', render: r => `${U.esc(r.batchNo || '-')} • ${U.esc(r.expiryDate || '-')}` },
          {
            key: '_act', label: 'إجراءات', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print',
            render: r => `<button onclick="Mar3yUI.openItemLedgerDrawer('${r.id}')" class="btn btn-secondary btn-sm">حركة الصنف</button>`
          }
        ]
      })}`;
  };

  UI.openItemLedgerDrawer = (itemId) => {
    const st = Store.getState(); const it = st.items.find(x => x.id === itemId); if (!it) return;
    const ledger = Inv.getItemLedger(st, itemId);
    UI.openDrawer(`كارت الصنف (MWAC): ${it.name}`, `
      <div class="space-y-3">
        <div class="grid grid-cols-3 gap-2 text-xs">
          <div class="erp-card p-2.5"><div style="color:var(--text-muted);">الرصيد</div><strong class="num">${U.fmtNum(it.qty,1)} ${U.esc(it.unit)}</strong></div>
          <div class="erp-card p-2.5"><div style="color:var(--text-muted);">المتوسط المرجح</div><strong class="num">${U.fmtMoney(it.unitCost)}</strong></div>
          <div class="erp-card p-2.5"><div style="color:var(--text-muted);">القيمة</div><strong class="num">${U.fmtMoney(it.qty * it.unitCost)}</strong></div>
        </div>
        <div class="erp-card-flush"><table class="erp-table"><thead><tr><th>التاريخ</th><th>البيان</th><th>الكمية</th><th>التكلفة</th><th>الرصيد</th><th>المتوسط</th></tr></thead><tbody>
          ${ledger.map(row => `<tr><td class="num">${U.esc(row.date)}</td><td>${U.esc(row.label)}</td><td class="num font-bold ${row.direction==='IN'?'text-emerald-600':(row.direction==='OUT'?'text-red-600':'')}">${row.direction==='OUT'?'-':'+'}${U.fmtNum(row.qty,1)}</td><td class="num">${U.fmtNum(row.computedUnitCost ?? row.unitCost)}</td><td class="num font-semibold">${U.fmtNum(row.balanceQty,1)}</td><td class="num">${U.fmtNum(row.movingAvgCost)}</td></tr>`).join('')}
        </tbody></table></div>
      </div>`);
  };

  UI.openItemModal = () => {
    const st = Store.getState();
    UI.openModal('إضافة صنف مخزني جديد', `<form onsubmit="Mar3yUI.saveItemUI(event)" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div><label class="erp-label">اسم الصنف *</label><input id="it-name" required class="erp-input" /></div>
      <div><label class="erp-label">الفئة</label><select id="it-cat" class="erp-select">${['أعلاف','أدوية','تحصينات','مطهرات','معدات','قطع غيار','مستلزمات'].map(c => `<option>${c}</option>`).join('')}</select></div>
      <div><label class="erp-label">الوحدة</label><select id="it-unit" class="erp-select">${st.settings.units.map(u => `<option>${U.esc(u)}</option>`).join('')}</select></div>
      <div><label class="erp-label">الرصيد الافتتاحي</label><input type="number" step="0.1" id="it-qty" value="0" class="erp-input num" /></div>
      <div><label class="erp-label">تكلفة الوحدة الافتتاحية (EGP)</label><input type="number" step="0.01" id="it-cost" value="0" class="erp-input num" /></div>
      <div><label class="erp-label">الحد الأدنى للتنبيه</label><input type="number" id="it-min" value="10" class="erp-input num" /></div>
      <div><label class="erp-label">رقم التشغيلة (Batch)</label><input id="it-batch" class="erp-input num" /></div>
      <div><label class="erp-label">تاريخ الصلاحية</label><input type="date" id="it-exp" class="erp-input num" /></div>
      <div class="sm:col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ الصنف</button></div>
    </form>`);
  };
  UI.saveItemUI = (e) => {
    e.preventDefault(); const st = Store.getState();
    const qty = Number(document.getElementById('it-qty').value || 0), cost = Number(document.getElementById('it-cost').value || 0);
    st.items.push({ id: U.uid('ITM'), code: 'ITM-' + (st.items.length + 1), name: document.getElementById('it-name').value.trim(), category: document.getElementById('it-cat').value, unit: document.getElementById('it-unit').value, openingQty: qty, openingUnitCost: cost, qty, unitCost: cost, minQty: Number(document.getElementById('it-min').value || 0), batchNo: document.getElementById('it-batch').value.trim(), expiryDate: document.getElementById('it-exp').value, warehouseId: st.warehouses[0]?.id || 'WH-1' });
    Store.commit('item:added'); UI.closeModal(true); UI.showToast('تم إضافة الصنف بنجاح');
  };

  UI.openStockAdjustModal = () => {
    const st = Store.getState(); if (!st.items.length) return UI.showToast('أضف أصنافاً أولاً.', 'warning');
    UI.openModal('تسوية جرد / تالف / منتهي الصلاحية', `<form onsubmit="Mar3yUI.saveStockAdjUI(event)" class="space-y-3">
      <div><label class="erp-label">الصنف *</label><select id="sa-item" class="erp-select">${st.items.map(i => `<option value="${i.id}">${U.esc(i.name)} (رصيد: ${U.fmtNum(i.qty,1)} ${U.esc(i.unit)})</option>`).join('')}</select></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">نوع التسوية</label><select id="sa-type" class="erp-select"><option value="هالك / تالف (خصم)">هالك / تالف (خصم)</option><option value="منتهي الصلاحية (خصم)">منتهي الصلاحية (خصم)</option><option value="صرف يدوي (خصم)">صرف يدوي (خصم)</option><option value="تسوية جرد بالزيادة (إضافة)">تسوية جرد بالزيادة (إضافة)</option></select></div>
        <div><label class="erp-label">الكمية *</label><input type="number" step="0.1" min="0.1" id="sa-qty" required class="erp-input num" /></div>
      </div>
      <div><label class="erp-label">السبب / الملاحظات *</label><input id="sa-notes" required class="erp-input" /></div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">اعتماد التسوية</button></div>
    </form>`, 'max-w-md');
  };
  UI.saveStockAdjUI = (e) => {
    e.preventDefault();
    const res = Tx.saveStockAdjustment(Store.getState(), { itemId: document.getElementById('sa-item').value, type: document.getElementById('sa-type').value, qty: document.getElementById('sa-qty').value, notes: document.getElementById('sa-notes').value }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('stock:adjusted'); UI.closeModal(true); UI.showToast('تم اعتماد التسوية وإعادة التقييم');
  };

  // ==================== 2. ENVIRONMENTAL MONITORING ====================
  UI.renderEnvironment = (container) => {
    const st = Store.getState();
    const logs = (st.envLogs || []).slice().sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`));
    const latest = logs[0];
    container.innerHTML = `
      <div class="erp-card flex flex-wrap justify-between items-center gap-3">
        <div><h3 class="font-bold text-sm">مراقبة البيئة والمناخ والتهوية (Environmental Records)</h3><p class="text-xs" style="color:var(--text-muted);">تسجيل قراءات متعددة يومياً دون اختلاق أي قراءات استشعارية.</p></div>
        ${UI.can('add') ? `<button onclick="Mar3yUI.openEnvLogModal()" class="btn btn-primary btn-sm">+ تسجيل قراءة بيئية</button>` : ''}
      </div>
      ${latest ? `<div class="grid grid-cols-2 lg:grid-cols-5 gap-3">
        ${UI.kpiCard({ label: 'آخر درجة حرارة', value: `${latest.tempC}°C`, sub: `${latest.date} ${latest.time}`, icon: 'thermometer', tone: 'brand' })}
        ${UI.kpiCard({ label: 'الرطوبة النسبية', value: `${latest.humidityPct}%`, icon: 'droplets', tone: 'info' })}
        ${UI.kpiCard({ label: 'الأمونيا NH3', value: `${latest.ammoniaPpm || 0} ppm`, icon: 'wind', tone: (latest.ammoniaPpm||0) > 20 ? 'danger' : 'success' })}
        ${UI.kpiCard({ label: 'ثاني أكسيد الكربون CO2', value: `${latest.co2Ppm || 0} ppm`, icon: 'cloud', tone: (latest.co2Ppm||0) > 3000 ? 'warn' : 'neutral' })}
        ${UI.kpiCard({ label: 'الشفاطات / التبريد', value: `${latest.fansRunning || 0} شفاط`, sub: `${latest.coolingPadStatus || '-'} • المولد: ${latest.generatorStatus || '-'}`, icon: 'fan', tone: 'neutral' })}
      </div>` : ''}
      <div class="erp-card"><h4 class="font-bold text-xs mb-3">منحنى الحرارة والرطوبة</h4><div class="h-56"><canvas id="chart-env"></canvas></div></div>
      ${UI.renderDataTable('tbl-env', {
        exportName: 'سجل_البيئة_والمناخ', rows: logs,
        columns: [
          { key: 'date', label: 'التاريخ والوقت', tdClass: 'num', render: r => `${r.date} ${r.time || ''}` },
          { key: 'tempC', label: 'حرارة °C', tdClass: 'num font-bold' },
          { key: 'humidityPct', label: 'رطوبة %', tdClass: 'num' },
          { key: 'ammoniaPpm', label: 'NH3 ppm', tdClass: 'num' },
          { key: 'co2Ppm', label: 'CO2 ppm', tdClass: 'num' },
          { key: 'litterCondition', label: 'الفرشة' },
          { key: 'ventilationStage', label: 'التهوية / التبريد', render: r => `${U.esc(r.ventilationStage||'-')} • ${U.esc(r.coolingPadStatus||'-')}` },
          { key: 'notes', label: 'ملاحظات' }
        ]
      })}`;
    const chron = logs.slice().reverse().slice(-20);
    if (chron.length) {
      UI.renderChart('chart-env', {
        type: 'line',
        data: {
          labels: chron.map(x => `${x.date.slice(5)} ${x.time||''}`),
          datasets: [
            { label: 'الحرارة °C', data: chron.map(x => x.tempC), borderColor: '#dc2626', tension: 0.3 },
            { label: 'الرطوبة %', data: chron.map(x => x.humidityPct), borderColor: '#0284c7', tension: 0.3 }
          ]
        }
      });
    }
  };
  UI.openEnvLogModal = () => {
    const st = Store.getState(); const c = st.cycles.find(x => x.status === 'نشطة') || st.cycles[0];
    UI.openModal('تسجيل قراءة بيئية وتشغيلية', `<form onsubmit="Mar3yUI.saveEnvLogUI(event)" class="grid grid-cols-2 sm:grid-cols-3 gap-3">
      <div><label class="erp-label">التاريخ</label><input type="date" id="ev-date" value="${U.todayISO()}" class="erp-input num" /></div>
      <div><label class="erp-label">الوقت</label><input type="time" id="ev-time" value="${new Date().toTimeString().slice(0,5)}" class="erp-input num" /></div>
      <div><label class="erp-label">الحرارة °C *</label><input type="number" step="0.1" id="ev-temp" required class="erp-input num" /></div>
      <div><label class="erp-label">الرطوبة % *</label><input type="number" id="ev-hum" required class="erp-input num" /></div>
      <div><label class="erp-label">الأمونيا ppm</label><input type="number" id="ev-nh3" value="0" class="erp-input num" /></div>
      <div><label class="erp-label">CO2 ppm</label><input type="number" id="ev-co2" value="0" class="erp-input num" /></div>
      <div><label class="erp-label">حالة الفرشة</label><select id="ev-lit" class="erp-select"><option>جاف ومفكك</option><option>رطوبة متوسطة</option><option>رطب / متكتل</option></select></div>
      <div><label class="erp-label">عدد الشفاطات العاملة</label><input type="number" id="ev-fans" value="2" class="erp-input num" /></div>
      <div><label class="erp-label">خلايا التبريد</label><select id="ev-pad" class="erp-select"><option>متوقف</option><option>يعمل متقطع</option><option>يعمل مستمر</option></select></div>
      <div class="col-span-2 sm:col-span-3"><label class="erp-label">ملاحظات</label><input id="ev-notes" class="erp-input" /><input type="hidden" id="ev-cyc" value="${c?.id || ''}" /></div>
      <div class="col-span-2 sm:col-span-3 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ القراءة</button></div>
    </form>`);
  };
  UI.saveEnvLogUI = (e) => {
    e.preventDefault(); const st = Store.getState(); st.envLogs = st.envLogs || [];
    st.envLogs.unshift({ id: U.uid('ENV'), cycleId: document.getElementById('ev-cyc').value, shedId: st.activeShedId === 'ALL' ? (st.sheds[0]?.id || 'SHED-1') : st.activeShedId, date: document.getElementById('ev-date').value, time: document.getElementById('ev-time').value, tempC: Number(document.getElementById('ev-temp').value), humidityPct: Number(document.getElementById('ev-hum').value), ammoniaPpm: Number(document.getElementById('ev-nh3').value || 0), co2Ppm: Number(document.getElementById('ev-co2').value || 0), litterCondition: document.getElementById('ev-lit').value, fansRunning: Number(document.getElementById('ev-fans').value || 0), coolingPadStatus: document.getElementById('ev-pad').value, ventilationStage: `شفاطات: ${document.getElementById('ev-fans').value}`, generatorStatus: 'احتياطي', notes: document.getElementById('ev-notes').value.trim(), createdBy: Store.getUser()?.name });
    Store.commit('env:saved'); UI.closeModal(true); UI.showToast('تم حفظ القراءة البيئية');
  };

  // ==================== 3. EQUIPMENT & PREVENTIVE MAINTENANCE ====================
  UI.renderEquipment = (container) => {
    const st = Store.getState(); const today = U.todayISO();
    container.innerHTML = `
      <div class="erp-card flex flex-wrap justify-between items-center gap-3">
        <div class="text-xs font-semibold">سجل المعدات: <strong class="num">${(st.equipment || []).length}</strong> معدة • مستحق الصيانة: <strong class="num text-amber-600">${(st.equipment || []).filter(e => e.nextServiceDate <= today).length}</strong></div>
        <div class="flex gap-2">
          ${UI.can('add') ? `<button onclick="Mar3yUI.openMaintenanceModal()" class="btn btn-secondary btn-sm">+ تسجيل صيانة / عطل</button>` : ''}
          ${UI.can('add') && !UI.isWorkerMode() ? `<button onclick="Mar3yUI.openEquipmentModal()" class="btn btn-primary btn-sm">+ إضافة معدة</button>` : ''}
        </div>
      </div>
      ${UI.renderDataTable('tbl-eq', {
        exportName: 'سجل_المعدات', rows: st.equipment || [],
        columns: [
          { key: 'name', label: 'المعدة', tdClass: 'font-semibold' },
          { key: 'category', label: 'الفئة' },
          { key: 'model', label: 'الموديل / السيريال', tdClass: 'num text-[11px]', render: r => `${U.esc(r.model || '-')} / ${U.esc(r.serialNo || '-')}` },
          { key: 'location', label: 'الموقع' },
          { key: 'status', label: 'الحالة', render: r => `<span class="badge ${r.status==='يعمل'?'badge-success':'badge-warn'}">${U.esc(r.status)}</span>` },
          { key: 'nextServiceDate', label: 'الصيانة القادمة', tdClass: 'num', render: r => `<span class="${r.nextServiceDate <= today ? 'text-red-600 font-bold' : ''}">${U.esc(r.nextServiceDate || '-')}</span>` },
          { key: '_act', label: 'إجراء', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print', render: r => `<button onclick="Mar3yUI.openMaintenanceModal('${r.id}')" class="btn btn-secondary btn-sm">صيانة / عطل</button>` }
        ]
      })}
      <div class="erp-card-flush"><div class="p-3 font-bold text-xs border-b" style="background:var(--bg-subtle);border-color:var(--border-subtle);">سجل عمليات الصيانة والأعطال</div>
        <div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>التاريخ</th><th>المعدة</th><th>النوع</th><th>الحالة</th><th>المسؤول</th><th>التكلفة</th><th>ملاحظات</th></tr></thead><tbody>
          ${(st.maintenanceLogs || []).map(m => `<tr><td class="num">${m.date}</td><td class="font-semibold">${U.esc(m.equipmentName)}</td><td>${U.esc(m.type)}</td><td><span class="badge badge-neutral">${U.esc(m.status)}</span></td><td>${U.esc(m.assignedTo||'-')}</td><td class="num font-bold">${U.fmtMoney(m.cost)}</td><td>${U.esc(m.notes||'-')}</td></tr>`).join('') || '<tr><td colspan="7" class="p-5 text-center" style="color:var(--text-muted);">لا توجد سجلات صيانة</td></tr>'}
        </tbody></table></div></div>`;
  };
  UI.openEquipmentModal = () => {
    UI.openModal('إضافة معدة للسجل', `<form onsubmit="Mar3yUI.saveEquipmentUI(event)" class="grid grid-cols-2 gap-3">
      <div class="col-span-2"><label class="erp-label">اسم المعدة *</label><input id="eq-name" required class="erp-input" /></div>
      <div><label class="erp-label">الفئة</label><select id="eq-cat" class="erp-select">${['شفاطات','خلايا تبريد','مولدات','مضخات','علافات','خطوط مياه','حساسات','مواتير'].map(x => `<option>${x}</option>`).join('')}</select></div>
      <div><label class="erp-label">الموديل</label><input id="eq-mod" class="erp-input" /></div>
      <div><label class="erp-label">الموقع</label><input id="eq-loc" class="erp-input" /></div>
      <div><label class="erp-label">دورية الصيانة (بالأيام)</label><input type="number" id="eq-pm" value="30" class="erp-input num" /></div>
      <div class="col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ المعدة</button></div>
    </form>`, 'max-w-lg');
  };
  UI.saveEquipmentUI = (e) => {
    e.preventDefault(); const st = Store.getState(); st.equipment = st.equipment || [];
    const pm = Number(document.getElementById('eq-pm').value || 30);
    st.equipment.unshift({ id: U.uid('EQ'), name: document.getElementById('eq-name').value.trim(), category: document.getElementById('eq-cat').value, model: document.getElementById('eq-mod').value.trim(), location: document.getElementById('eq-loc').value.trim(), status: 'يعمل', pmIntervalDays: pm, lastServiceDate: U.todayISO(), nextServiceDate: U.addDaysISO(U.todayISO(), pm) });
    Store.commit('equipment:added'); UI.closeModal(true); UI.showToast('تم إضافة المعدة');
  };
  UI.openMaintenanceModal = (eqId = '') => {
    const st = Store.getState(); if (!(st.equipment || []).length) return UI.showToast('أضف معدة أولاً.', 'warning');
    UI.openModal('تسجيل صيانة أو بلاغ عطل', `<form onsubmit="Mar3yUI.saveMaintenanceUI(event)" class="grid grid-cols-2 gap-3">
      <div class="col-span-2"><label class="erp-label">المعدة *</label><select id="mn-eq" class="erp-select">${st.equipment.map(e => `<option value="${e.id}" ${e.id === eqId ? 'selected' : ''}>${U.esc(e.name)}</option>`).join('')}</select></div>
      <div><label class="erp-label">النوع</label><select id="mn-type" class="erp-select"><option>صيانة وقائية</option><option>عطل طارئ</option><option>تغيير زيت وفلاتر</option></select></div>
      <div><label class="erp-label">الحالة</label><select id="mn-st" class="erp-select"><option>مكتملة</option><option>قيد الإصلاح</option></select></div>
      <div><label class="erp-label">التكلفة (EGP)</label><input type="number" step="0.01" id="mn-cost" value="0" class="erp-input num" /></div>
      <div><label class="erp-label">الفني / المسؤول</label><input id="mn-ass" class="erp-input" /></div>
      <div class="col-span-2"><label class="erp-label">وصف الصيانة / العطل *</label><input id="mn-notes" required class="erp-input" /></div>
      <div class="col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ السجل</button></div>
    </form>`, 'max-w-lg');
  };
  UI.saveMaintenanceUI = (e) => {
    e.preventDefault();
    const res = Tx.saveMaintenanceLog(Store.getState(), { equipmentId: document.getElementById('mn-eq').value, type: document.getElementById('mn-type').value, status: document.getElementById('mn-st').value, cost: document.getElementById('mn-cost').value, assignedTo: document.getElementById('mn-ass').value, notes: document.getElementById('mn-notes').value, recordExpense: !UI.isWorkerMode() }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('maintenance:saved'); UI.closeModal(true); UI.showToast('تم حفظ سجل الصيانة وتحديث موعد الصيانة القادم');
  };

  // ==================== 4. ELECTRICITY & GENERATOR ====================
  UI.renderEnergy = (container) => {
    const st = Store.getState(); const logs = st.energyLogs || [];
    const totalKwh = logs.reduce((s, x) => s + Number(x.kwhUsed || 0), 0);
    const totalElec = logs.reduce((s, x) => s + Number(x.elecCost || 0), 0);
    const totalGenH = logs.reduce((s, x) => s + Number(x.genHours || 0), 0);
    const totalDiesel = logs.reduce((s, x) => s + Number(x.dieselCost || 0), 0);
    const c = st.cycles.find(x => x.status === 'نشطة') || st.cycles[0];
    const cs = Prod.getCycleStats(st, c);
    const totalEnergyCost = totalElec + totalDiesel;

    container.innerHTML = `
      <div class="erp-card flex justify-between items-center">
        <div><h3 class="font-bold text-sm">متابعة الكهرباء والمولد والسولار</h3><p class="text-xs" style="color:var(--text-muted);">حساب تكلفة الطاقة لكل طائر ولكل كيلو لحم حي.</p></div>
        ${UI.can('add') ? `<button onclick="Mar3yUI.openEnergyModal()" class="btn btn-primary btn-sm">+ تسجيل قراءة عداد / مولد</button>` : ''}
      </div>
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        ${UI.kpiCard({ label: 'استهلاك الكهرباء', value: `${U.fmtNum(totalKwh,0)} kWh`, sub: U.fmtMoney(totalElec), icon: 'zap', tone: 'warn' })}
        ${UI.kpiCard({ label: 'تشغيل المولد والسولار', value: `${U.fmtNum(totalGenH,1)} ساعة`, sub: U.fmtMoney(totalDiesel), icon: 'fuel', tone: 'danger' })}
        ${UI.kpiCard({ label: 'تكلفة الطاقة / طائر', value: U.fmtMoney(c?.initialCount ? totalEnergyCost / c.initialCount : 0), icon: 'bird', tone: 'info' })}
        ${UI.kpiCard({ label: 'تكلفة الطاقة / كجم حي', value: U.fmtMoney(cs.biomassKg ? totalEnergyCost / cs.biomassKg : 0), icon: 'scale', tone: 'brand' })}
      </div>
      ${UI.renderDataTable('tbl-energy', {
        exportName: 'الكهرباء_والمولد', rows: logs,
        columns: [
          { key: 'date', label: 'التاريخ', tdClass: 'num' },
          { key: 'kwhUsed', label: 'كيلووات', tdClass: 'num font-bold' },
          { key: 'elecCost', label: 'تكلفة الكهرباء', tdClass: 'num', render: r => U.fmtMoney(r.elecCost) },
          { key: 'genHours', label: 'ساعات المولد', tdClass: 'num' },
          { key: 'dieselLiters', label: 'سولار (لتر)', tdClass: 'num' },
          { key: 'dieselCost', label: 'تكلفة السولار', tdClass: 'num', render: r => U.fmtMoney(r.dieselCost) },
          { key: 'notes', label: 'ملاحظات' }
        ]
      })}`;
  };
  UI.openEnergyModal = () => {
    const st = Store.getState(); const last = st.energyLogs?.[0];
    UI.openModal('تسجيل قراءة عداد الكهرباء والمولد', `<form onsubmit="Mar3yUI.saveEnergyUI(event)" class="grid grid-cols-2 gap-3">
      <div><label class="erp-label">التاريخ</label><input type="date" id="en-date" value="${U.todayISO()}" class="erp-input num" /></div>
      <div><label class="erp-label">الدورة</label><select id="en-cyc" class="erp-select">${st.cycles.map(c => `<option value="${c.id}">${U.esc(c.name)}</option>`).join('')}</select></div>
      <div><label class="erp-label">القراءة السابقة</label><input type="number" id="en-prev" value="${last?.meterCurr || 0}" class="erp-input num" /></div>
      <div><label class="erp-label">القراءة الحالية</label><input type="number" id="en-curr" value="${last?.meterCurr || 0}" class="erp-input num" /></div>
      <div><label class="erp-label">سعر الكيلووات (EGP)</label><input type="number" step="0.05" id="en-ep" value="2.1" class="erp-input num" /></div>
      <div><label class="erp-label">ساعات المولد</label><input type="number" step="0.5" id="en-gh" value="0" class="erp-input num" /></div>
      <div><label class="erp-label">السولار (لتر)</label><input type="number" step="1" id="en-dl" value="0" class="erp-input num" /></div>
      <div><label class="erp-label">سعر لتر السولار (EGP)</label><input type="number" step="0.1" id="en-dp" value="13.5" class="erp-input num" /></div>
      <div class="col-span-2"><label class="erp-label">ملاحظات</label><input id="en-notes" class="erp-input" /></div>
      <div class="col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ</button></div>
    </form>`, 'max-w-lg');
  };
  UI.saveEnergyUI = (e) => {
    e.preventDefault(); const st = Store.getState(); st.energyLogs = st.energyLogs || [];
    const prev = Number(document.getElementById('en-prev').value || 0), curr = Number(document.getElementById('en-curr').value || 0);
    const kwh = Math.max(0, curr - prev), ep = Number(document.getElementById('en-ep').value || 0);
    const dl = Number(document.getElementById('en-dl').value || 0), dp = Number(document.getElementById('en-dp').value || 0);
    st.energyLogs.unshift({ id: U.uid('ENR'), cycleId: document.getElementById('en-cyc').value, date: document.getElementById('en-date').value, meterPrev: prev, meterCurr: curr, kwhUsed: kwh, elecUnitPrice: ep, elecCost: U.round(kwh * ep, 2), genHours: Number(document.getElementById('en-gh').value || 0), dieselLiters: dl, dieselPrice: dp, dieselCost: U.round(dl * dp, 2), notes: document.getElementById('en-notes').value.trim() });
    Store.commit('energy:saved'); UI.closeModal(true); UI.showToast('تم حفظ قراءة الطاقة');
  };

  // ==================== 5. BIOSECURITY ====================
  UI.renderBiosecurity = (container) => {
    const st = Store.getState();
    container.innerHTML = `
      <div class="erp-card flex justify-between items-center">
        <div><h3 class="font-bold text-sm">سجل الأمن الحيوي والزوار والمركبات والتطهير</h3></div>
        ${UI.can('add') ? `<button onclick="Mar3yUI.openBioModal()" class="btn btn-primary btn-sm">+ تسجيل زيارة / مركبة / تطهير</button>` : ''}
      </div>
      ${UI.renderDataTable('tbl-bio', {
        exportName: 'الأمن_الحيوي', rows: st.biosecurityLogs || [],
        columns: [
          { key: 'date', label: 'التاريخ', tdClass: 'num' },
          { key: 'visitorName', label: 'الزائر / الجهة', tdClass: 'font-semibold' },
          { key: 'purpose', label: 'الغرض' },
          { key: 'vehiclePlate', label: 'لوحة المركبة', tdClass: 'num' },
          { key: 'entryTime', label: 'دخول / خروج', tdClass: 'num', render: r => `${r.entryTime || '-'} / ${r.exitTime || '-'}` },
          { key: 'disinfected', label: 'التعقيم و PPE', render: r => `<span class="badge ${r.disinfected && r.ppeWorn ? 'badge-success' : 'badge-warn'}">${r.disinfected ? 'تعقيم ✓' : 'بدون تعقيم'} • ${r.ppeWorn ? 'أوفرول ✓' : '-'}</span>` },
          { key: 'notes', label: 'ملاحظات' }
        ]
      })}`;
  };
  UI.openBioModal = () => {
    UI.openModal('تسجيل زيارة / مركبة (الأمن الحيوي)', `<form onsubmit="Mar3yUI.saveBioUI(event)" class="grid grid-cols-2 gap-3">
      <div><label class="erp-label">التاريخ</label><input type="date" id="bi-date" value="${U.todayISO()}" class="erp-input num" /></div>
      <div><label class="erp-label">اسم الزائر *</label><input id="bi-name" required class="erp-input" /></div>
      <div><label class="erp-label">الغرض *</label><input id="bi-purp" required class="erp-input" placeholder="طبيب بيطري / توريد علف / تحميل" /></div>
      <div><label class="erp-label">رقم لوحة المركبة</label><input id="bi-plate" class="erp-input" /></div>
      <div><label class="erp-label">وقت الدخول</label><input type="time" id="bi-in" value="${new Date().toTimeString().slice(0,5)}" class="erp-input num" /></div>
      <div><label class="erp-label">وقت الخروج</label><input type="time" id="bi-out" class="erp-input num" /></div>
      <div class="col-span-2 flex flex-wrap gap-4 text-xs font-semibold">
        <label class="flex items-center gap-1.5"><input type="checkbox" id="bi-dis" checked class="accent-emerald-600" /> تم تطهير المركبة</label>
        <label class="flex items-center gap-1.5"><input type="checkbox" id="bi-foot" checked class="accent-emerald-600" /> مغطس الأحذية</label>
        <label class="flex items-center gap-1.5"><input type="checkbox" id="bi-ppe" checked class="accent-emerald-600" /> ارتداء أوفرول وغطاء حذاء</label>
      </div>
      <div class="col-span-2"><label class="erp-label">ملاحظات</label><input id="bi-notes" class="erp-input" /></div>
      <div class="col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ السجل</button></div>
    </form>`, 'max-w-lg');
  };
  UI.saveBioUI = (e) => {
    e.preventDefault(); const st = Store.getState(); st.biosecurityLogs = st.biosecurityLogs || [];
    st.biosecurityLogs.unshift({ id: U.uid('BIO'), date: document.getElementById('bi-date').value, visitorName: document.getElementById('bi-name').value.trim(), purpose: document.getElementById('bi-purp').value.trim(), vehiclePlate: document.getElementById('bi-plate').value.trim(), entryTime: document.getElementById('bi-in').value, exitTime: document.getElementById('bi-out').value, disinfected: document.getElementById('bi-dis').checked, footbathChecked: document.getElementById('bi-foot').checked, ppeWorn: document.getElementById('bi-ppe').checked, notes: document.getElementById('bi-notes').value.trim() });
    Store.commit('bio:saved'); UI.closeModal(true); UI.showToast('تم حفظ سجل الأمن الحيوي');
  };

  // ==================== 6. HR, PAYROLL & DAILY LABOR ====================
  UI.renderHR = (container) => {
    const st = Store.getState();
    const empRows = (st.employees || []).map(e => {
      const un = (st.employeeLedger || []).filter(x => x.employeeId === e.id && !x.voided && !x.settled);
      const adv = un.filter(x => x.type === 'ADVANCE').reduce((s, x) => s + x.amount, 0);
      const bon = un.filter(x => x.type === 'BONUS').reduce((s, x) => s + x.amount, 0);
      const ded = un.filter(x => x.type === 'DEDUCTION').reduce((s, x) => s + x.amount, 0);
      return { ...e, adv, bon, ded, netPayable: Math.max(0, Number(e.salary || 0) + bon - ded - adv) };
    });

    container.innerHTML = `
      <div class="erp-card flex flex-wrap justify-between items-center gap-3">
        <div class="text-xs font-semibold">الموظفون الثابتون: <strong class="num">${empRows.length}</strong> • العمالة اليومية: <strong class="num text-amber-600">${U.fmtMoney(st.dailyLabor.filter(l => !l.voided).reduce((s, x) => s + x.total, 0))}</strong></div>
        ${UI.can('add') ? `<div class="flex gap-2"><button onclick="Mar3yUI.openEmployeeModal()" class="btn btn-primary btn-sm">+ موظف شهري</button><button onclick="Mar3yUI.openDailyLaborModal()" class="btn btn-secondary btn-sm">+ عمالة يومية</button></div>` : ''}
      </div>
      ${UI.renderDataTable('tbl-hr', {
        exportName: 'الموظفون_والرواتب', rows: empRows,
        columns: [
          { key: 'name', label: 'الموظف', tdClass: 'font-semibold' },
          { key: 'job', label: 'الوظيفة' },
          { key: 'salary', label: 'الأساسي', tdClass: 'num', render: r => U.fmtMoney(r.salary) },
          { key: 'bon', label: 'مكافآت', tdClass: 'num text-emerald-600', render: r => U.fmtMoney(r.bon) },
          { key: 'adv', label: 'سلف قائمة', tdClass: 'num text-amber-600', render: r => U.fmtMoney(r.adv) },
          { key: 'ded', label: 'خصومات', tdClass: 'num text-red-600', render: r => U.fmtMoney(r.ded) },
          { key: 'netPayable', label: 'الصافي النقدي المتبقي', tdClass: 'num font-bold', render: r => U.fmtMoney(r.netPayable) },
          {
            key: '_act', label: 'إجراءات', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print',
            render: r => `<div class="flex flex-wrap gap-1">
              ${UI.can('edit') ? `<button onclick="Mar3yUI.openEmpLedgerModal('${r.id}')" class="btn btn-secondary btn-sm">سلفة/مكافأة</button>` : ''}
              ${UI.can('add') ? `<button onclick="Mar3yUI.runPayrollUI('${r.id}')" class="btn btn-primary btn-sm">صرف الراتب</button>` : ''}
            </div>`
          }
        ]
      })}
      ${UI.renderDataTable('tbl-dlabor', {
        exportName: 'العمالة_اليومية', rows: st.dailyLabor,
        columns: [
          { key: 'date', label: 'التاريخ', tdClass: 'num' },
          { key: 'workerName', label: 'العامل / المقاول', tdClass: 'font-semibold' },
          { key: 'workType', label: 'العمل' },
          { key: 'days', label: 'العدد/الأيام', tdClass: 'num' },
          { key: 'rate', label: 'الأجر', tdClass: 'num', render: r => U.fmtMoney(r.rate) },
          { key: 'total', label: 'الإجمالي', tdClass: 'num font-bold text-red-600', render: r => U.fmtMoney(r.total) },
          { key: '_act', label: 'إجراء', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print', render: r => r.voided ? '<span class="badge badge-danger">ملغى</span>' : (UI.can('void') ? `<button onclick="Mar3yUI.voidDailyLaborUI('${r.id}')" class="btn btn-danger btn-sm">إلغاء</button>` : '-') }
        ]
      })}`;
  };

  UI.openEmployeeModal = () => {
    UI.openModal('إضافة موظف شهري', `<form onsubmit="Mar3yUI.saveEmployeeUI(event)" class="space-y-3">
      <div><label class="erp-label">الاسم *</label><input id="em-name" required class="erp-input" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">الوظيفة *</label><input id="em-job" required class="erp-input" /></div>
        <div><label class="erp-label">الراتب الأساسي (EGP) *</label><input type="number" id="em-sal" required class="erp-input num" /></div>
      </div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ</button></div>
    </form>`, 'max-w-md');
  };
  UI.saveEmployeeUI = (e) => {
    e.preventDefault(); const st = Store.getState();
    st.employees.push({ id: U.uid('EMP'), name: document.getElementById('em-name').value.trim(), job: document.getElementById('em-job').value.trim(), salary: Number(document.getElementById('em-sal').value || 0), active: true });
    Store.commit('hr:emp_added'); UI.closeModal(true); UI.showToast('تم إضافة الموظف');
  };
  UI.openEmpLedgerModal = (empId) => {
    UI.openModal('تسجيل سلفة / مكافأة / خصم', `<form onsubmit="Mar3yUI.saveEmpLedgerUI(event,'${empId}')" class="space-y-3">
      <div><label class="erp-label">النوع</label><select id="el-type" class="erp-select"><option value="ADVANCE">سلفة نقدية (تُصرف الآن وتُخصم عند الراتب)</option><option value="BONUS">مكافأة</option><option value="DEDUCTION">خصم</option></select></div>
      <div><label class="erp-label">المبلغ (EGP) *</label><input type="number" step="0.01" min="0.01" id="el-amt" required class="erp-input num" /></div>
      <div><label class="erp-label">ملاحظات</label><input id="el-notes" class="erp-input" /></div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">اعتماد</button></div>
    </form>`, 'max-w-md');
  };
  UI.saveEmpLedgerUI = (e, empId) => {
    e.preventDefault();
    const res = Tx.saveEmployeeLedger(Store.getState(), { employeeId: empId, type: document.getElementById('el-type').value, amount: document.getElementById('el-amt').value, notes: document.getElementById('el-notes').value }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('hr:ledger'); UI.closeModal(true); UI.showToast('تم تسجيل حركة الموظف');
  };
  UI.runPayrollUI = (empId) => {
    if (!confirm('تأكيد صرف الراتب؟ سيتم إثبات إجمالي مصروف الراتب كاملاً في المصروفات، وصرف الصافي النقدي فقط بعد تسوية السلف.')) return;
    const res = Tx.runEmployeePayroll(Store.getState(), empId, {}, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('hr:payroll'); UI.showToast(`تم صرف الراتب (مصروف ${U.fmtMoney(res.data.grossExpense)} • صافي نقدي ${U.fmtMoney(res.data.netCashPaid)})`);
  };
  UI.openDailyLaborModal = () => {
    const st = Store.getState();
    UI.openModal('تسجيل عمالة يومية', `<form onsubmit="Mar3yUI.saveDailyLaborUI(event)" class="grid grid-cols-2 gap-3">
      <div><label class="erp-label">التاريخ</label><input type="date" id="dlb-date" value="${U.todayISO()}" class="erp-input num" /></div>
      <div><label class="erp-label">العامل / المقاول *</label><input id="dlb-name" required class="erp-input" /></div>
      <div><label class="erp-label">نوع العمل *</label><input id="dlb-work" required class="erp-input" /></div>
      <div><label class="erp-label">الدورة</label><select id="dlb-cyc" class="erp-select"><option value="">-- عام --</option>${st.cycles.map(c => `<option value="${c.id}">${U.esc(c.name)}</option>`).join('')}</select></div>
      <div><label class="erp-label">عدد العمال / الأيام</label><input type="number" step="0.5" id="dlb-days" value="1" class="erp-input num" /></div>
      <div><label class="erp-label">الأجر (EGP)</label><input type="number" id="dlb-rate" value="250" class="erp-input num" /></div>
      <div class="col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ</button></div>
    </form>`, 'max-w-lg');
  };
  UI.saveDailyLaborUI = (e) => {
    e.preventDefault();
    const res = Tx.saveDailyLabor(Store.getState(), { date: document.getElementById('dlb-date').value, workerName: document.getElementById('dlb-name').value, workType: document.getElementById('dlb-work').value, cycleId: document.getElementById('dlb-cyc').value, days: document.getElementById('dlb-days').value, rate: document.getElementById('dlb-rate').value }, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('hr:dlabor'); UI.closeModal(true); UI.showToast('تم حفظ العمالة اليومية');
  };
  UI.voidDailyLaborUI = (id) => {
    if (!UI.requireManagerPin('إلغاء سجل العمالة')) return;
    const res = Tx.voidDailyLabor(Store.getState(), id, 'إلغاء', Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('hr:dlabor_voided'); UI.showToast('تم إلغاء سجل العمالة');
  };
})(window);
