(function (root) {
  'use strict';
  const ERP = root.Mar3yERP;
  const U = ERP.Utils;
  const Store = ERP.Store;
  const Prod = ERP.Production;
  const Fin = ERP.Finance;
  const Inv = ERP.Inventory;
  const Prt = ERP.Partners;
  const Alerts = ERP.Alerts;
  const UI = (root.Mar3yUI = root.Mar3yUI || {});

  let dashPeriod = 'all';
  let dashCycleId = '';

  UI.openDashboardCustomizeModal = () => {
    const st = Store.getState();
    const widgets = st.settings.dashboardWidgets || ERP.Schema.DEFAULT_WIDGETS;
    UI.openModal('تخصيص لوحة التحكم التنفيذية', `
      <div class="space-y-2">
        <p class="text-xs" style="color:var(--text-muted);">اختر الأقسام التي تظهر في لوحتك التنفيذية:</p>
        ${widgets.map((w, idx) => `
          <label class="flex items-center justify-between p-2.5 rounded-lg border cursor-pointer" style="border-color:var(--border-subtle);background:var(--bg-subtle);">
            <span class="font-semibold">${U.esc(w.label)}</span>
            <input type="checkbox" ${w.visible ? 'checked' : ''} onchange="Mar3yUI.toggleWidget(${idx}, this.checked)" class="w-4 h-4 accent-emerald-600" />
          </label>`).join('')}
        <div class="flex justify-end pt-2"><button onclick="Mar3yUI.closeModal(true)" class="btn btn-primary">إغلاق</button></div>
      </div>
    `, 'max-w-md');
  };

  UI.toggleWidget = (idx, checked) => {
    const st = Store.getState();
    if (st.settings.dashboardWidgets?.[idx]) {
      st.settings.dashboardWidgets[idx].visible = checked;
      Store.commit('ui:widgets', { silentCloud: true });
    }
  };

  UI.renderDashboard = (container) => {
    const st = Store.getState();
    const canFin = UI.can('viewFinancials');
    const cycles = st.activeShedId && st.activeShedId !== 'ALL'
      ? st.cycles.filter(c => c.shedId === st.activeShedId)
      : st.cycles;
    const activeCycle = cycles.find(c => c.id === dashCycleId) || cycles.find(c => c.status === 'نشطة') || cycles[0];
    if (activeCycle) dashCycleId = activeCycle.id;

    const cs = Prod.getCycleStats(st, activeCycle);
    const tot = Fin.getTotalsByPeriod(st, dashPeriod);
    const availCash = Fin.getTotalTreasuryBalance(st) + Fin.getTotalBankBalance(st);
    const ar = Fin.getTotalCustomersBalance(st);
    const ap = Fin.getTotalSuppliersBalance(st);
    const alerts = Alerts.evaluateAlerts(st).filter(a => a.status === 'open');
    const vis = (id) => (st.settings.dashboardWidgets || []).find(w => w.id === id)?.visible !== false;

    const logs = Prod.getSortedActiveLogs(activeCycle);
    const progressPct = Math.min(100, Math.round((cs.ageDays / 35) * 100));

    container.innerHTML = `
      <!-- شريط الفلاتر والتحكم التنفيذي -->
      <div class="erp-card flex flex-wrap items-center justify-between gap-3 no-print">
        <div class="flex flex-wrap items-center gap-2">
          <select onchange="Mar3yUI.setDashCycle(this.value)" class="erp-select w-auto py-1.5 text-xs font-semibold">
            ${cycles.length ? cycles.map(c => `<option value="${c.id}" ${activeCycle?.id === c.id ? 'selected' : ''}>${U.esc(c.name)} (${U.esc(c.status)})</option>`).join('') : '<option value="">لا توجد دورات</option>'}
          </select>
          <div class="flex items-center gap-1 p-1 rounded-lg" style="background:var(--bg-subtle);">
            ${[['all','الكل'],['daily','اليوم'],['weekly','7 أيام'],['monthly','الشهر'],['yearly','السنة']].map(([k,l]) => `<button onclick="Mar3yUI.setDashPeriod('${k}')" class="px-2.5 py-1 rounded-md text-xs font-semibold ${dashPeriod===k?'btn-primary':''}" style="${dashPeriod===k?'':'color:var(--text-secondary);'}">${l}</button>`).join('')}
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <button onclick="Mar3yUI.openDashboardCustomizeModal()" class="btn btn-secondary btn-sm"><i data-lucide="sliders-horizontal" class="w-3.5 h-3.5"></i><span>تخصيص اللوحة</span></button>
          ${UI.can('add') ? `<button onclick="Mar3yUI.openDailyLogModal('${activeCycle?.id||''}')" class="btn btn-primary btn-sm"><i data-lucide="plus" class="w-3.5 h-3.5"></i><span>يومية عنبر</span></button>` : ''}
        </div>
      </div>

      ${vis('cycle_hero') ? `
        <div class="erp-card">
          <div class="flex flex-wrap items-center justify-between gap-4 pb-4 border-b" style="border-color:var(--border-subtle);">
            <div>
              <div class="flex items-center gap-2">
                <span class="badge badge-success">${activeCycle ? U.esc(activeCycle.status) : 'بدون دورة نشطة'}</span>
                <span class="text-xs font-semibold" style="color:var(--text-muted);">${activeCycle ? `${U.esc(activeCycle.breed)} • بداية ${activeCycle.startDate}` : ''}</span>
              </div>
              <h3 class="text-lg font-bold mt-1">${activeCycle ? U.esc(activeCycle.name) : 'ابدأ بإنشاء أول دورة إنتاج'}</h3>
            </div>
            <div class="w-full sm:w-64">
              <div class="flex justify-between text-xs font-semibold mb-1"><span>تقدم الدورة (هدف 35 يوم)</span><span class="num">${cs.ageDays} يوم (${progressPct}%)</span></div>
              <div class="w-full h-2 rounded-full overflow-hidden" style="background:var(--bg-subtle);"><div class="h-full rounded-full" style="width:${progressPct}%;background:var(--brand-accent);"></div></div>
            </div>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 pt-4 text-xs">
            <div><span style="color:var(--text-muted);">الطيور الحية</span><div class="text-base font-bold num mt-0.5">${U.fmtNum(cs.alive, 0)} <span class="text-[11px] font-normal">/ ${U.fmtNum(cs.initialCount, 0)}</span></div></div>
            <div><span style="color:var(--text-muted);">النافق والفرز</span><div class="text-base font-bold num mt-0.5 ${cs.mortPct >= 5 ? 'text-red-600' : ''}">${U.fmtNum(cs.totalLost, 0)} (${U.fmtNum(cs.mortPct, 2)}%)</div></div>
            <div><span style="color:var(--text-muted);">متوسط الوزن / القياسي</span><div class="text-base font-bold num mt-0.5">${U.fmtNum(cs.avgWeightG, 0)}g <span class="text-[11px] font-normal">/ ${U.fmtNum(cs.targetWeightG, 0)}g</span></div></div>
            <div><span style="color:var(--text-muted);">العلف التراكمي / اليومي</span><div class="text-base font-bold num mt-0.5">${U.fmtNum(cs.feedKg, 0)} kg <span class="text-[11px] font-normal">(${U.fmtNum(cs.dailyFeedLastKg, 0)})</span></div></div>
            <div><span style="color:var(--text-muted);">FCR اقتصادي / EPEF</span><div class="text-base font-bold num mt-0.5">${U.fmtNum(cs.economicFCR, 2)} • ${U.fmtNum(cs.epef, 0)}</div></div>
            ${canFin ? `<div><span style="color:var(--text-muted);">تكلفة الكيلو التقديرية</span><div class="text-base font-bold num mt-0.5" style="color:var(--brand-accent);">${U.fmtMoney(cs.costPerKg)}</div></div>` : `<div><span style="color:var(--text-muted);">نسبة الماء للعلف</span><div class="text-base font-bold num mt-0.5">${U.fmtNum(cs.waterFeedRatio, 2)} : 1</div></div>`}
          </div>
        </div>` : ''}

      ${vis('exec_kpis') && canFin ? `
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          ${UI.kpiCard({ label: 'السيولة المتاحة (خزنة + بنوك)', value: U.fmtMoney(availCash), sub: `خزنة ${U.fmtNum(Fin.getTotalTreasuryBalance(st),0)} • بنوك ${U.fmtNum(Fin.getTotalBankBalance(st),0)}`, icon: 'wallet', tone: 'brand', onClick: "Mar3yUI.navigate('treasury')" })}
          ${UI.kpiCard({ label: 'إجمالي المبيعات (الفترة)', value: U.fmtMoney(tot.totalSales), sub: `إيرادات أخرى: ${U.fmtMoney(tot.totalOtherRevenues)}`, icon: 'trending-up', tone: 'success', onClick: "Mar3yUI.navigate('sales')" })}
          ${UI.kpiCard({ label: 'التكاليف التشغيلية والمشتريات', value: U.fmtMoney(tot.totalPurchases + tot.totalExpenses), sub: `تأسيسية منفصلة: ${U.fmtMoney(tot.capexExpenses)}`, icon: 'trending-down', tone: 'danger', onClick: "Mar3yUI.navigate('expenses')" })}
          ${UI.kpiCard({ label: 'نتيجة الدورة التشغيلية التقديرية', value: U.fmtMoney(cs.estimatedOperationalResult), sub: 'تقدير تشغيلي (وليس ربحاً محاسبياً مدققاً)', icon: 'calculator', tone: cs.estimatedOperationalResult >= 0 ? 'success' : 'warn', onClick: "Mar3yUI.navigate('fin_intel')" })}
          ${UI.kpiCard({ label: 'قيمة المخزون (متوسط مرجح)', value: U.fmtMoney(Inv.getTotalStockValue(st)), sub: `${st.items.length} صنف مسجل بالمخازن`, icon: 'warehouse', tone: 'info', onClick: "Mar3yUI.navigate('warehouses')" })}
          ${UI.kpiCard({ label: 'مستحقات لدى العملاء (AR)', value: U.fmtMoney(ar), sub: `${st.customers.length} عميل وتاجر`, icon: 'users', tone: 'neutral', onClick: "Mar3yUI.navigate('customers')" })}
          ${UI.kpiCard({ label: 'مستحقات للموردين (AP)', value: U.fmtMoney(ap), sub: `${st.suppliers.length} مورد`, icon: 'truck', tone: ap > 0 ? 'warn' : 'neutral', onClick: "Mar3yUI.navigate('suppliers')" })}
          ${UI.kpiCard({ label: 'التكلفة التقديرية للدورة النشطة', value: U.fmtMoney(cs.directCosts), sub: `علف مستهلك ${U.fmtNum(cs.effectiveFeedCost,0)} • كتاكيت ${U.fmtNum(cs.chickCost,0)}`, icon: 'pie-chart', tone: 'brand', onClick: "Mar3yUI.navigate('cycles')" })}
        </div>` : ''}

      ${vis('needs_attention') ? `
        <div class="erp-card">
          <div class="flex items-center justify-between mb-3">
            <h3 class="font-bold text-sm flex items-center gap-2"><i data-lucide="alert-triangle" class="w-4 h-4 text-amber-600"></i> مركز الانتباه والتنبيهات الذكية (Needs Attention)</h3>
            <span class="badge ${alerts.length ? 'badge-danger' : 'badge-success'} num">${alerts.length} مفتوح</span>
          </div>
          ${!alerts.length ? `<div class="text-xs p-4 rounded-xl text-center" style="background:var(--status-success-bg);color:var(--status-success);">جميع المؤشرات الإنتاجية والمالية والمخزنية ضمن النطاق الآمن.</div>` : `
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              ${alerts.slice(0, 6).map(a => `
                <div class="p-3 rounded-xl border flex flex-col justify-between gap-2" style="border-color:var(--border-subtle);background:var(--bg-subtle);">
                  <div>
                    <div class="flex items-center justify-between gap-2">
                      <span class="badge ${a.severity==='critical'?'badge-danger':(a.severity==='warning'?'badge-warn':'badge-info')}">${U.esc(a.category)}</span>
                      <button onclick="Mar3yUI.setAlertStatus('${a.id}','dismissed')" class="text-[11px] hover:underline" style="color:var(--text-muted);">تجاهل</button>
                    </div>
                    <div class="font-bold text-xs mt-1.5">${U.esc(a.title)}</div>
                    <div class="text-[11px] mt-0.5" style="color:var(--text-secondary);">${U.esc(a.reason)}</div>
                  </div>
                  <div class="flex justify-between items-center pt-1">
                    <button onclick="Mar3yUI.navigate('${a.targetSection}')" class="text-[11px] font-bold" style="color:var(--brand-accent);">مراجعة السجل ←</button>
                    <button onclick="Mar3yUI.setAlertStatus('${a.id}','resolved')" class="btn btn-secondary btn-sm py-0.5 px-2 text-[10.5px]">تم المعالجة</button>
                  </div>
                </div>`).join('')}
            </div>`}
        </div>` : ''}

      ${vis('prod_charts') ? `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="erp-card">
            <div class="flex items-center justify-between mb-3"><h3 class="font-bold text-xs">الوزن الفعلي مقابل المستهدف (${U.esc(activeCycle?.breed || 'Cobb 500')})</h3><span class="text-[11px]" style="color:var(--text-muted);">جرام / طائر</span></div>
            <div class="h-60"><canvas id="chart-dash-weight"></canvas></div>
          </div>
          <div class="erp-card">
            <div class="flex items-center justify-between mb-3"><h3 class="font-bold text-xs">النافق اليومي واستهلاك العلف</h3><span class="text-[11px]" style="color:var(--text-muted);">فعلي من اليوميات</span></div>
            <div class="h-60"><canvas id="chart-dash-mortfeed"></canvas></div>
          </div>
        </div>` : ''}

      ${vis('fin_charts') && canFin ? `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div class="erp-card">
            <h3 class="font-bold text-xs mb-3">ملخص الإيرادات والمصروفات والسيولة (EGP)</h3>
            <div class="h-60"><canvas id="chart-dash-fin"></canvas></div>
          </div>
          <div class="erp-card">
            <h3 class="font-bold text-xs mb-3">تطور رأس مال الشركاء (EGP)</h3>
            <div class="h-60"><canvas id="chart-dash-partners"></canvas></div>
          </div>
        </div>` : ''}

      ${vis('recent_activity') ? `
        <div class="erp-card">
          <div class="flex items-center justify-between mb-3">
            <h3 class="font-bold text-xs">آخر العمليات المسجلة في سجل الرقابة</h3>
            <button onclick="Mar3yUI.navigate('settings')" class="text-[11px] font-semibold" style="color:var(--brand-accent);">عرض السجل الكامل</button>
          </div>
          <div class="divide-y text-xs" style="border-color:var(--border-subtle);">
            ${(st.auditLogs || []).slice(0, 6).map(a => `<div class="py-2 flex flex-wrap items-center justify-between gap-2">
              <div><strong class="ml-2">${U.esc(a.action)}</strong><span style="color:var(--text-secondary);">${U.esc(a.details)}</span></div>
              <div class="text-[11px] num" style="color:var(--text-muted);">${U.esc(a.user)} • ${U.esc(a.timestamp)}</div>
            </div>`).join('') || '<div class="py-4 text-center" style="color:var(--text-muted);">لا توجد عمليات بعد</div>'}
          </div>
        </div>` : ''}
    `;

    // Render Real Charts
    if (vis('prod_charts') && activeCycle && logs.length) {
      const labels = logs.map(l => l.date);
      const actualWt = logs.map(l => Number(l.avgWeightG || 0));
      const targetWt = logs.map(l => {
        const age = Math.max(1, U.diffDays(activeCycle.startDate, l.date) + 1);
        return Prod.getBreedTarget(activeCycle.breed, age).targetWeightG;
      });
      UI.renderChart('chart-dash-weight', {
        type: 'line',
        data: {
          labels,
          datasets: [
            { label: 'الوزن الفعلي (جم)', data: actualWt, borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,0.12)', fill: true, tension: 0.3 },
            { label: 'المستهدف القياسي (جم)', data: targetWt, borderColor: '#64748b', borderDash: [5, 5], tension: 0.3 }
          ]
        }
      });
      UI.renderChart('chart-dash-mortfeed', {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: 'العلف اليومي (كجم)', data: logs.map(l => Number(l.feedKg || 0)), backgroundColor: '#0f4c3a', borderRadius: 6, yAxisID: 'y' },
            { label: 'النافق اليومي (طائر)', data: logs.map(l => Number(l.mortality || 0)), type: 'line', borderColor: '#dc2626', backgroundColor: '#dc2626', tension: 0.25, yAxisID: 'y1' }
          ]
        },
        options: {
          scales: {
            y: { position: 'right', title: { display: true, text: 'علف (كجم)' } },
            y1: { position: 'left', grid: { drawOnChartArea: false }, title: { display: true, text: 'نافق' } }
          }
        }
      });
    }

    if (vis('fin_charts') && canFin) {
      UI.renderChart('chart-dash-fin', {
        type: 'bar',
        data: {
          labels: ['المبيعات', 'إيرادات أخرى', 'المشتريات', 'مصروفات تشغيلية', 'السيولة المتاحة'],
          datasets: [{
            label: 'EGP',
            data: [tot.totalSales, tot.totalOtherRevenues, tot.totalPurchases, tot.totalExpenses, availCash],
            backgroundColor: ['#059669', '#0284c7', '#d97706', '#dc2626', '#0f4c3a'],
            borderRadius: 6
          }]
        },
        options: { plugins: { legend: { display: false } } }
      });

      const capSeries = Prt.getCapitalEvolutionSeries(st);
      const palette = ['#0f4c3a', '#10b981', '#0284c7', '#d97706', '#7c3aed'];
      UI.renderChart('chart-dash-partners', {
        type: 'line',
        data: {
          labels: capSeries.labels.length ? capSeries.labels : [U.todayISO()],
          datasets: capSeries.series.map((s, i) => ({
            label: s.name, data: s.data.length ? s.data : [0],
            borderColor: palette[i % palette.length], tension: 0.25, fill: false
          }))
        }
      });
    }
  };

  UI.setDashPeriod = (p) => { dashPeriod = p; UI.renderCurrentSection(); };
  UI.setDashCycle = (id) => { dashCycleId = id; UI.renderCurrentSection(); };

  // ==================== REPORT STUDIO (14 REPORTS + SCHEDULED TEMPLATES) ====================
  let activeReport = 'pnl';
  const REPORTS = [
    { id: 'pnl', label: '1. الأرباح والخسائر' },
    { id: 'cycles', label: '2. أداء الدورات الفني' },
    { id: 'partners', label: '3. الشركاء والملكية' },
    { id: 'sales', label: '4. المبيعات' },
    { id: 'purchases', label: '5. المشتريات' },
    { id: 'expenses', label: '6. المصروفات' },
    { id: 'stock', label: '7. جرد وتقييم المخزون' },
    { id: 'customers', label: '8. مديونيات العملاء' },
    { id: 'suppliers', label: '9. مستحقات الموردين' },
    { id: 'cash', label: '10. السيولة والشيكات' },
    { id: 'energy', label: '11. الكهرباء والمولد' },
    { id: 'maintenance', label: '12. صيانة المعدات' },
    { id: 'trial_balance', label: '13. ميزان المراجعة' },
    { id: 'scheduled', label: '14. التقارير المجدولة' }
  ];

  UI.renderReports = (container) => {
    const st = Store.getState();
    const t = Fin.getTotalsByPeriod(st, 'all');
    let title = '', headers = [], rows = [];

    if (activeReport === 'scheduled') {
      container.innerHTML = `
        <div class="erp-card flex flex-wrap gap-1.5 no-print">${REPORTS.map(r => `<button onclick="Mar3yUI.setReportTab('${r.id}')" class="btn btn-sm ${activeReport===r.id?'btn-primary':'btn-secondary'}">${r.label}</button>`).join('')}</div>
        <div class="erp-card space-y-3">
          <h3 class="font-bold text-sm">التقارير المجدولة (يومي / أسبوعي / شهري)</h3>
          <p class="text-xs" style="color:var(--text-muted);">اضغط "توليد وتصدير الآن" لتشغيل أي تقرير مجدول وتحديث تاريخ آخر تشغيل. (الإرسال التلقائي عبر البريد/واتساب يتطلب خادم Cron خارجي.)</p>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
            ${(st.scheduledReports || []).map(sr => `
              <div class="p-4 rounded-xl border space-y-2" style="border-color:var(--border-subtle);background:var(--bg-subtle);">
                <div class="flex justify-between"><span class="badge badge-info">${U.esc(sr.frequency)}</span><span class="text-[11px] num" style="color:var(--text-muted);">${sr.lastRun || 'لم يُشغّل بعد'}</span></div>
                <div class="font-bold text-xs">${U.esc(sr.name)}</div>
                <button onclick="Mar3yUI.runScheduledReport('${sr.id}')" class="btn btn-primary btn-sm w-full">توليد وعرض التقرير</button>
              </div>`).join('')}
          </div>
        </div>`;
      return;
    }

    if (activeReport === 'pnl') {
      title = 'تقرير الأرباح والخسائر التشغيلي العام';
      headers = ['البند', 'القيمة (EGP)'];
      rows = [
        ['إجمالي المبيعات', U.fmtNum(t.totalSales)],
        ['الإيرادات الأخرى', U.fmtNum(t.totalOtherRevenues)],
        ['إجمالي المشتريات', U.fmtNum(t.totalPurchases)],
        ['المصروفات التشغيلية والعمالة', U.fmtNum(t.totalExpenses)],
        ['صافي النتيجة التشغيلية التقديرية', U.fmtNum(t.estOperationalResult)],
        ['المصاريف التأسيسية والمعدات (منفصلة)', U.fmtNum(t.capexExpenses)]
      ];
    } else if (activeReport === 'cycles') {
      title = 'تقرير أداء الدورات الفني والمالي';
      headers = ['الدورة', 'السلالة', 'المسكن', 'الحي', 'النافق %', 'العلف كجم', 'الوزن جم', 'FCR اقتصادي', 'EPEF', 'تكلفة الكيلو', 'النتيجة التقديرية'];
      rows = st.cycles.map(c => { const s = Prod.getCycleStats(st, c); return [c.name, c.breed, c.initialCount, s.alive, s.mortPct + '%', s.feedKg, s.avgWeightG, s.economicFCR, s.epef, U.fmtNum(s.costPerKg), U.fmtNum(s.estimatedOperationalResult)]; });
    } else if (activeReport === 'partners') {
      title = 'تقرير الشركاء (ملكية / أرباح / رأس مال / قروض / جاري)';
      headers = ['الشريك', 'الملكية %', 'الأرباح %', 'رأس المال', 'دفع مباشر', 'قروض قائمة', 'تأمين مسترد', 'مسحوبات', 'الرصيد الجاري'];
      rows = st.partners.map(p => { const sm = Prt.getPartnerSummary(st, p.id); return [p.name, sm.ownershipPct + '%', sm.profitSharePct + '%', U.fmtNum(sm.totalCapitalContributed), U.fmtNum(sm.directPayments), U.fmtNum(sm.netLoansPayable), U.fmtNum(sm.refundableDeposits), U.fmtNum(sm.withdrawals), U.fmtNum(sm.currentAccountBalance)]; });
    } else if (activeReport === 'sales') {
      title = 'تقرير المبيعات النشطة';
      headers = ['الرقم', 'التاريخ', 'العميل', 'النوع', 'العدد', 'الوزن كجم', 'السعر', 'الإجمالي', 'المحصل', 'المتبقي'];
      rows = st.sales.filter(x => !x.voided).map(s => [s.id, s.date, st.customers.find(c => c.id === s.customerId)?.name || '-', s.saleType, s.birdsCount || 0, s.weightKg, s.unitPrice, U.fmtNum(s.total), U.fmtNum(s.paid), U.fmtNum(s.remaining)]);
    } else if (activeReport === 'purchases') {
      title = 'تقرير المشتريات النشطة';
      headers = ['الرقم', 'التاريخ', 'المورد', 'النوع', 'الكمية', 'سعر الوحدة', 'الإجمالي', 'المدفوع', 'المتبقي', 'الدفع'];
      rows = st.purchases.filter(x => !x.voided).map(p => [p.id, p.date, st.suppliers.find(s => s.id === p.supplierId)?.name || '-', p.category, p.qty, p.unitPrice, U.fmtNum(p.total), U.fmtNum(p.paid), U.fmtNum(p.remaining), p.paymentMethod]);
    } else if (activeReport === 'expenses') {
      title = 'تقرير المصروفات النشطة';
      headers = ['التاريخ', 'التصنيف', 'النوع', 'البيان', 'المبلغ', 'طريقة الدفع'];
      rows = st.expenses.filter(x => !x.voided).map(e => [e.date, e.category, e.isCapex ? 'تأسيسي' : 'تشغيلي', e.description, U.fmtNum(e.amount), e.paymentMethod]);
    } else if (activeReport === 'stock') {
      title = 'تقرير جرد وتقييم المخازن بالمتوسط المرجح';
      headers = ['الكود', 'الصنف', 'التصنيف', 'الكمية', 'الوحدة', 'المتوسط المرجح', 'القيمة الإجمالية', 'الحد الأدنى', 'الصلاحية'];
      rows = st.items.map(i => [i.code, i.name, i.category, i.qty, i.unit, U.fmtNum(i.unitCost), U.fmtNum(i.qty * i.unitCost), i.minQty, i.expiryDate || '-']);
    } else if (activeReport === 'customers') {
      title = 'تقرير أرصدة العملاء';
      headers = ['الكود', 'العميل', 'الهاتف', 'إجمالي المبيعات', 'الرصيد المتبقي'];
      rows = st.customers.map(c => [c.code, c.name, c.phone || '-', U.fmtNum(st.sales.filter(s => !s.voided && s.customerId === c.id).reduce((sum, x) => sum + x.total, 0)), U.fmtNum(Fin.getCustomerBalance(st, c.id))]);
    } else if (activeReport === 'suppliers') {
      title = 'تقرير أرصدة الموردين';
      headers = ['الكود', 'المورد', 'الهاتف', 'إجمالي التوريدات', 'الرصيد المتبقي'];
      rows = st.suppliers.map(s => [s.code, s.name, s.phone || '-', U.fmtNum(st.purchases.filter(p => !p.voided && p.supplierId === s.id).reduce((sum, x) => sum + x.total, 0)), U.fmtNum(Fin.getSupplierBalance(st, s.id))]);
    } else if (activeReport === 'cash') {
      title = 'تقرير السيولة بالخزنة والبنوك والشيكات';
      const ch = Fin.getPendingChequesTotal(st);
      headers = ['الحساب', 'الرصيد (EGP)'];
      rows = [...st.treasuries.map(tr => [`خزنة: ${tr.name}`, U.fmtNum(Fin.getTreasuryBalance(st, tr.id))]), ...st.banks.map(b => [`بنك: ${b.bankName} (${b.accountName})`, U.fmtNum(Fin.getBankBalance(st, b.id))]), ['شيكات واردة معلقة', U.fmtNum(ch.inPending)], ['شيكات صادرة معلقة', U.fmtNum(ch.outPending)]];
    } else if (activeReport === 'energy') {
      title = 'تقرير الكهرباء وتشغيل المولد والسولار';
      headers = ['التاريخ', 'استهلاك kWh', 'تكلفة الكهرباء', 'ساعات المولد', 'سولار (لتر)', 'تكلفة السولار', 'الإجمالي'];
      rows = (st.energyLogs || []).map(e => [e.date, e.kwhUsed, U.fmtNum(e.elecCost), e.genHours, e.dieselLiters, U.fmtNum(e.dieselCost), U.fmtNum(Number(e.elecCost) + Number(e.dieselCost))]);
    } else if (activeReport === 'maintenance') {
      title = 'تقرير صيانة المعدات';
      headers = ['التاريخ', 'المعدة', 'النوع', 'الحالة', 'المسؤول', 'التكلفة', 'ملاحظات'];
      rows = (st.maintenanceLogs || []).map(m => [m.date, m.equipmentName, m.type, m.status, m.assignedTo || '-', U.fmtNum(m.cost), m.notes || '-']);
    } else if (activeReport === 'trial_balance') {
      title = 'ميزان المراجعة الإداري';
      const stmt = Fin.buildManagementStatements(st);
      headers = ['الحساب', 'التصنيف', 'إجمالي مدين', 'إجمالي دائن', 'رصيد مدين', 'رصيد دائن'];
      rows = stmt.trialBalance.map(r => [r.account, r.accountType, U.fmtNum(r.debit), U.fmtNum(r.credit), U.fmtNum(r.debitBalance), U.fmtNum(r.creditBalance)]);
    }

    UI.__reportExport = { title, headers, rows };
    container.innerHTML = `
      <div class="erp-card flex flex-wrap gap-1.5 no-print">
        ${REPORTS.map(r => `<button onclick="Mar3yUI.setReportTab('${r.id}')" class="btn btn-sm ${activeReport===r.id?'btn-primary':'btn-secondary'}">${r.label}</button>`).join('')}
      </div>
      <div class="erp-card flex flex-wrap items-center justify-between gap-3">
        <h3 class="font-bold text-sm">${U.esc(title)}</h3>
        <div class="flex gap-2 no-print">
          <button onclick="Mar3yERP.Utils.exportCSV(Mar3yUI.__reportExport.title, Mar3yUI.__reportExport.headers, Mar3yUI.__reportExport.rows);Mar3yUI.showToast('تم تصدير التقرير بصيغة CSV');" class="btn btn-primary btn-sm"><i data-lucide="download" class="w-3.5 h-3.5"></i><span>تصدير Excel (CSV)</span></button>
          <button onclick="window.print()" class="btn btn-secondary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i><span>طباعة / PDF</span></button>
        </div>
      </div>
      <div class="erp-card-flush"><div class="erp-table-wrap"><table class="erp-table">
        <thead><tr>${headers.map(h => `<th>${U.esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${!rows.length ? `<tr><td colspan="${headers.length}" class="p-8 text-center" style="color:var(--text-muted);">لا توجد بيانات حالياً</td></tr>` : rows.map(r => `<tr>${r.map((cell, i) => `<td class="${i===0?'font-semibold':'num'}">${U.esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div></div>`;
  };

  UI.setReportTab = (id) => { activeReport = id; UI.renderCurrentSection(); };
  UI.runScheduledReport = (schId) => {
    const st = Store.getState();
    const sr = (st.scheduledReports || []).find(x => x.id === schId);
    if (!sr) return;
    sr.lastRun = U.nowReadable();
    activeReport = sr.reportType || 'cycles';
    Store.commit('report:run', { silentCloud: true });
    UI.showToast(`تم توليد "${sr.name}" بنجاح`);
  };
})(window);
