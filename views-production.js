(function (root) {
  'use strict';
  const ERP = root.Mar3yERP;
  const U = ERP.Utils;
  const Store = ERP.Store;
  const Prod = ERP.Production;
  const Tx = ERP.Transactions;
  const UI = (root.Mar3yUI = root.Mar3yUI || {});

  let selectedCycleId = '';
  let forecastOpts = { harvestAgeDays: 35, marketPricePerKg: 76 };

  function getActiveCycle(st, preferredId = '') {
    const id = preferredId || selectedCycleId;
    return st.cycles.find(c => c.id === id) || st.cycles.find(c => c.status === 'نشطة') || st.cycles[0] || null;
  }

  // ==================== 1. SMART DAILY CHECKLIST ====================
  UI.renderChecklist = (container) => {
    const st = Store.getState();
    const today = U.todayISO();
    const active = getActiveCycle(st);
    const cs = Prod.getCycleStats(st, active);
    const logs = Prod.getSortedActiveLogs(active);
    const hasTodayLog = logs.some(l => l.date === today);
    const hasTodayEnv = (st.envLogs || []).some(e => e.date === today);

    // Dynamic smart tasks generated from actual cycle state + vaccines + maintenance
    const dynamicTasks = [
      { id: `DYN-LOG-${today}`, title: 'تسجيل يومية العنبر (النافق، الفرز، العلف، المياه)', done: hasTodayLog, action: `Mar3yUI.openDailyLogModal('${active?.id||''}')`, category: 'الإنتاج' },
      { id: `DYN-ENV-${today}`, title: 'تسجيل قراءة الحرارة والرطوبة والتهوية والأمونيا', done: hasTodayEnv, action: 'Mar3yUI.openEnvLogModal()', category: 'البيئة' },
      { id: `DYN-VENT-${today}`, title: 'فحص الشفاطات وخلايا التبريد وشبابيك الطوارئ', done: !!(st.dailyTasks || []).find(t => t.id === `DYN-VENT-${today}` && t.done), toggleable: true, category: 'تشغيل' },
      { id: `DYN-WATER-${today}`, title: 'فحص ضغط خطوط المياه والنبل والتأكد من نظافة الخزان', done: !!(st.dailyTasks || []).find(t => t.id === `DYN-WATER-${today}` && t.done), toggleable: true, category: 'تشغيل' }
    ];
    if (active && cs.ageDays % 7 === 0) {
      dynamicTasks.push({ id: `DYN-WT-${today}`, title: `أخذ عينة وزن وتجانس أسبوعية (عمر ${cs.ageDays} يوم)`, done: (st.weightSamples || []).some(w => w.cycleId === active.id && w.date === today), action: `Mar3yUI.openWeightSampleModal('${active.id}')`, category: 'أوزان' });
    }
    (active?.vaccines || []).filter(v => !v.done && Math.abs(Number(v.day) - cs.ageDays) <= 2).forEach(v => {
      dynamicTasks.push({ id: `DYN-VAC-${v.id || v.day}`, title: `تنفيذ وتأكيد تحصين: ${v.name} (يوم ${v.day})`, done: !!v.done, action: `Mar3yUI.navigate('cycles')`, category: 'تحصين' });
    });
    (st.equipment || []).filter(eq => eq.nextServiceDate && eq.nextServiceDate <= today).forEach(eq => {
      dynamicTasks.push({ id: `DYN-PM-${eq.id}`, title: `صيانة وقائية مستحقة: ${eq.name}`, done: false, action: `Mar3yUI.openMaintenanceModal('${eq.id}')`, category: 'صيانة' });
    });

    const customTasks = (st.dailyTasks || []).filter(t => !String(t.id).startsWith('DYN-'));
    const completedCount = dynamicTasks.filter(t => t.done).length + customTasks.filter(t => t.done).length;
    const totalCount = dynamicTasks.length + customTasks.length;

    container.innerHTML = `
      <div class="erp-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="font-bold text-sm">قائمة المهام اليومية الذكية — <span class="num">${today}</span></h3>
          <p class="text-xs mt-0.5" style="color:var(--text-muted);">مهام تلقائية مبنية على عمر الدورة (${cs.ageDays} يوم)، جدول التحصينات، والصيانة الوقائية. المنجز: <strong class="num">${completedCount} / ${totalCount}</strong></p>
        </div>
        <div class="flex gap-2">
          ${UI.can('add') ? `<button onclick="Mar3yUI.openAddTaskModal()" class="btn btn-primary btn-sm">+ مهمة مخصصة</button>` : ''}
        </div>
      </div>

      ${UI.isWorkerMode() ? `<div class="erp-card" style="background:var(--brand-soft);color:var(--brand-soft-text);">
        <div class="font-bold text-xs">وضع العامل المبسّط (Worker Mode)</div>
        <div class="text-xs mt-1">يمكنك تسجيل اليوميات، قراءات البيئة، العينات، وإبلاغ الأعطال مباشرة. يتم إرسال الإدخالات للمدير للمراجعة والاعتماد عند تفعيل خاصية الاعتماد.</div>
      </div>` : ''}

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="erp-card space-y-2.5">
          <div class="font-bold text-xs pb-2 border-b" style="border-color:var(--border-subtle);">المهام التلقائية لليوم</div>
          ${dynamicTasks.map(t => `
            <div class="p-3 rounded-xl border flex items-center justify-between gap-3" style="border-color:var(--border-subtle);background:var(--bg-subtle);">
              <div class="flex items-center gap-2.5 min-w-0">
                ${t.toggleable
                  ? `<input type="checkbox" ${t.done ? 'checked' : ''} onchange="Mar3yUI.toggleDynamicTask('${t.id}','${U.esc(t.title)}')" class="w-4 h-4 accent-emerald-600 cursor-pointer" />`
                  : `<span class="badge ${t.done ? 'badge-success' : 'badge-warn'}">${t.done ? 'تم' : 'مطلوب'}</span>`}
                <div class="min-w-0">
                  <div class="font-semibold text-xs ${t.done ? 'line-through opacity-60' : ''}">${U.esc(t.title)}</div>
                  <div class="text-[10.5px]" style="color:var(--text-muted);">${U.esc(t.category)}</div>
                </div>
              </div>
              ${t.action ? `<button onclick="${t.action}" class="btn btn-secondary btn-sm">تنفيذ</button>` : ''}
            </div>`).join('')}
        </div>

        <div class="erp-card space-y-2.5">
          <div class="font-bold text-xs pb-2 border-b" style="border-color:var(--border-subtle);">مهام تشغيلية مخصصة</div>
          ${!customTasks.length ? UI.emptyState('check-square', 'لا توجد مهام مخصصة', 'أضف مهمة للعمال مع تحديد المسؤول والملاحظات.') :
            customTasks.map(t => `
              <div class="p-3 rounded-xl border flex items-center justify-between gap-3" style="border-color:var(--border-subtle);background:var(--bg-subtle);">
                <label class="flex items-start gap-2.5 cursor-pointer flex-1">
                  <input type="checkbox" ${t.done ? 'checked' : ''} onchange="Mar3yUI.toggleCustomTask('${t.id}')" class="w-4 h-4 mt-0.5 accent-emerald-600" />
                  <div>
                    <div class="font-semibold text-xs ${t.done ? 'line-through opacity-60' : ''}">${U.esc(t.title)}</div>
                    <div class="text-[11px]" style="color:var(--text-muted);">المسؤول: ${U.esc(t.assignedTo || 'الجميع')} • ${U.esc(t.dueDate || today)} ${t.completedAt ? `• أُنجزت ${t.completedAt}` : ''}</div>
                  </div>
                </label>
                ${UI.can('delete') ? `<button onclick="Mar3yUI.deleteCustomTask('${t.id}')" class="btn btn-danger btn-sm">حذف</button>` : ''}
              </div>`).join('')}
        </div>
      </div>`;
  };

  UI.toggleDynamicTask = (id, title) => {
    const st = Store.getState();
    st.dailyTasks = st.dailyTasks || [];
    const ex = st.dailyTasks.find(t => t.id === id);
    if (ex) { ex.done = !ex.done; ex.completedAt = ex.done ? U.nowReadable() : ''; }
    else st.dailyTasks.unshift({ id, title, done: true, completedAt: U.nowReadable(), completedBy: Store.getUser()?.name });
    Store.commit('tasks:updated', { silentCloud: true });
  };
  UI.toggleCustomTask = (id) => {
    const st = Store.getState();
    const t = (st.dailyTasks || []).find(x => x.id === id);
    if (!t) return;
    t.done = !t.done; t.completedAt = t.done ? U.nowReadable() : ''; t.completedBy = Store.getUser()?.name;
    Store.commit('tasks:updated');
  };
  UI.deleteCustomTask = (id) => {
    const st = Store.getState();
    st.dailyTasks = (st.dailyTasks || []).filter(x => x.id !== id);
    Store.commit('tasks:deleted');
  };
  UI.openAddTaskModal = () => {
    UI.openModal('إضافة مهمة يومية', `<form onsubmit="Mar3yUI.saveCustomTask(event)" class="space-y-3">
      <div><label class="erp-label">عنوان المهمة *</label><input id="tsk-title" required class="erp-input" placeholder="مثال: تنظيف فلاتر خطوط المياه" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="erp-label">تاريخ الاستحقاق</label><input type="date" id="tsk-due" value="${U.todayISO()}" class="erp-input num" /></div>
        <div><label class="erp-label">المسؤول</label><input id="tsk-ass" placeholder="عامل العنبر / المشرف" class="erp-input" /></div>
      </div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ المهمة</button></div>
    </form>`, 'max-w-md');
  };
  UI.saveCustomTask = (e) => {
    e.preventDefault();
    const st = Store.getState();
    st.dailyTasks = st.dailyTasks || [];
    st.dailyTasks.unshift({ id: U.uid('TSK'), title: document.getElementById('tsk-title').value.trim(), dueDate: document.getElementById('tsk-due').value, assignedTo: document.getElementById('tsk-ass').value.trim(), done: false, createdBy: Store.getUser()?.name });
    Store.commit('tasks:added'); UI.closeModal(true); UI.showToast('تم إضافة المهمة');
  };

  // ==================== 2. CYCLES & DAILY LOGS ====================
  UI.renderCycles = (container) => {
    const st = Store.getState();
    const canFin = UI.can('viewFinancials');
    const c = getActiveCycle(st);
    if (c) selectedCycleId = c.id;
    const s = Prod.getCycleStats(st, c);
    const recon = Prod.reconcileBirdCounts(st, c);
    const logs = Prod.getSortedActiveLogs(c).reverse();

    container.innerHTML = `
      <div class="erp-card flex flex-wrap items-center justify-between gap-3 no-print">
        <div class="flex flex-wrap gap-1.5">
          ${st.cycles.map(x => `<button onclick="Mar3yUI.selectCycle('${x.id}')" class="btn btn-sm ${c?.id === x.id ? 'btn-primary' : 'btn-secondary'}">${U.esc(x.name)} (${U.esc(x.status)}${x.locked ? ' • مقفلة' : ''})</button>`).join('')}
        </div>
        ${UI.can('add') && !UI.isWorkerMode() ? `<button onclick="Mar3yUI.openCycleModal()" class="btn btn-primary btn-sm">+ بدء دورة جديدة</button>` : ''}
      </div>

      ${!c ? `<div class="erp-card">${UI.emptyState('bird', 'لا توجد دورات فراخ', 'ابدأ بإضافة دورة تسكين جديدة لمتابعة الأداء والمصاريف.')}</div>` : `
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          ${UI.kpiCard({ label: 'العمر / السلالة', value: `${s.ageDays} يوم`, sub: c.breed, icon: 'calendar', tone: 'neutral' })}
          ${UI.kpiCard({ label: 'الطيور الحية (مسوّاة)', value: U.fmtNum(s.alive, 0), sub: `مسكن ${U.fmtNum(c.initialCount,0)} • مباع ${U.fmtNum(s.soldBirds,0)}`, icon: 'bird', tone: recon.valid ? 'brand' : 'danger' })}
          ${UI.kpiCard({ label: 'النافق + الفرز', value: `${U.fmtNum(s.totalLost,0)} (${s.mortPct}%)`, sub: `نافق ${s.dead} • فرز ${s.culling}`, icon: 'heart-crack', tone: s.mortPct >= 5 ? 'danger' : 'warn' })}
          ${UI.kpiCard({ label: 'متوسط الوزن', value: `${U.fmtNum(s.avgWeightG,0)} جم`, sub: `قياسي ${s.targetWeightG} جم (${s.weightVariancePct >= 0 ? '+' : ''}${s.weightVariancePct}%)`, icon: 'scale', tone: s.weightVariancePct >= -5 ? 'success' : 'warn' })}
          ${UI.kpiCard({ label: 'FCR اقتصادي / بيولوجي', value: `${s.economicFCR} / ${s.biologicalFCR}`, sub: `معدّل (2كجم): ${s.adjustedFCR} • EPEF: ${s.epef}`, icon: 'activity', tone: 'info' })}
          ${canFin ? UI.kpiCard({ label: 'تكلفة الكيلو التقديرية', value: U.fmtMoney(s.costPerKg), sub: `تكاليف ${U.fmtNum(s.directCosts,0)} • علف ${U.fmtNum(s.effectiveFeedCost,0)}`, icon: 'calculator', tone: 'brand' }) : UI.kpiCard({ label: 'استهلاك العلف والمياه', value: `${U.fmtNum(s.feedKg,0)} كجم`, sub: `مياه ${U.fmtNum(s.waterLiters,0)} لتر (${s.waterFeedRatio}:1)`, icon: 'droplets', tone: 'info' })}
        </div>

        <div class="erp-card flex flex-wrap items-center justify-between gap-3">
          <div class="text-xs space-y-1">
            <div><strong>معادلات FCR و EPEF الموثقة:</strong></div>
            <div style="color:var(--text-secondary);">• FCR اقتصادي: <span class="num">${U.esc(s.formulas.economicFCR || '-')}</span> | بيولوجي: <span class="num">${U.esc(s.formulas.biologicalFCR || '-')}</span></div>
            <div style="color:var(--text-secondary);">• EPEF: <span class="num">${U.esc(s.formulas.epef || '-')}</span></div>
          </div>
          <div class="flex flex-wrap gap-2 no-print">
            ${UI.can('add') && !c.locked ? `<button onclick="Mar3yUI.openDailyLogModal('${c.id}')" class="btn btn-primary btn-sm">+ تسجيل يومية عنبر</button>` : ''}
            <button onclick="Mar3yUI.copyWhatsAppCycle('${c.id}')" class="btn btn-secondary btn-sm">نسخ ملخص واتساب</button>
            ${canFin ? `<button onclick="Mar3yUI.openCycleSettlementDrawer('${c.id}')" class="btn btn-secondary btn-sm">كشف تصفية الدورة</button>` : ''}
            ${UI.can('edit') && !c.locked && !UI.isWorkerMode() ? `<button onclick="Mar3yUI.openCycleModal('${c.id}')" class="btn btn-secondary btn-sm">تعديل الدورة</button>` : ''}
            ${UI.can('edit') && !c.locked && !UI.isWorkerMode() ? `<button onclick="Mar3yUI.lockCycle('${c.id}')" class="btn btn-danger btn-sm">قفل الدورة نهائياً</button>` : ''}
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="erp-card space-y-2">
            <div class="flex items-center justify-between font-bold text-xs">
              <span>جدول التحصينات</span>
              ${UI.can('add') && !c.locked ? `<button onclick="Mar3yUI.addVaccine('${c.id}')" class="btn btn-ghost btn-sm text-emerald-600">+ تحصين</button>` : ''}
            </div>
            ${(c.vaccines || []).map((v, idx) => `<label class="flex items-center justify-between p-2 rounded-lg cursor-pointer text-xs" style="background:var(--bg-subtle);"><span class="flex items-center gap-2"><input type="checkbox" ${v.done ? 'checked' : ''} onchange="Mar3yUI.toggleVaccine('${c.id}',${idx})" class="accent-emerald-600" /><strong>${U.esc(v.name)}</strong></span><span class="num" style="color:var(--text-muted);">يوم ${v.day}</span></label>`).join('') || '<div class="text-xs" style="color:var(--text-muted);">لا توجد تحصينات</div>'}
          </div>
          <div class="erp-card space-y-2">
            <div class="font-bold text-xs">قائمة تجهيز وتطهير العنبر قبل التسكين</div>
            ${(c.checklist || []).map((ch, idx) => `<label class="flex items-center gap-2 p-2 rounded-lg cursor-pointer text-xs" style="background:var(--bg-subtle);"><input type="checkbox" ${ch.done ? 'checked' : ''} onchange="Mar3yUI.togglePreChecklist('${c.id}',${idx})" class="accent-emerald-600" /><span>${U.esc(ch.title)}</span></label>`).join('')}
          </div>
        </div>

        ${UI.renderDataTable('tbl-daily-logs', {
          exportName: `يوميات_${c.name}`,
          rows: logs,
          emptyText: 'لا توجد يوميات مسجلة لهذه الدورة',
          columns: [
            { key: 'date', label: 'التاريخ', tdClass: 'num font-semibold' },
            { key: 'mortality', label: 'النافق', tdClass: 'num font-bold text-red-600', render: r => U.fmtNum(r.mortality, 0) },
            { key: 'culling', label: 'الفرز', tdClass: 'num', render: r => U.fmtNum(r.culling || 0, 0) },
            { key: 'feedKg', label: 'العلف (كجم)', tdClass: 'num font-semibold', render: r => U.fmtNum(r.feedKg, 1) },
            { key: 'waterLiters', label: 'المياه (لتر)', tdClass: 'num', render: r => U.fmtNum(r.waterLiters || 0, 0) },
            { key: 'avgWeightG', label: 'الوزن (جم)', tdClass: 'num font-bold', render: r => r.avgWeightG ? U.fmtNum(r.avgWeightG, 0) + 'g' : '-' },
            { key: 'tempC', label: 'حرارة/رطوبة', tdClass: 'num', render: r => `${r.tempC !== '' && r.tempC !== undefined ? r.tempC + '°' : '-'} / ${r.humidityPct !== '' && r.humidityPct !== undefined ? r.humidityPct + '%' : '-'}` },
            { key: 'medicine', label: 'أدوية وملاحظات', render: r => `${U.esc(r.medicine || '')} ${r.notes ? `<span style="color:var(--text-muted);">— ${U.esc(r.notes)}</span>` : ''}` },
            {
              key: '_act', label: 'إجراءات', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print',
              render: r => c.locked ? '<span class="badge badge-neutral">مقفلة</span>' : `<div class="flex gap-1">
                ${UI.can('edit') ? `<button onclick="Mar3yUI.openDailyLogModal('${c.id}','${r.id}')" class="btn btn-secondary btn-sm">تعديل</button>` : ''}
                ${UI.can('void') ? `<button onclick="Mar3yUI.voidDailyLogUI('${c.id}','${r.id}')" class="btn btn-danger btn-sm">إلغاء</button>` : ''}
              </div>`
            }
          ]
        })}
      `}`;
  };

  UI.selectCycle = (id) => { selectedCycleId = id; UI.renderCurrentSection(); };
  UI.toggleVaccine = (cId, idx) => { const st = Store.getState(); const c = st.cycles.find(x => x.id === cId); if (c && !c.locked && c.vaccines?.[idx]) { c.vaccines[idx].done = !c.vaccines[idx].done; Store.commit('cycle:vaccine'); } };
  UI.togglePreChecklist = (cId, idx) => { const st = Store.getState(); const c = st.cycles.find(x => x.id === cId); if (c && !c.locked && c.checklist?.[idx]) { c.checklist[idx].done = !c.checklist[idx].done; Store.commit('cycle:checklist'); } };
  UI.addVaccine = (cId) => {
    const name = prompt('اسم التحصين:'); if (!name) return;
    const day = Number(prompt('اليوم في الدورة (مثال: 21):', '21') || 21);
    const st = Store.getState(); const c = st.cycles.find(x => x.id === cId);
    if (c) { c.vaccines = c.vaccines || []; c.vaccines.push({ id: U.uid('VAC'), name: name.trim(), day, done: false }); Store.commit('cycle:vaccine_added'); }
  };
  UI.lockCycle = (cId) => {
    if (!UI.requireManagerPin('قفل الدورة وتثبيت نتائجها التاريخية')) return;
    const st = Store.getState(); const c = st.cycles.find(x => x.id === cId); if (!c) return;
    c.status = 'مغلقة'; c.locked = true; c.closedDate = U.todayISO();
    Tx.addAudit(st, Store.getUser(), 'قفل دورة نهائياً', `${c.name} بتاريخ ${c.closedDate}`, c.id);
    Store.commit('cycle:locked'); UI.showToast('تم قفل الدورة وتثبيت عمرها ومؤشر EPEF بنجاح');
  };
  UI.copyWhatsAppCycle = (cId) => {
    const st = Store.getState(); const c = st.cycles.find(x => x.id === cId); if (!c) return;
    const s = Prod.getCycleStats(st, c);
    const msg = `*${st.settings.farmName}*\n*${c.name}* (عمر ${s.ageDays} يوم • ${c.breed})\n• الطيور الحية: ${U.fmtNum(s.alive,0)} / ${U.fmtNum(c.initialCount,0)}\n• النافق والفرز: ${s.totalLost} (${s.mortPct}%)\n• متوسط الوزن: ${s.avgWeightG} جم (قياسي: ${s.targetWeightG} جم)\n• العلف: ${U.fmtNum(s.feedKg,1)} كجم | FCR: ${s.economicFCR} | EPEF: ${s.epef}\n• تكلفة الكيلو التقديرية: ${U.fmtMoney(s.costPerKg)}`;
    navigator.clipboard?.writeText(msg); UI.showToast('تم نسخ ملخص الدورة للواتساب');
  };

  UI.openCycleSettlementDrawer = (cId) => {
    const st = Store.getState(); const c = st.cycles.find(x => x.id === cId); if (!c) return;
    const s = Prod.getCycleStats(st, c);
    const rows = st.partners.map(p => {
      const sm = ERP.Partners.getPartnerSummary(st, p.id);
      const share = U.round((s.estimatedOperationalResult * sm.profitSharePct) / 100, 2);
      return `<tr><td class="font-semibold">${U.esc(p.name)}</td><td class="num">${sm.ownershipPct}%</td><td class="num font-bold">${sm.profitSharePct}%</td><td class="num font-bold ${share>=0?'text-emerald-600':'text-red-600'}">${U.fmtMoney(share)}</td></tr>`;
    }).join('');
    UI.openDrawer(`كشف تصفية الدورة: ${c.name}`, `
      <div class="space-y-4">
        <div class="p-3 rounded-xl text-xs" style="background:var(--status-warn-bg);color:var(--status-warn);">توزيع الأرباح يتم وفق <strong>نسبة توزيع الأرباح المتفق عليها</strong> (وليس نسبة المساهمة النقدية أو الملكية ما لم يتساويا).</div>
        <div class="grid grid-cols-2 gap-2.5">
          <div class="erp-card p-3"><div style="color:var(--text-muted);">إجمالي الإيرادات</div><div class="text-base font-bold num text-emerald-600">${U.fmtMoney(s.totalRevenue)}</div></div>
          <div class="erp-card p-3"><div style="color:var(--text-muted);">إجمالي التكاليف التشغيلية</div><div class="text-base font-bold num text-red-600">${U.fmtMoney(s.directCosts)}</div></div>
        </div>
        <div class="erp-card p-3 space-y-1 text-xs">
          <div class="flex justify-between"><span>الكتاكيت</span><strong class="num">${U.fmtMoney(s.chickCost)}</strong></div>
          <div class="flex justify-between"><span>الأعلاف (بالمتوسط المرجح)</span><strong class="num">${U.fmtMoney(s.effectiveFeedCost)}</strong></div>
          <div class="flex justify-between"><span>الأدوية والتحصينات</span><strong class="num">${U.fmtMoney(s.medCost)}</strong></div>
          <div class="flex justify-between"><span>الكهرباء والوقود</span><strong class="num">${U.fmtMoney(s.energyCost)}</strong></div>
          <div class="flex justify-between"><span>العمالة والرواتب</span><strong class="num">${U.fmtMoney(s.laborCost)}</strong></div>
          <div class="flex justify-between"><span>نصيب الإيجار</span><strong class="num">${U.fmtMoney(s.allocatedRent)}</strong></div>
          <div class="flex justify-between pt-2 border-t font-bold" style="border-color:var(--border-subtle);"><span>صافي النتيجة التشغيلية التقديرية</span><strong class="num">${U.fmtMoney(s.estimatedOperationalResult)}</strong></div>
        </div>
        <div class="erp-card-flush"><table class="erp-table"><thead><tr><th>الشريك</th><th>الملكية</th><th>نسبة الأرباح</th><th>نصيب الربح/الخسارة</th></tr></thead><tbody>${rows}</tbody></table></div>
        <button onclick="window.print()" class="btn btn-primary w-full">طباعة كشف التصفية</button>
      </div>`);
  };

  UI.openCycleModal = (editId = '') => {
    const st = Store.getState();
    const c = editId ? st.cycles.find(x => x.id === editId) : null;
    UI.openModal(c ? 'تعديل بيانات الدورة' : 'بدء دورة فراخ جديدة', `<form onsubmit="Mar3yUI.saveCycleUI(event,'${editId}')" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div><label class="erp-label">اسم الدورة *</label><input id="cyc-name" value="${U.esc(c?.name||'')}" required class="erp-input" placeholder="مثال: دورة ديسمبر 2026" /></div>
      <div><label class="erp-label">السلالة المرجعية</label><select id="cyc-breed" class="erp-select">${['Cobb 500','Ross 308','Arbor Acres'].map(b => `<option ${c?.breed===b?'selected':''}>${b}</option>`).join('')}</select></div>
      <div><label class="erp-label">العنبر</label><select id="cyc-shed" class="erp-select">${(st.sheds||[]).map(sh => `<option value="${sh.id}" ${c?.shedId===sh.id?'selected':''}>${U.esc(sh.name)}</option>`).join('')}</select></div>
      <div><label class="erp-label">تاريخ التسكين *</label><input type="date" id="cyc-date" value="${c?.startDate||U.todayISO()}" required class="erp-input num" /></div>
      <div><label class="erp-label">عدد الكتاكيت المسكنة *</label><input type="number" min="1" id="cyc-cnt" value="${c?.initialCount||5000}" required class="erp-input num" /></div>
      <div><label class="erp-label">سعر الكتكوت (EGP)</label><input type="number" step="0.01" id="cyc-price" value="${c?.chickPrice||32}" class="erp-input num" /></div>
      <div><label class="erp-label">نصيب الدورة من الإيجار (EGP)</label><input type="number" step="0.01" id="cyc-rent" value="${c?.allocatedRent||0}" class="erp-input num" /></div>
      <div><label class="erp-label">ملاحظات</label><input id="cyc-notes" value="${U.esc(c?.notes||'')}" class="erp-input" /></div>
      <div class="sm:col-span-2 flex justify-end gap-2 pt-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ الدورة</button></div>
    </form>`);
  };

  UI.saveCycleUI = (e, editId = '') => {
    e.preventDefault();
    const st = Store.getState();
    const data = {
      name: document.getElementById('cyc-name').value.trim(),
      breed: document.getElementById('cyc-breed').value,
      shedId: document.getElementById('cyc-shed').value,
      farmId: st.activeFarmId || 'FARM-1',
      startDate: document.getElementById('cyc-date').value,
      initialCount: Number(document.getElementById('cyc-cnt').value || 0),
      chickPrice: Number(document.getElementById('cyc-price').value || 0),
      allocatedRent: Number(document.getElementById('cyc-rent').value || 0),
      notes: document.getElementById('cyc-notes').value.trim()
    };
    if (editId) {
      const c = st.cycles.find(x => x.id === editId);
      if (c) Object.assign(c, data);
      Tx.addAudit(st, Store.getUser(), 'تعديل دورة', data.name, editId);
    } else {
      const id = U.uid('CYC');
      st.cycles.unshift({ id, ...data, targetEndDate: U.addDaysISO(data.startDate, 35), closedDate: '', status: 'نشطة', locked: false, vaccines: [{ id: U.uid('VAC'), day: 7, name: 'تحصين هيتشنر B1 + IB', done: false }, { id: U.uid('VAC'), day: 14, name: 'تحصين جمبورو', done: false }], checklist: ERP.Schema.DEFAULT_PREPLACEMENT_CHECKLIST.map((t, i) => ({ id: 'CHK-' + i, title: t, done: false })), logs: [] });
      selectedCycleId = id;
      Tx.addAudit(st, Store.getUser(), 'دورة جديدة', data.name, id);
    }
    Store.commit('cycle:saved'); UI.closeModal(true); UI.showToast('تم حفظ بيانات الدورة بنجاح');
  };

  UI.openDailyLogModal = (cycleId = '', editLogId = '', prefill = null) => {
    const st = Store.getState();
    const c = getActiveCycle(st, cycleId);
    if (!c) return UI.showToast('أضف دورة إنتاج أولاً.', 'warning');
    const l = editLogId ? c.logs.find(x => x.id === editLogId) : (prefill || null);
    const feedItems = st.items.filter(i => i.category === 'أعلاف');
    UI.openModal(editLogId ? `تعديل يومية عنبر: ${c.name}` : `تسجيل يومية عنبر: ${c.name}`, `<form onsubmit="Mar3yUI.saveDailyLogUI(event,'${c.id}','${editLogId}')" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div><label class="erp-label">التاريخ *</label><input type="date" id="dl-date" value="${l?.date || U.todayISO()}" required class="erp-input num" /></div>
      <div><label class="erp-label">عدد النافق *</label><input type="number" min="0" id="dl-mort" value="${l?.mortality ?? 0}" required class="erp-input num" /></div>
      <div><label class="erp-label">عدد الفرز / الاستبعاد</label><input type="number" min="0" id="dl-cull" value="${l?.culling ?? 0}" class="erp-input num" /></div>
      <div><label class="erp-label">العلف المستهلك (كجم)</label><input type="number" step="0.5" min="0" id="dl-feed" value="${l?.feedKg ?? 0}" class="erp-input num" /></div>
      <div><label class="erp-label">صنف العلف بالمخزن (خصم تلقائي بالمتوسط المرجح)</label><select id="dl-item" class="erp-select"><option value="">-- بدون خصم مخزني --</option>${feedItems.map(i => `<option value="${i.id}" ${l?.feedItemId === i.id ? 'selected' : ''}>${U.esc(i.name)} (رصيد: ${U.fmtNum(i.qty,1)} ${U.esc(i.unit)})</option>`).join('')}</select></div>
      <div><label class="erp-label">استهلاك المياه (لتر)</label><input type="number" step="1" min="0" id="dl-water" value="${l?.waterLiters ?? 0}" class="erp-input num" /></div>
      <div><label class="erp-label">متوسط الوزن (جرام)</label><input type="number" min="0" id="dl-wt" value="${l?.avgWeightG ?? 0}" class="erp-input num" /></div>
      <div class="grid grid-cols-2 gap-2">
        <div><label class="erp-label">الحرارة °C</label><input type="number" step="0.1" id="dl-temp" value="${l?.tempC ?? ''}" class="erp-input num" /></div>
        <div><label class="erp-label">الرطوبة %</label><input type="number" step="1" id="dl-hum" value="${l?.humidityPct ?? ''}" class="erp-input num" /></div>
      </div>
      <div><label class="erp-label">الأدوية / التحصينات</label><input id="dl-med" value="${U.esc(l?.medicine || '')}" class="erp-input" /></div>
      <div><label class="erp-label">ملاحظات</label><input id="dl-notes" value="${U.esc(l?.notes || '')}" class="erp-input" /></div>
      <div class="sm:col-span-2 flex justify-end gap-2 pt-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">${UI.isWorkerMode() && st.settings.workerRequiresApproval ? 'إرسال للمدير للاعتماد' : 'حفظ اليومية وتحديث المخزون'}</button></div>
    </form>`);
  };

  UI.saveDailyLogUI = (e, cycleId, editLogId = '') => {
    e.preventDefault();
    const st = Store.getState();
    const payload = {
      editLogId,
      date: document.getElementById('dl-date').value,
      mortality: Number(document.getElementById('dl-mort').value || 0),
      culling: Number(document.getElementById('dl-cull').value || 0),
      feedKg: Number(document.getElementById('dl-feed').value || 0),
      feedItemId: document.getElementById('dl-item').value,
      waterLiters: Number(document.getElementById('dl-water').value || 0),
      avgWeightG: Number(document.getElementById('dl-wt').value || 0),
      tempC: document.getElementById('dl-temp').value,
      humidityPct: document.getElementById('dl-hum').value,
      medicine: document.getElementById('dl-med').value.trim(),
      notes: document.getElementById('dl-notes').value.trim()
    };

    // Worker Mode approval queue when configured
    if (UI.isWorkerMode() && st.settings.workerRequiresApproval && !editLogId) {
      st.pendingSubmissions = st.pendingSubmissions || [];
      st.pendingSubmissions.unshift({
        id: U.uid('SUB'), type: 'dailyLog', cycleId, payload, status: 'pending',
        submittedBy: Store.getUser()?.name, submittedAt: U.nowReadable()
      });
      Store.commit('worker:submitted'); UI.closeModal(true);
      UI.showToast('تم إرسال اليومية لقائمة اعتماد المدير بنجاح', 'info');
      return;
    }

    const res = Tx.saveDailyLog(st, cycleId, payload, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('dailyLog:saved'); UI.closeModal(true); UI.showToast('تم حفظ اليومية وإعادة احتساب المخزون والمؤشرات');
  };

  UI.voidDailyLogUI = (cycleId, logId) => {
    if (!UI.requireManagerPin('إلغاء اليومية وعكس صرف العلف')) return;
    const reason = prompt('سبب إلغاء اليومية:', 'تصحيح قيد') || 'إلغاء';
    const res = Tx.voidDailyLog(Store.getState(), cycleId, logId, reason, Store.getUser());
    if (!res.ok) return UI.showToast(res.error, 'error');
    Store.commit('dailyLog:voided'); UI.showToast('تم إلغاء اليومية وإعادة احتساب المخزون');
  };

  // ==================== 3. WEIGHT SAMPLING & UNIFORMITY ====================
  UI.renderWeights = (container) => {
    const st = Store.getState();
    const c = getActiveCycle(st);
    const samples = (st.weightSamples || []).filter(ws => !c || ws.cycleId === c.id).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const latest = samples[0] ? Prod.analyzeWeightSample(samples[0], c?.breed) : null;

    container.innerHTML = `
      <div class="erp-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="font-bold text-sm">عينات الوزن والتجانس (Weight Sampling & Uniformity)</h3>
          <p class="text-xs mt-0.5" style="color:var(--text-muted);">${latest ? U.esc(latest.formulaNote) : 'سجل أوزان فردية لحساب المتوسط، الانحراف المعياري، معامل الاختلاف CV%، ونسبة التجانس.'}</p>
        </div>
        ${UI.can('add') ? `<button onclick="Mar3yUI.openWeightSampleModal('${c?.id || ''}')" class="btn btn-primary btn-sm">+ تسجيل عينة أوزان جديدة</button>` : ''}
      </div>

      ${latest ? `
        <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          ${UI.kpiCard({ label: 'عدد طيور العينة', value: latest.count, icon: 'hash', tone: 'neutral' })}
          ${UI.kpiCard({ label: 'متوسط الوزن', value: `${latest.avgG} جم`, sub: `المستهدف ${latest.targetWeightG} جم`, icon: 'scale', tone: 'brand' })}
          ${UI.kpiCard({ label: 'أقل / أعلى وزن', value: `${latest.minG} / ${latest.maxG}`, sub: 'جرام', icon: 'arrow-up-down', tone: 'info' })}
          ${UI.kpiCard({ label: 'الانحراف المعياري', value: `${latest.stdDevG} جم`, icon: 'activity', tone: 'neutral' })}
          ${UI.kpiCard({ label: 'معامل الاختلاف CV%', value: `${latest.cvPct}%`, sub: latest.cvPct <= 10 ? 'ممتاز' : 'يحتاج متابعة', icon: 'percent', tone: latest.cvPct <= 10 ? 'success' : 'warn' })}
          ${UI.kpiCard({ label: `التجانس (±${latest.tolerancePct}%)`, value: `${latest.uniformityPct}%`, sub: `${latest.withinRange} من ${latest.count} طائر`, icon: 'check-circle', tone: latest.uniformityPct >= 80 ? 'success' : 'warn' })}
        </div>` : ''}

      <div class="erp-card">
        <h3 class="font-bold text-xs mb-3">منحنى تطور متوسط الوزن الفعلي مقابل القياسي</h3>
        <div class="h-60"><canvas id="chart-weights"></canvas></div>
      </div>

      ${UI.renderDataTable('tbl-weights', {
        exportName: 'عينات_الأوزان',
        rows: samples.map(ws => ({ ...ws, stats: Prod.analyzeWeightSample(ws, c?.breed) })),
        columns: [
          { key: 'date', label: 'التاريخ', tdClass: 'num font-semibold' },
          { key: 'ageDays', label: 'العمر (يوم)', tdClass: 'num' },
          { key: 'count', label: 'حجم العينة', tdClass: 'num', raw: r => r.stats.count, render: r => r.stats.count },
          { key: 'avgG', label: 'المتوسط (جم)', tdClass: 'num font-bold', raw: r => r.stats.avgG, render: r => r.stats.avgG + ' g' },
          { key: 'target', label: 'المستهدف', tdClass: 'num', raw: r => r.stats.targetWeightG, render: r => r.stats.targetWeightG + ' g' },
          { key: 'cv', label: 'CV%', tdClass: 'num', raw: r => r.stats.cvPct, render: r => r.stats.cvPct + '%' },
          { key: 'unif', label: 'التجانس %', tdClass: 'num font-bold', raw: r => r.stats.uniformityPct, render: r => `<span class="badge ${r.stats.uniformityPct>=80?'badge-success':'badge-warn'}">${r.stats.uniformityPct}%</span>` },
          { key: 'notes', label: 'ملاحظات' }
        ]
      })}`;

    const chron = samples.slice().reverse();
    if (chron.length) {
      UI.renderChart('chart-weights', {
        type: 'line',
        data: {
          labels: chron.map(w => `يوم ${w.ageDays} (${w.date})`),
          datasets: [
            { label: 'متوسط العينة (جم)', data: chron.map(w => Prod.analyzeWeightSample(w, c?.breed).avgG), borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,0.12)', fill: true, tension: 0.3 },
            { label: 'الوزن القياسي (جم)', data: chron.map(w => Prod.analyzeWeightSample(w, c?.breed).targetWeightG), borderColor: '#64748b', borderDash: [5, 5], tension: 0.3 }
          ]
        }
      });
    }
  };

  UI.openWeightSampleModal = (cycleId = '') => {
    const st = Store.getState();
    const c = getActiveCycle(st, cycleId);
    if (!c) return UI.showToast('أضف دورة أولاً.', 'warning');
    const s = Prod.getCycleStats(st, c);
    UI.openModal(`تسجيل عينة أوزان — ${c.name}`, `<form onsubmit="Mar3yUI.saveWeightSampleUI(event,'${c.id}')" class="space-y-3">
      <div class="grid grid-cols-3 gap-3">
        <div><label class="erp-label">التاريخ *</label><input type="date" id="ws-date" value="${U.todayISO()}" required class="erp-input num" /></div>
        <div><label class="erp-label">عمر الطيور (يوم) *</label><input type="number" min="1" id="ws-age" value="${s.ageDays}" required class="erp-input num" /></div>
        <div><label class="erp-label">نطاق التجانس (±%)</label><input type="number" min="5" max="25" id="ws-tol" value="${st.settings.alertConfig?.uniformityTolerancePct || 10}" class="erp-input num" /></div>
      </div>
      <div>
        <label class="erp-label">الأوزان الفردية بالجرام (افصل بمسافة أو فاصلة أو سطر — يدعم اللصق من الميزان الرقمي / CSV) *</label>
        <textarea id="ws-list" rows="4" required class="erp-textarea num" placeholder="مثال: 920, 950, 890, 910, 935, 905, 880, 960, 915, 925"></textarea>
      </div>
      <div><label class="erp-label">ملاحظات العينة</label><input id="ws-notes" class="erp-input" placeholder="مثال: عينة عشوائية من 3 مستويات بالبطاريات" /></div>
      <div class="flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ وتحليل العينة</button></div>
    </form>`);
  };

  UI.saveWeightSampleUI = (e, cycleId) => {
    e.preventDefault();
    const raw = document.getElementById('ws-list').value;
    const weightsG = raw.split(/[\s,;\n]+/).map(Number).filter(n => Number.isFinite(n) && n > 0);
    if (weightsG.length < 3) return UI.showToast('أدخل 3 أوزان صالحة على الأقل لحساب التجانس.', 'error');
    const st = Store.getState();
    st.weightSamples = st.weightSamples || [];
    st.weightSamples.unshift({
      id: U.uid('WS'), cycleId, date: document.getElementById('ws-date').value,
      ageDays: Number(document.getElementById('ws-age').value || 1),
      tolerancePct: Number(document.getElementById('ws-tol').value || 10),
      weightsG, notes: document.getElementById('ws-notes').value.trim(),
      createdBy: Store.getUser()?.name
    });
    Tx.addAudit(st, Store.getUser(), 'تسجيل عينة أوزان', `${weightsG.length} طائر`);
    Store.commit('weights:saved'); UI.closeModal(true); UI.showToast('تم حفظ وتحليل عينة الأوزان');
  };

  // ==================== 4. PRODUCTION & FEED FORECASTING ====================
  UI.renderForecast = (container) => {
    const st = Store.getState();
    const c = getActiveCycle(st);
    const fc = c ? Prod.forecastCycle(st, c, forecastOpts) : null;
    const canFin = UI.can('viewFinancials');

    container.innerHTML = `
      <div class="erp-card flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 class="font-bold text-sm">توقعات الإنتاج والعلف والربحية (Production Forecasting)</h3>
          <p class="text-xs mt-0.5" style="color:var(--text-muted);">مبني على الأداء الفعلي للدورة ومنحنى سلالة ${U.esc(fc?.breed || 'Cobb 500')} (تقديرات استرشادية وليست نتائج مضمونة).</p>
        </div>
        <div class="flex flex-wrap items-end gap-2">
          <div><label class="erp-label">عمر البيع المستهدف (يوم)</label><input type="number" min="28" max="45" value="${forecastOpts.harvestAgeDays}" onchange="Mar3yUI.updateForecastOpt('harvestAgeDays', this.value)" class="erp-input w-24 py-1.5 num" /></div>
          ${canFin ? `<div><label class="erp-label">سعر البورصة المتوقع (EGP/كجم)</label><input type="number" step="0.5" value="${forecastOpts.marketPricePerKg}" onchange="Mar3yUI.updateForecastOpt('marketPricePerKg', this.value)" class="erp-input w-28 py-1.5 num" /></div>` : ''}
        </div>
      </div>

      ${!fc ? `<div class="erp-card">${UI.emptyState('sparkles', 'لا توجد دورة للتوقع', 'أضف دورة إنتاج لتشغيل التوقعات.')}</div>` : `
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          ${UI.kpiCard({ label: 'احتياج العلف للـ 7 أيام القادمة', value: `${U.fmtNum(fc.next7DaysFeedKg, 1)} كجم`, sub: `المتبقي حتى عمر ${fc.targetHarvestAge}: ${U.fmtNum(fc.totalRemainingFeedKg,0)} كجم`, icon: 'package', tone: 'brand' })}
          ${UI.kpiCard({ label: 'متوسط الوزن النهائي المتوقع', value: `${U.fmtNum(fc.expectedFinalAvgWeightG, 0)} جم`, sub: `معامل نمو فعلي ${Math.round(fc.growthRatio * 100)}%`, icon: 'scale', tone: 'info' })}
          ${UI.kpiCard({ label: 'الوزن الحي النهائي المتوقع', value: `${U.fmtNum(fc.expectedFinalLiveKg, 0)} كجم`, sub: `${U.fmtNum(fc.expectedFinalBirds, 0)} طائر متوقع`, icon: 'bird', tone: 'success' })}
          ${canFin ? UI.kpiCard({ label: 'التكلفة المتوقعة للكيلو', value: U.fmtMoney(fc.expectedCostPerKg), sub: `إجمالي تكلفة متوقعة ${U.fmtNum(fc.expectedTotalCost, 0)} (±${fc.uncertaintyPct}%)`, icon: 'calculator', tone: 'warn' }) : ''}
        </div>

        ${canFin ? `
          <div class="erp-card">
            <h4 class="font-bold text-xs mb-3">سيناريوهات أسعار السوق عند البيع (عمر ${fc.targetHarvestAge} يوم)</h4>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              ${fc.priceScenarios.map(sc => `
                <div class="p-3.5 rounded-xl border" style="border-color:var(--border-subtle);background:var(--bg-subtle);">
                  <div class="text-xs font-bold">${U.esc(sc.label)} (<span class="num">${U.fmtMoney(sc.pricePerKg)}/كجم</span>)</div>
                  <div class="text-xs mt-1.5">الإيراد المتوقع: <strong class="num">${U.fmtMoney(sc.revenue)}</strong></div>
                  <div class="text-sm font-bold mt-1 num ${sc.estResult >= 0 ? 'text-emerald-600' : 'text-red-600'}">النتيجة التقديرية: ${U.fmtMoney(sc.estResult)}</div>
                </div>`).join('')}
            </div>
          </div>` : ''}

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div class="lg:col-span-2 erp-card">
            <h4 class="font-bold text-xs mb-3">خطة استهلاك العلف والوزن المتوقع يومياً</h4>
            <div class="h-60"><canvas id="chart-forecast"></canvas></div>
          </div>
          <div class="erp-card space-y-2">
            <h4 class="font-bold text-xs">افتراضات التوقع وهامش عدم اليقين</h4>
            <ul class="text-xs space-y-2 list-disc pr-4" style="color:var(--text-secondary);">
              ${fc.assumptions.map(a => `<li>${U.esc(a)}</li>`).join('')}
            </ul>
          </div>
        </div>`}`;

    if (fc && fc.dailyPlan.length) {
      UI.renderChart('chart-forecast', {
        type: 'bar',
        data: {
          labels: fc.dailyPlan.slice(0, 14).map(d => `يوم ${d.ageDays}`),
          datasets: [
            { label: 'علف يومي متوقع (كجم)', data: fc.dailyPlan.slice(0, 14).map(d => d.projectedFeedKg), backgroundColor: '#0f4c3a', borderRadius: 5, yAxisID: 'y' },
            { label: 'وزن متوقع (جم)', data: fc.dailyPlan.slice(0, 14).map(d => d.projectedWeightG), type: 'line', borderColor: '#10b981', tension: 0.3, yAxisID: 'y1' }
          ]
        },
        options: { scales: { y: { position: 'right' }, y1: { position: 'left', grid: { drawOnChartArea: false } } } }
      });
    }
  };
  UI.updateForecastOpt = (k, v) => { forecastOpts[k] = Number(v); UI.renderCurrentSection(); };

  // ==================== 5. CYCLE BENCHMARK COMPARISON ====================
  UI.renderBenchmark = (container) => {
    const st = Store.getState();
    const canFin = UI.can('viewFinancials');
    const rows = st.cycles.map(c => ({ c, s: Prod.getCycleStats(st, c) }));
    container.innerHTML = `
      <div class="erp-card">
        <h3 class="font-bold text-sm mb-3">مقارنة الأداء الفني والمالي بين الدورات (Benchmark)</h3>
        <div class="h-60"><canvas id="chart-bench"></canvas></div>
      </div>
      ${UI.renderDataTable('tbl-benchmark', {
        exportName: 'مقارنة_الدورات',
        rows,
        columns: [
          { key: 'name', label: 'الدورة', raw: r => r.c.name, render: r => `<strong>${U.esc(r.c.name)}</strong><div class="text-[11px]" style="color:var(--text-muted);">${U.esc(r.c.breed)}</div>` },
          { key: 'init', label: 'المسكن', tdClass: 'num', raw: r => r.c.initialCount, render: r => U.fmtNum(r.c.initialCount, 0) },
          { key: 'mort', label: 'النافق %', tdClass: 'num text-red-600 font-semibold', raw: r => r.s.mortPct, render: r => r.s.mortPct + '%' },
          { key: 'wt', label: 'الوزن (جم)', tdClass: 'num', raw: r => r.s.avgWeightG, render: r => U.fmtNum(r.s.avgWeightG, 0) + ' g' },
          { key: 'fcr', label: 'FCR', tdClass: 'num font-bold', raw: r => r.s.economicFCR, render: r => r.s.economicFCR },
          { key: 'epef', label: 'EPEF', tdClass: 'num font-bold text-emerald-600', raw: r => r.s.epef, render: r => r.s.epef },
          ...(canFin ? [
            { key: 'feed', label: 'تكلفة العلف', tdClass: 'num', raw: r => r.s.effectiveFeedCost, render: r => U.fmtMoney(r.s.effectiveFeedCost) },
            { key: 'chick', label: 'الكتاكيت', tdClass: 'num', raw: r => r.s.chickCost, render: r => U.fmtMoney(r.s.chickCost) },
            { key: 'cpkg', label: 'تكلفة الكيلو', tdClass: 'num font-bold', raw: r => r.s.costPerKg, render: r => U.fmtMoney(r.s.costPerKg) },
            { key: 'net', label: 'النتيجة التقديرية', tdClass: 'num font-bold', raw: r => r.s.estimatedOperationalResult, render: r => `<span class="${r.s.estimatedOperationalResult>=0?'text-emerald-600':'text-red-600'}">${U.fmtMoney(r.s.estimatedOperationalResult)}</span>` }
          ] : [])
        ]
      })}`;

    if (rows.length) {
      UI.renderChart('chart-bench', {
        type: 'bar',
        data: {
          labels: rows.map(r => r.c.name),
          datasets: [
            { label: 'EPEF', data: rows.map(r => r.s.epef), backgroundColor: '#0f4c3a', borderRadius: 6 },
            { label: 'الوزن (×10 جم)', data: rows.map(r => Math.round(r.s.avgWeightG / 10)), backgroundColor: '#10b981', borderRadius: 6 }
          ]
        }
      });
    }
  };
})(window);
