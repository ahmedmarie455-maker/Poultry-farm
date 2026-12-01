(function (root) {
  'use strict';
  const ERP = root.Mar3yERP;
  const U = ERP.Utils;
  const Schema = ERP.Schema;
  const Store = ERP.Store;
  const Alerts = ERP.Alerts;
  const UI = (root.Mar3yUI = root.Mar3yUI || {});

  let currentSection = 'dashboard';
  let deferredInstallPrompt = null;

  root.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const btn = document.getElementById('install-pwa-btn');
    if (btn) btn.classList.remove('hidden');
  });

  UI.triggerInstallPWA = () => {
    if (!deferredInstallPrompt) return UI.showToast('افتح التطبيق في Chrome واختر "تثبيت التطبيق" أو "إضافة للشاشة الرئيسية".', 'info');
    deferredInstallPrompt.prompt();
    deferredInstallPrompt.userChoice.then(() => { deferredInstallPrompt = null; });
  };

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    root.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then(r => r.update()).catch(() => {});
    });
  }

  UI.can = (perm) => {
    const u = Store.getUser();
    if (!u) return false;
    if (u.role === 'مدير البرنامج') return true;
    return !!u.permissions?.[perm];
  };

  UI.isWorkerMode = () => !!Store.getUser()?.permissions?.workerMode;

  UI.requireManagerPin = (actionLabel = 'هذا الإجراء') => {
    if (!UI.can('void') && !UI.can('delete') && Store.getUser()?.role !== 'مدير البرنامج') {
      UI.showToast('ليس لديك صلاحية تنفيذ ' + actionLabel, 'error');
      return false;
    }
    const pin = prompt(`أدخل رمز المدير السري (PIN) لتأكيد ${actionLabel}:`, '');
    if (pin === null) return false;
    const st = Store.getState();
    const ok = U.verifySecret(pin, st.settings.managerPinHash || st.settings.managerPin || '1234');
    if (!ok) { UI.showToast('رمز المدير غير صحيح', 'error'); return false; }
    return true;
  };

  UI.applyTheme = () => {
    const st = Store.getState();
    if (!st) return;
    const s = st.settings;
    document.documentElement.classList.toggle('dark', !!s.darkMode);
    document.documentElement.setAttribute('data-theme', s.theme || 'forest');
    document.documentElement.setAttribute('data-accent', s.accent || 'emerald');
    document.documentElement.setAttribute('data-density', s.density || 'comfortable');
    const ic = document.getElementById('theme-icon');
    if (ic) ic.setAttribute('data-lucide', s.darkMode ? 'sun' : 'moon');
    if (root.lucide) root.lucide.createIcons();
  };

  UI.toggleDarkMode = () => {
    const st = Store.getState();
    st.settings.darkMode = !st.settings.darkMode;
    UI.applyTheme();
    Store.commit('ui:theme', { silentCloud: true });
  };

  UI.toggleSidebar = (show) => {
    document.getElementById('sidebar').classList.toggle('translate-x-full', !show);
    document.getElementById('sidebar-backdrop').classList.toggle('hidden', !show);
  };

  UI.toggleSidebarCollapse = () => {
    document.getElementById('sidebar').classList.toggle('collapsed');
  };

  UI.switchShed = (shedId) => {
    const st = Store.getState();
    st.activeShedId = shedId;
    Store.commit('ui:shed_changed', { silentCloud: true });
  };

  function populateShedSwitcher() {
    const st = Store.getState();
    const sel = document.getElementById('shed-switcher');
    if (!sel || !st) return;
    sel.innerHTML = `<option value="ALL">جميع العنابر (${(st.sheds || []).length})</option>` +
      (st.sheds || []).map(sh => `<option value="${sh.id}" ${st.activeShedId === sh.id ? 'selected' : ''}>${U.esc(sh.name)}</option>`).join('');
  }

  UI.buildSidebar = () => {
    const st = Store.getState();
    const user = Store.getUser();
    if (!st || !user) return;
    const nav = document.getElementById('sidebar-nav');
    const allowed = user.permissions?.sections || [];
    const favs = (st.settings?.favorites || []).filter(id => allowed.includes(id));

    let html = '';
    if (favs.length && !UI.isWorkerMode()) {
      html += `<div class="pt-2 pb-1 px-2 text-[10.5px] font-bold uppercase sb-hide" style="color:var(--sidebar-muted);">المفضلة المثبتة</div>`;
      favs.forEach(fid => {
        const s = Schema.ALL_SECTIONS.find(x => x.id === fid);
        if (!s) return;
        html += `<button onclick="Mar3yUI.navigate('${s.id}')" data-nav="${s.id}" title="${U.esc(s.label)}" class="sb-item ${s.id === currentSection ? 'active' : ''}">
          <i data-lucide="${s.icon}" class="w-4 h-4 flex-shrink-0"></i><span class="truncate sb-hide">${U.esc(s.label)}</span>
        </button>`;
      });
    }

    const groups = [...new Set(Schema.ALL_SECTIONS.map(s => s.group))];
    groups.forEach(g => {
      const items = Schema.ALL_SECTIONS.filter(s => s.group === g && allowed.includes(s.id));
      if (!items.length) return;
      html += `<div class="pt-3 pb-1 px-2 text-[10.5px] font-bold sb-hide" style="color:var(--sidebar-muted);">${U.esc(g)}</div>`;
      items.forEach(s => {
        html += `<button onclick="Mar3yUI.navigate('${s.id}')" data-nav="${s.id}" title="${U.esc(s.label)}" class="sb-item ${s.id === currentSection ? 'active' : ''}">
          <i data-lucide="${s.icon}" class="w-4 h-4 flex-shrink-0"></i><span class="truncate sb-hide">${U.esc(s.label)}</span>
        </button>`;
      });
    });
    nav.innerHTML = html;

    // Mobile Bottom Nav tailored for Worker Mode vs Full ERP
    const bnav = document.getElementById('bottom-nav');
    const mobileTabs = UI.isWorkerMode()
      ? [
          { id: 'checklist', label: 'المهام', icon: 'check-square' },
          { id: 'cycles', label: 'اليومية', icon: 'bird' },
          { id: 'environment', label: 'البيئة', icon: 'thermometer' },
          { id: 'equipment', label: 'الأعطال', icon: 'wrench' }
        ]
      : [
          { id: 'dashboard', label: 'الرئيسية', icon: 'layout-dashboard' },
          { id: 'cycles', label: 'الدورات', icon: 'bird' },
          { id: 'partners', label: 'الشراكة', icon: 'handshake' },
          { id: 'purchases', label: 'المشتريات', icon: 'shopping-bag' }
        ];
    bnav.innerHTML = mobileTabs.map(t => `<button onclick="Mar3yUI.navigate('${t.id}')" class="flex flex-col items-center py-1 rounded-lg ${currentSection === t.id ? 'text-emerald-600 font-bold' : ''}" style="${currentSection === t.id ? '' : 'color:var(--text-secondary);'}"><i data-lucide="${t.icon}" class="w-4 h-4 mb-0.5"></i><span>${t.label}</span></button>`).join('') +
      `<button onclick="Mar3yUI.toggleSidebar(true)" class="flex flex-col items-center py-1 rounded-lg" style="color:var(--text-secondary);"><i data-lucide="menu" class="w-4 h-4 mb-0.5"></i><span>المزيد</span></button>`;

    populateShedSwitcher();
    if (root.lucide) root.lucide.createIcons();
  };

  UI.toggleCurrentFavorite = () => {
    const st = Store.getState();
    st.settings.favorites = st.settings.favorites || [];
    const idx = st.settings.favorites.indexOf(currentSection);
    if (idx >= 0) st.settings.favorites.splice(idx, 1);
    else st.settings.favorites.push(currentSection);
    Store.commit('ui:favorites', { silentCloud: true });
    UI.buildSidebar();
    UI.showToast(idx >= 0 ? 'تمت إزالة القسم من المفضلة' : 'تم تثبيت القسم في المفضلة', 'info');
  };

  UI.updateNotificationsUI = () => {
    const st = Store.getState();
    const u = Store.getUser();
    if (!st || !u) return;
    const all = Alerts.evaluateAlerts(st);
    const visible = u.permissions?.viewFinancials || u.role === 'مدير البرنامج'
      ? all
      : all.filter(a => !['المالية', 'السيولة'].includes(a.category));
    const open = visible.filter(a => a.status === 'open');

    const badge = document.getElementById('notif-badge');
    const lbl = document.getElementById('notif-count-label');
    const list = document.getElementById('notif-list');
    if (lbl) lbl.textContent = open.length;
    if (badge) { badge.textContent = open.length; badge.classList.toggle('hidden', open.length === 0); }
    if (list) {
      list.innerHTML = !visible.length
        ? '<div class="p-6 text-center" style="color:var(--text-muted);">لا توجد تنبيهات نشطة حالياً</div>'
        : visible.slice(0, 15).map(a => {
            const bCls = a.severity === 'critical' ? 'badge-danger' : (a.severity === 'warning' ? 'badge-warn' : 'badge-info');
            return `<div class="p-3 hover:bg-black/5 dark:hover:bg-white/5 ${a.status !== 'open' ? 'opacity-60' : ''}">
              <div class="flex items-center justify-between gap-2">
                <span class="badge ${bCls}">${a.severity === 'critical' ? 'حرج' : (a.severity === 'warning' ? 'تحذير' : 'معلومة')} • ${U.esc(a.category)}</span>
                <div class="flex gap-1">
                  ${a.status === 'open' ? `<button onclick="Mar3yUI.setAlertStatus('${a.id}','resolved')" class="text-[10px] underline" style="color:var(--brand-accent);">تم الحل</button>` : `<span class="text-[10px]">✓ ${a.status}</span>`}
                </div>
              </div>
              <button onclick="Mar3yUI.toggleNotifications();Mar3yUI.navigate('${a.targetSection}')" class="block w-full text-right mt-1">
                <div class="font-bold">${U.esc(a.title)}</div>
                <div class="text-[11px] mt-0.5" style="color:var(--text-muted);">${U.esc(a.reason)}</div>
              </button>
            </div>`;
          }).join('');
    }
  };

  UI.setAlertStatus = (alertId, status) => {
    const st = Store.getState();
    st.alertStates = st.alertStates || {};
    st.alertStates[alertId] = { status, at: U.nowReadable(), by: Store.getUser()?.name || 'User' };
    Store.commit('alerts:updated', { silentCloud: true });
  };

  UI.toggleNotifications = () => document.getElementById('notif-dropdown').classList.toggle('hidden');

  UI.handleGlobalSearch = (q) => {
    const box = document.getElementById('global-search-results');
    const term = (q || '').trim().toLowerCase();
    if (!term) return box.classList.add('hidden');
    const st = Store.getState();
    const canFin = UI.can('viewFinancials');
    const res = [];
    (st.cycles || []).filter(c => c.name.toLowerCase().includes(term)).forEach(c => res.push({ label: `دورة: ${c.name}`, sec: 'cycles' }));
    (st.items || []).filter(i => i.name.toLowerCase().includes(term) || (i.code || '').toLowerCase().includes(term)).forEach(i => res.push({ label: `صنف مخزون: ${i.name}`, sec: 'warehouses' }));
    (st.equipment || []).filter(e => e.name.toLowerCase().includes(term)).forEach(e => res.push({ label: `معدة: ${e.name}`, sec: 'equipment' }));
    if (canFin) {
      (st.partners || []).filter(p => p.name.toLowerCase().includes(term)).forEach(p => res.push({ label: `شريك: ${p.name}`, sec: 'partners' }));
      (st.suppliers || []).filter(s => s.name.toLowerCase().includes(term)).forEach(s => res.push({ label: `مورد: ${s.name}`, sec: 'suppliers' }));
      (st.customers || []).filter(c => c.name.toLowerCase().includes(term)).forEach(c => res.push({ label: `عميل: ${c.name}`, sec: 'customers' }));
      (st.employees || []).filter(e => e.name.toLowerCase().includes(term)).forEach(e => res.push({ label: `موظف: ${e.name}`, sec: 'hr' }));
      (st.purchases || []).filter(p => p.id.toLowerCase().includes(term)).forEach(p => res.push({ label: `فاتورة شراء: ${p.id}`, sec: 'purchases' }));
      (st.sales || []).filter(s => s.id.toLowerCase().includes(term)).forEach(s => res.push({ label: `فاتورة بيع: ${s.id}`, sec: 'sales' }));
    }
    box.innerHTML = !res.length
      ? '<div class="p-3 text-center" style="color:var(--text-muted);">لا توجد نتائج مطابقة</div>'
      : res.slice(0, 10).map(r => `<button onclick="document.getElementById('global-search').value='';document.getElementById('global-search-results').classList.add('hidden');Mar3yUI.navigate('${r.sec}')" class="w-full p-2.5 text-right hover:bg-black/5 dark:hover:bg-white/5 border-b font-semibold" style="border-color:var(--border-subtle);">${U.esc(r.label)}</button>`).join('');
    box.classList.remove('hidden');
  };

  // Command Palette (Ctrl+K)
  UI.openCommandPalette = () => {
    document.getElementById('cmdk-overlay').classList.remove('hidden');
    const inp = document.getElementById('cmdk-input');
    inp.value = '';
    UI.renderCommandList('');
    setTimeout(() => inp.focus(), 30);
  };
  UI.closeCommandPalette = () => document.getElementById('cmdk-overlay').classList.add('hidden');

  UI.renderCommandList = (q) => {
    const term = (q || '').trim().toLowerCase();
    const u = Store.getUser();
    const allowed = u?.permissions?.sections || [];
    const actions = [];
    if (UI.can('add')) {
      actions.push({ label: '+ تسجيل يومية عنبر (نافق / علف / وزن)', icon: 'bird', run: "Mar3yUI.closeCommandPalette();Mar3yUI.openDailyLogModal()" });
      actions.push({ label: '+ تسجيل عينة أوزان وتجانس', icon: 'scale', run: "Mar3yUI.closeCommandPalette();Mar3yUI.openWeightSampleModal()" });
      actions.push({ label: '+ قراءة بيئية (حرارة / رطوبة / أمونيا)', icon: 'thermometer', run: "Mar3yUI.closeCommandPalette();Mar3yUI.openEnvLogModal()" });
    }
    if (UI.can('add') && UI.can('viewFinancials')) {
      actions.push({ label: '+ فاتورة شراء جديدة', icon: 'shopping-bag', run: "Mar3yUI.closeCommandPalette();Mar3yUI.openPurchaseModal()" });
      actions.push({ label: '+ فاتورة بيع / نقلة لحم', icon: 'receipt', run: "Mar3yUI.closeCommandPalette();Mar3yUI.openSaleModal()" });
      actions.push({ label: '+ تسجيل مصروف جديد', icon: 'trending-down', run: "Mar3yUI.closeCommandPalette();Mar3yUI.openExpenseModal()" });
      actions.push({ label: '+ حركة شريك (رأس مال / قرض / مسحوبات)', icon: 'handshake', run: "Mar3yUI.closeCommandPalette();Mar3yUI.openPartnerTxModal()" });
      actions.push({ label: '+ بدء دورة فراخ جديدة', icon: 'plus-circle', run: "Mar3yUI.closeCommandPalette();Mar3yUI.openCycleModal()" });
    }
    Schema.ALL_SECTIONS.filter(s => allowed.includes(s.id)).forEach(s => {
      actions.push({ label: `فتح قسم: ${s.label}`, icon: s.icon, run: `Mar3yUI.closeCommandPalette();Mar3yUI.navigate('${s.id}')` });
    });

    const filtered = actions.filter(a => !term || a.label.toLowerCase().includes(term)).slice(0, 14);
    document.getElementById('cmdk-list').innerHTML = !filtered.length
      ? '<div class="p-4 text-center" style="color:var(--text-muted);">لا توجد أوامر مطابقة</div>'
      : filtered.map(a => `<button onclick="${a.run}" class="w-full px-4 py-2.5 text-right flex items-center gap-2.5 hover:bg-black/5 dark:hover:bg-white/5 font-semibold"><i data-lucide="${a.icon}" class="w-4 h-4" style="color:var(--brand-accent);"></i><span>${U.esc(a.label)}</span></button>`).join('');
    if (root.lucide) root.lucide.createIcons();
  };

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (Store.getUser()) UI.openCommandPalette();
    } else if (e.key === 'Escape') {
      UI.closeCommandPalette();
      UI.closeDrawer();
    }
  });

  UI.openQuickAddMenu = () => {
    const canFin = UI.can('viewFinancials');
    UI.openModal('إجراء سريع', `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      <button onclick="Mar3yUI.closeModal(true);Mar3yUI.openDailyLogModal()" class="btn btn-primary justify-between py-3"><span>يومية عنبر (نافق/علف/وزن)</span><i data-lucide="bird" class="w-4 h-4"></i></button>
      <button onclick="Mar3yUI.closeModal(true);Mar3yUI.openWeightSampleModal()" class="btn btn-secondary justify-between py-3"><span>عينة أوزان وتجانس</span><i data-lucide="scale" class="w-4 h-4"></i></button>
      <button onclick="Mar3yUI.closeModal(true);Mar3yUI.openEnvLogModal()" class="btn btn-secondary justify-between py-3"><span>قراءة بيئة وتهوية</span><i data-lucide="thermometer" class="w-4 h-4"></i></button>
      <button onclick="Mar3yUI.closeModal(true);Mar3yUI.openMaintenanceModal()" class="btn btn-secondary justify-between py-3"><span>بلاغ عطل / صيانة معدة</span><i data-lucide="wrench" class="w-4 h-4"></i></button>
      ${canFin ? `
        <button onclick="Mar3yUI.closeModal(true);Mar3yUI.openPurchaseModal()" class="btn btn-secondary justify-between py-3"><span>فاتورة شراء جديدة</span><i data-lucide="shopping-bag" class="w-4 h-4"></i></button>
        <button onclick="Mar3yUI.closeModal(true);Mar3yUI.openSaleModal()" class="btn btn-secondary justify-between py-3"><span>فاتورة بيع / نقلة لحم</span><i data-lucide="receipt" class="w-4 h-4"></i></button>
        <button onclick="Mar3yUI.closeModal(true);Mar3yUI.openExpenseModal()" class="btn btn-secondary justify-between py-3"><span>تسجيل مصروف</span><i data-lucide="trending-down" class="w-4 h-4"></i></button>
        <button onclick="Mar3yUI.closeModal(true);Mar3yUI.openPartnerTxModal()" class="btn btn-secondary justify-between py-3"><span>حركة شريك</span><i data-lucide="handshake" class="w-4 h-4"></i></button>
      ` : ''}
    </div>`, 'max-w-xl');
  };

  UI.navigate = (secId) => {
    const u = Store.getUser();
    if (!u) return;
    if (!(u.permissions?.sections || []).includes(secId)) {
      return UI.showToast('ليس لديك صلاحية الوصول إلى هذا القسم.', 'warning');
    }
    currentSection = secId;
    const sObj = Schema.ALL_SECTIONS.find(s => s.id === secId) || Schema.ALL_SECTIONS[0];
    document.getElementById('page-title').textContent = sObj.label;
    document.getElementById('page-breadcrumb').textContent = `${sObj.group} / ${sObj.label}`;
    UI.toggleSidebar(false);
    UI.buildSidebar();
    UI.renderCurrentSection();
  };

  UI.renderCurrentSection = () => {
    const c = document.getElementById('app-content');
    if (!c || !Store.getUser()) return;
    UI.destroyCharts();
    const map = {
      dashboard: UI.renderDashboard,
      checklist: UI.renderChecklist,
      cycles: UI.renderCycles,
      weights: UI.renderWeights,
      forecast: UI.renderForecast,
      benchmark: UI.renderBenchmark,
      environment: UI.renderEnvironment,
      equipment: UI.renderEquipment,
      energy: UI.renderEnergy,
      biosecurity: UI.renderBiosecurity,
      warehouses: UI.renderWarehouses,
      purchases: UI.renderPurchases,
      suppliers: (el) => UI.renderParties(el, 'supplier'),
      sales: UI.renderSales,
      customers: (el) => UI.renderParties(el, 'customer'),
      expenses: UI.renderExpenses,
      revenues: UI.renderRevenues,
      treasury: UI.renderTreasury,
      banks: UI.renderBanks,
      cheques: UI.renderCheques,
      recurring: UI.renderRecurring,
      partners: UI.renderPartners,
      fin_intel: UI.renderFinancialIntel,
      statements: UI.renderStatements,
      hr: UI.renderHR,
      ai_assistant: UI.renderAIAssistant,
      reports: UI.renderReports,
      users: UI.renderUsers,
      settings: UI.renderSettings
    };
    (map[currentSection] || UI.renderDashboard)(c);
    UI.updateNotificationsUI();
    if (root.lucide) root.lucide.createIcons();
  };

  // Global Reactive Subscription: ANY store mutation refreshes current view + alerts + cloud status automatically!
  Store.subscribe((st, event) => {
    const b = document.getElementById('cloud-status-badge');
    if (b && st?.settings) {
      b.textContent = st.settings.cloudWebhookUrl ? (st.settings.lastCloudStatus || 'السحابة متصلة') : 'حفظ محلي مزدوج نشط';
    }
    if (event === 'cloud:status') return;
    if (Store.getUser()) {
      UI.renderCurrentSection();
    }
  });

  UI.logout = () => {
    Store.setUser(null);
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('bottom-nav').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
  };

  // Login Handler (NO plaintext passwords exposed in DOM!)
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!Store.getState()) await Store.init();
    const st = Store.getState();
    const username = document.getElementById('login-username').value.trim().toLowerCase();
    const password = document.getElementById('login-password').value;
    const found = (st.users || []).find(u => u.active && u.username.toLowerCase() === username && U.verifySecret(password, u.passwordHash || u.password));
    const errEl = document.getElementById('login-error');
    if (!found) {
      errEl.textContent = 'اسم المستخدم أو كلمة المرور غير صحيحة أو الحساب موقوف.';
      errEl.classList.remove('hidden');
      return;
    }
    errEl.classList.add('hidden');
    document.getElementById('login-password').value = '';
    Store.setUser(found);
    ERP.Transactions.addAudit(st, found, 'تسجيل دخول', `${found.name} (${found.role})`);
    Store.commit('auth:login', { silentCloud: true });

    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    document.getElementById('bottom-nav').classList.remove('hidden');
    document.getElementById('sidebar-farm-name').textContent = st.settings.farmName;
    document.getElementById('current-user-label').textContent = found.name;
    document.getElementById('current-user-role-badge').textContent = found.role;
    document.getElementById('topbar-quick-add').classList.toggle('hidden', !UI.can('add'));

    UI.applyTheme();
    const firstSec = found.permissions?.workerMode ? 'checklist' : (found.permissions?.sections?.[0] || 'dashboard');
    UI.navigate(firstSec);
  });

  // Boot Application
  Store.init().then(({ state, migrated, report }) => {
    document.getElementById('login-farm-name').textContent = state.settings.farmName;
    UI.applyTheme();
    if (migrated && report.length) {
      UI.showToast(`تمت ترقية بياناتك بنجاح إلى v3 (${report.length} تحسينات أمان وتكامل).`, 'info');
    }
    if (root.lucide) root.lucide.createIcons();
  });
})(window);
