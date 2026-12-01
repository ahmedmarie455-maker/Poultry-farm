(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});
  const Utils = ERP.Utils || (typeof require !== 'undefined' ? require('./utils.js') : null);

  const SCHEMA_VERSION = 3;

  // Broiler Reference Performance Curves (Cobb 500 & Ross 308 As-Hatched Industry Benchmarks)
  // Columns: [day, targetWeightG, dailyFeedGPerBird, cumFeedGPerBird, targetFCR]
  const BREED_CURVES = {
    'Cobb 500': [
      [0, 42, 0, 0, 0],
      [7, 195, 29, 165, 0.85],
      [14, 490, 62, 515, 1.05],
      [21, 960, 102, 1140, 1.19],
      [28, 1550, 145, 2040, 1.32],
      [32, 1920, 168, 2675, 1.39],
      [35, 2210, 182, 3210, 1.45],
      [38, 2500, 194, 3780, 1.51],
      [42, 2890, 206, 4590, 1.59]
    ],
    'Ross 308': [
      [0, 43, 0, 0, 0],
      [7, 190, 28, 160, 0.84],
      [14, 475, 60, 495, 1.04],
      [21, 935, 98, 1105, 1.18],
      [28, 1515, 140, 1980, 1.31],
      [32, 1880, 164, 2600, 1.38],
      [35, 2170, 179, 3130, 1.44],
      [38, 2465, 192, 3700, 1.50],
      [42, 2850, 205, 4510, 1.58]
    ],
    'Arbor Acres': [
      [0, 42, 0, 0, 0],
      [7, 188, 28, 158, 0.84],
      [14, 470, 59, 490, 1.04],
      [21, 920, 97, 1095, 1.19],
      [28, 1495, 138, 1955, 1.31],
      [35, 2145, 176, 3095, 1.44],
      [42, 2820, 202, 4460, 1.58]
    ]
  };

  const ALL_SECTIONS = [
    { id: 'dashboard', label: 'لوحة التحكم التنفيذية', icon: 'layout-dashboard', group: 'النظرة العامة' },
    { id: 'checklist', label: 'المهام اليومية الذكية', icon: 'check-square', group: 'النظرة العامة' },

    { id: 'cycles', label: 'الدورات والإنتاج اليومي', icon: 'bird', group: 'الإنتاج والذكاء التشغيلي' },
    { id: 'weights', label: 'عينات الوزن والتجانس', icon: 'scale', group: 'الإنتاج والذكاء التشغيلي' },
    { id: 'forecast', label: 'توقعات الإنتاج والعلف', icon: 'sparkles', group: 'الإنتاج والذكاء التشغيلي' },
    { id: 'benchmark', label: 'مقارنة الدورات (Benchmark)', icon: 'git-compare', group: 'الإنتاج والذكاء التشغيلي' },

    { id: 'environment', label: 'البيئة والمناخ والتهوية', icon: 'thermometer', group: 'تشغيل المزرعة والصيانة' },
    { id: 'equipment', label: 'المعدات والصيانة الوقائية', icon: 'wrench', group: 'تشغيل المزرعة والصيانة' },
    { id: 'energy', label: 'الكهرباء والمولد والسولار', icon: 'zap', group: 'تشغيل المزرعة والصيانة' },
    { id: 'biosecurity', label: 'الأمن الحيوي والتطهير', icon: 'shield-alert', group: 'تشغيل المزرعة والصيانة' },

    { id: 'warehouses', label: 'المخازن وتكلفة المتوسط المرجح', icon: 'warehouse', group: 'المخزون والمشتريات' },
    { id: 'purchases', label: 'المشتريات والتوريدات', icon: 'shopping-bag', group: 'المخزون والمشتريات' },
    { id: 'suppliers', label: 'الموردون والمديونيات', icon: 'truck', group: 'المخزون والمشتريات' },

    { id: 'sales', label: 'المبيعات ونقلات اللحم', icon: 'receipt', group: 'المالية والمحاسبة' },
    { id: 'customers', label: 'العملاء والتجار', icon: 'users', group: 'المالية والمحاسبة' },
    { id: 'expenses', label: 'المصروفات والتأسيسية', icon: 'trending-down', group: 'المالية والمحاسبة' },
    { id: 'revenues', label: 'الإيرادات الأخرى', icon: 'trending-up', group: 'المالية والمحاسبة' },
    { id: 'treasury', label: 'الخزنة والنقدية', icon: 'wallet', group: 'المالية والمحاسبة' },
    { id: 'banks', label: 'الحسابات البنكية والتحويلات', icon: 'landmark', group: 'المالية والمحاسبة' },
    { id: 'cheques', label: 'الشيكات والأوراق المالية', icon: 'file-check-2', group: 'المالية والمحاسبة' },
    { id: 'recurring', label: 'المعاملات المتكررة (إيجار/رواتب)', icon: 'repeat', group: 'المالية والمحاسبة' },

    { id: 'partners', label: 'الشراكة والملكية ودفتر الشركاء', icon: 'handshake', group: 'الشركاء والذكاء المالي' },
    { id: 'fin_intel', label: 'التدفق النقدي والتعادل والسيناريو', icon: 'line-chart', group: 'الشركاء والذكاء المالي' },
    { id: 'statements', label: 'القوائم المالية والقيود والأصول', icon: 'book-open', group: 'الشركاء والذكاء المالي' },

    { id: 'hr', label: 'الموظفون والرواتب والعمالة', icon: 'hard-hat', group: 'القوى العاملة' },

    { id: 'ai_assistant', label: 'المساعد الذكي وإدخال الصوت', icon: 'bot', group: 'التحليلات والتقارير' },
    { id: 'reports', label: 'استوديو التقارير والتصدير', icon: 'bar-chart-3', group: 'التحليلات والتقارير' },

    { id: 'users', label: 'المستخدمون والصلاحيات والاعتمادات', icon: 'shield-check', group: 'النظام والإعدادات' },
    { id: 'settings', label: 'الإعدادات والنسخ والاختبارات', icon: 'settings', group: 'النظام والإعدادات' }
  ];

  const WORKER_SECTIONS = ['checklist', 'cycles', 'weights', 'environment', 'equipment', 'biosecurity'];

  const ROLE_TEMPLATES = {
    'مدير البرنامج': {
      view: true, add: true, edit: true, delete: true, void: true, approve: true,
      viewFinancials: true, workerMode: false,
      sections: ALL_SECTIONS.map(s => s.id)
    },
    'المحاسب': {
      view: true, add: true, edit: true, delete: false, void: true, approve: false,
      viewFinancials: true, workerMode: false,
      sections: ['dashboard', 'cycles', 'benchmark', 'warehouses', 'purchases', 'sales', 'suppliers', 'customers', 'partners', 'expenses', 'revenues', 'treasury', 'banks', 'cheques', 'recurring', 'fin_intel', 'statements', 'hr', 'reports', 'ai_assistant']
    },
    'مشرف العنبر': {
      view: true, add: true, edit: true, delete: false, void: false, approve: false,
      viewFinancials: false, workerMode: false,
      sections: ['dashboard', 'checklist', 'cycles', 'weights', 'forecast', 'benchmark', 'environment', 'equipment', 'energy', 'biosecurity', 'warehouses', 'ai_assistant']
    },
    'عامل عنبر (Worker Mode)': {
      view: true, add: true, edit: false, delete: false, void: false, approve: false,
      viewFinancials: false, workerMode: true,
      sections: WORKER_SECTIONS
    },
    'شريك (مشاهدة فقط)': {
      view: true, add: false, edit: false, delete: false, void: false, approve: false,
      viewFinancials: true, workerMode: false,
      sections: ['dashboard', 'cycles', 'weights', 'forecast', 'benchmark', 'warehouses', 'sales', 'purchases', 'partners', 'fin_intel', 'statements', 'reports', 'ai_assistant']
    }
  };

  const DEFAULT_PREPLACEMENT_CHECKLIST = [
    'إزالة السبلة والفرشة القديمة بالكامل وتنظيف العنبر جافاً',
    'غسيل العنبر والبطاريات والخطوط والمعدات بالماء والمنظف',
    'تطهير شامل والتأكد من فترة الأمان الحيوي (Downtime ≥ 14 يوماً)',
    'فحص الشفاطات وخلايا التبريد والمولد وشبابيك الطوارئ',
    'تطهير خزانات وخطوط مياه الشرب واختبار النبل',
    'تشغيل التدفئة مسبقاً 24 ساعة وضبط الحرارة (32°C) والرطوبة (60%) قبل وصول الكتاكيت'
  ];

  const DEFAULT_ALERT_CONFIG = {
    dailyMortPctThreshold: 0.4,
    cumMortPctThreshold: 5.0,
    feedDaysLowThreshold: 4,
    weightDeviationPct: 10,
    lowTreasuryThreshold: 15000,
    overdueDaysThreshold: 7,
    tempMinC: 18,
    tempMaxC: 34,
    humidityMinPct: 45,
    humidityMaxPct: 75,
    ammoniaMaxPpm: 20,
    co2MaxPpm: 3000,
    uniformityTolerancePct: 10
  };

  const DEFAULT_WIDGETS = [
    { id: 'cycle_hero', label: 'ملخص الدورة النشطة', visible: true },
    { id: 'exec_kpis', label: 'بطاقات المؤشرات التنفيذية', visible: true },
    { id: 'needs_attention', label: 'مركز التنبيهات (يحتاج انتباه)', visible: true },
    { id: 'prod_charts', label: 'رسوم الأداء الإنتاجي (وزن/نافق/علف/FCR)', visible: true },
    { id: 'fin_charts', label: 'رسوم الموقف المالي والتدفق النقدي', visible: true },
    { id: 'today_tasks', label: 'مهام اليوم الذكية', visible: true },
    { id: 'recent_activity', label: 'آخر العمليات والتعديلات', visible: true }
  ];

  function createEmptyDatabase() {
    const adminHash = Utils.hashSecret('1234', 'adm_salt_v3');
    const pinHash = Utils.hashSecret('1234', 'pin_salt_v3');
    return {
      schemaVersion: SCHEMA_VERSION,
      settings: {
        farmName: 'Mar3y Poultry Farm',
        farmPhone: '',
        farmAddress: 'العامرية، الإسكندرية',
        currency: 'EGP',
        darkMode: false,
        theme: 'forest', // light | dark | forest | neutral
        accent: 'emerald',
        density: 'comfortable', // comfortable | compact
        managerPinHash: pinHash,
        allowNegativeStock: false,
        workerRequiresApproval: true,
        partnerAccountingPolicy: {
          directPaymentsTreatment: 'partner_payable', // partner_payable | additional_capital
          requireOwnershipSum100: true,
          allowUnallocatedOwnership: false
        },
        nextPurchaseNum: 1001,
        nextSaleNum: 2001,
        nextJournalNum: 1,
        cloudWebhookUrl: '',
        cloudAutoSync: false,
        lastCloudSync: '',
        lastCloudStatus: 'غير متصل',
        aiConfig: {
          provider: 'local_only', // local_only | openai_compatible | gemini_proxy
          endpointUrl: '',
          apiKey: '',
          modelName: ''
        },
        alertConfig: Utils.deepClone(DEFAULT_ALERT_CONFIG),
        dashboardWidgets: Utils.deepClone(DEFAULT_WIDGETS),
        favorites: ['dashboard', 'cycles', 'partners', 'purchases', 'fin_intel'],
        expenseCategories: [
          'إيجار المزرعة', 'كهرباء وتدفئة (غاز/سولار)', 'نشارة وفرشة',
          'أدوية وتحصينات', 'رواتب وعمالة', 'نقل وتحميل',
          'صيانة وتطهير', 'تجهيزات ومعدات تأسيسية', 'مصروفات أخرى'
        ],
        revenueCategories: ['بيع سبلة', 'بيع شكاير فارغة', 'إيرادات أخرى'],
        units: ['كيلو', 'طن', 'شيكارة', 'عبوة', 'لتر', 'كتكوت', 'قطعة']
      },
      farms: [
        { id: 'FARM-1', name: 'مزرعة العامرية الرئيسية', location: 'العامرية، الإسكندرية', active: true }
      ],
      sheds: [
        { id: 'SHED-1', farmId: 'FARM-1', name: 'عنبر 1 (نظام بطاريات H-Frame مغلق)', dimensions: '16m × 30m', capacity: 8000, system: 'closed_cages', active: true }
      ],
      activeFarmId: 'FARM-1',
      activeShedId: 'ALL',
      users: [
        { id: 'USR-1', name: 'المدير الرئيسي', username: 'admin', passwordHash: adminHash, role: 'مدير البرنامج', active: true, permissions: Utils.deepClone(ROLE_TEMPLATES['مدير البرنامج']) },
        { id: 'USR-2', name: 'المحاسب', username: 'accountant', passwordHash: Utils.hashSecret('1234', 'acc_salt_v3'), role: 'المحاسب', active: true, permissions: Utils.deepClone(ROLE_TEMPLATES['المحاسب']) },
        { id: 'USR-3', name: 'مشرف العنبر', username: 'supervisor', passwordHash: Utils.hashSecret('1234', 'sup_salt_v3'), role: 'مشرف العنبر', active: true, permissions: Utils.deepClone(ROLE_TEMPLATES['مشرف العنبر']) },
        { id: 'USR-4', name: 'عامل العنبر', username: 'worker', passwordHash: Utils.hashSecret('1234', 'wrk_salt_v3'), role: 'عامل عنبر (Worker Mode)', active: true, permissions: Utils.deepClone(ROLE_TEMPLATES['عامل عنبر (Worker Mode)']) },
        { id: 'USR-5', name: 'الشريك (مشاهدة)', username: 'partner', passwordHash: Utils.hashSecret('1234', 'prt_salt_v3'), role: 'شريك (مشاهدة فقط)', active: true, permissions: Utils.deepClone(ROLE_TEMPLATES['شريك (مشاهدة فقط)']) }
      ],
      cycles: [],
      weightSamples: [],
      partners: [],
      partnerTx: [],
      ownershipHistory: [],
      treasuries: [{ id: 'TR-1', name: 'الخزنة الرئيسية', openingBalance: 0, notes: 'الخزنة النقدية الرئيسية' }],
      treasuryTx: [],
      banks: [],
      bankTx: [],
      transfers: [],
      chequesIn: [],
      chequesOut: [],
      warehouses: [
        { id: 'WH-1', farmId: 'FARM-1', name: 'مخزن الأعلاف', type: 'أعلاف' },
        { id: 'WH-2', farmId: 'FARM-1', name: 'مخزن الأدوية والتحصينات', type: 'أدوية' },
        { id: 'WH-3', farmId: 'FARM-1', name: 'مخزن المطهرات والمستلزمات وقطع الغيار', type: 'مستلزمات' }
      ],
      items: [],
      stockTx: [],
      stockCounts: [],
      suppliers: [],
      customers: [],
      purchases: [],
      sales: [],
      expenses: [],
      revenues: [],
      recurringRules: [],
      employees: [],
      employeeLedger: [], // advances, bonuses, deductions, payroll runs with stable IDs
      attendance: [],
      dailyLabor: [],
      partyPayments: [],
      fixedAssets: [],
      envLogs: [],
      equipment: [],
      maintenanceLogs: [],
      energyLogs: [],
      biosecurityLogs: [],
      dailyTasks: [],
      pendingSubmissions: [], // Worker Mode pending manager approvals
      scenarios: [],
      alertStates: {}, // alertId -> { status: 'ack'|'resolved'|'dismissed', at, by }
      scheduledReports: [
        { id: 'SCH-1', name: 'ملخص الإنتاج اليومي للعنبر', frequency: 'يومي', reportType: 'cycles', active: true, lastRun: '' },
        { id: 'SCH-2', name: 'موقف السيولة والمخزون الأسبوعي', frequency: 'أسبوعي', reportType: 'cash', active: true, lastRun: '' },
        { id: 'SCH-3', name: 'تقرير الأرباح وحسابات الشركاء الشهري', frequency: 'شهري', reportType: 'partners', active: true, lastRun: '' }
      ],
      migrationHistory: [],
      auditLogs: []
    };
  }

  function createDemoDatabase() {
    const db = createEmptyDatabase();
    const today = Utils.todayISO();
    const start = Utils.addDaysISO(today, -20);
    const d5 = Utils.addDaysISO(start, 5);
    const d10 = Utils.addDaysISO(start, 10);
    const d14 = Utils.addDaysISO(start, 14);
    const d18 = Utils.addDaysISO(start, 18);

    db.treasuries = [{ id: 'TR-1', name: 'الخزنة الرئيسية', openingBalance: 35000, notes: 'خزنة المزرعة' }];
    db.banks = [{ id: 'BNK-1', bankName: 'البنك الأهلي المصري', accountName: 'حساب Mar3y Poultry Farm', accountNo: '1020304050', openingBalance: 120000 }];

    db.partners = [
      { id: 'PRT-1', name: 'أحمد مرعي (الشريك الإداري)', ownershipPct: 50, profitSharePct: 55, phone: '01000000001', notes: 'الإدارة الفنية والتشغيل اليومي' },
      { id: 'PRT-2', name: 'الشريك الممول', ownershipPct: 50, profitSharePct: 45, phone: '01000000002', notes: 'شريك ممول' }
    ];
    db.ownershipHistory = [
      {
        id: 'OWN-1', effectiveDate: start, partnerId: 'PRT-1',
        prevOwnershipPct: 0, newOwnershipPct: 50, prevProfitSharePct: 0, newProfitSharePct: 55,
        reason: 'اتفاق التأسيس الأولي للشراكة (50% ملكية، 55% أرباح مقابل الإدارة)', authorizedBy: 'المدير الرئيسي'
      },
      {
        id: 'OWN-2', effectiveDate: start, partnerId: 'PRT-2',
        prevOwnershipPct: 0, newOwnershipPct: 50, prevProfitSharePct: 0, newProfitSharePct: 45,
        reason: 'اتفاق التأسيس الأولي للشراكة (50% ملكية، 45% أرباح)', authorizedBy: 'المدير الرئيسي'
      }
    ];

    db.partnerTx = [
      { id: 'PTX-1', date: start, createdAt: start + 'T08:00:00Z', partnerId: 'PRT-1', txType: 'INITIAL_CAPITAL', amount: 150000, accountMethod: 'خزنة', accountId: 'TR-1', cycleId: 'CYC-1', notes: 'رأس مال تأسيسي', createdBy: 'المدير الرئيسي', voided: false },
      { id: 'PTX-2', date: start, createdAt: start + 'T08:05:00Z', partnerId: 'PRT-2', txType: 'INITIAL_CAPITAL', amount: 150000, accountMethod: 'بنك', accountId: 'BNK-1', cycleId: 'CYC-1', notes: 'رأس مال تأسيسي', createdBy: 'المدير الرئيسي', voided: false },
      { id: 'PTX-3', date: start, createdAt: start + 'T08:10:00Z', partnerId: 'PRT-2', txType: 'REFUNDABLE_DEPOSIT', amount: 50000, accountMethod: 'مباشر', accountId: '', cycleId: '', notes: 'تأمين إيجار المزرعة المسترد (منفصل عن الملكية ورأس المال)', createdBy: 'المدير الرئيسي', voided: false },
      { id: 'PTX-4', date: d10, createdAt: d10 + 'T10:00:00Z', partnerId: 'PRT-2', txType: 'PARTNER_LOAN', amount: 40000, accountMethod: 'بنك', accountId: 'BNK-1', cycleId: 'CYC-1', notes: 'قرض مؤقت لشراء علف (التزام وليس زيادة ملكية)', createdBy: 'المدير الرئيسي', voided: false }
    ];

    db.treasuryTx = [
      { id: 'TTX-1', date: start, createdAt: start + 'T08:00:00Z', treasuryId: 'TR-1', type: 'قبض', amount: 150000, party: 'أحمد مرعي (الشريك الإداري)', ref: 'PTX-1', refType: 'partnerTx', notes: 'رأس مال تأسيسي', voided: false },
      { id: 'TTX-2', date: d5, createdAt: d5 + 'T11:00:00Z', treasuryId: 'TR-1', type: 'صرف', amount: 8500, party: 'مورد الغاز والتدفئة', ref: 'EXP-1', refType: 'expense', notes: 'تدفئة وغاز الأسبوع الأول', voided: false }
    ];
    db.bankTx = [
      { id: 'BTX-1', date: start, createdAt: start + 'T08:05:00Z', bankId: 'BNK-1', type: 'إيداع', amount: 150000, party: 'الشريك الممول', ref: 'PTX-2', refType: 'partnerTx', notes: 'رأس مال تأسيسي', voided: false },
      { id: 'BTX-2', date: d10, createdAt: d10 + 'T10:00:00Z', bankId: 'BNK-1', type: 'إيداع', amount: 40000, party: 'الشريك الممول', ref: 'PTX-4', refType: 'partnerTx', notes: 'قرض شريك للمزرعة', voided: false },
      { id: 'BTX-3', date: start, createdAt: start + 'T09:00:00Z', bankId: 'BNK-1', type: 'سحب', amount: 160000, party: 'شركة الوادي للكتاكيت', ref: 'PUR-1001', refType: 'purchase', notes: 'شراء كتاكيت الدورة 1', voided: false },
      { id: 'BTX-4', date: start, createdAt: start + 'T09:30:00Z', bankId: 'BNK-1', type: 'سحب', amount: 90000, party: 'مصنع النيل للأعلاف', ref: 'PUR-1002', refType: 'purchase', notes: 'دفعة علف بادي ونامي', voided: false }
    ];

    db.suppliers = [
      { id: 'SUP-1', code: 'SUP-01', name: 'شركة الوادي للكتاكيت', phone: '01011223344', type: 'كتاكيت', openingBalance: 0, paymentTermsDays: 0 },
      { id: 'SUP-2', code: 'SUP-02', name: 'مصنع النيل للأعلاف', phone: '01022334455', type: 'أعلاف', openingBalance: 0, paymentTermsDays: 14 },
      { id: 'SUP-3', code: 'SUP-03', name: 'مكتب البيطار للأدوية والتحصينات', phone: '01033445566', type: 'أدوية', openingBalance: 0, paymentTermsDays: 7 }
    ];
    db.customers = [
      { id: 'CUS-1', code: 'CUS-01', name: 'تاجر دواجن العامرية', phone: '01211223344', address: 'العامرية، الإسكندرية', openingBalance: 0, creditLimit: 200000 }
    ];

    db.items = [
      { id: 'ITM-1', code: 'FD-23', name: 'علف بادي 23%', category: 'أعلاف', unit: 'كيلو', openingQty: 500, openingUnitCost: 22.0, qty: 500, unitCost: 22.0, minQty: 600, reorderPoint: 1000, warehouseId: 'WH-1', batchNo: 'B-2611A', expiryDate: '2027-05-01', supplierId: 'SUP-2' },
      { id: 'ITM-2', code: 'FD-21', name: 'علف نامي 21%', category: 'أعلاف', unit: 'كيلو', openingQty: 1000, openingUnitCost: 21.5, qty: 1000, unitCost: 21.5, minQty: 1000, reorderPoint: 1800, warehouseId: 'WH-1', batchNo: 'B-2611B', expiryDate: '2027-06-01', supplierId: 'SUP-2' },
      { id: 'ITM-3', code: 'MD-01', name: 'تحصين نيوكاسل + جمبورو', category: 'أدوية', unit: 'عبوة', openingQty: 12, openingUnitCost: 450, qty: 12, unitCost: 450, minQty: 4, reorderPoint: 6, warehouseId: 'WH-2', batchNo: 'V-991', expiryDate: '2027-04-01', supplierId: 'SUP-3' },
      { id: 'ITM-4', code: 'DS-01', name: 'مطهر فيركون / جلوتارالدهيد', category: 'مطهرات', unit: 'لتر', openingQty: 25, openingUnitCost: 180, qty: 25, unitCost: 180, minQty: 10, reorderPoint: 15, warehouseId: 'WH-3', batchNo: 'D-402', expiryDate: '2027-08-01', supplierId: 'SUP-3' }
    ];

    db.cycles = [
      {
        id: 'CYC-1', farmId: 'FARM-1', shedId: 'SHED-1',
        name: 'الدورة الأولى — عنبر البطاريات', breed: 'Cobb 500',
        startDate: start, targetEndDate: Utils.addDaysISO(start, 35), closedDate: '',
        initialCount: 5000, chickPrice: 32, allocatedRent: 12000,
        status: 'نشطة', locked: false, notes: 'عنبر مغلق بطاريات H-Frame — 16×30م',
        vaccines: [
          { id: 'VAC-1', day: 7, name: 'تحصين هيتشنر B1 + IB', done: true, doneDate: Utils.addDaysISO(start, 7) },
          { id: 'VAC-2', day: 14, name: 'تحصين جمبورو متوسط الضراوة', done: true, doneDate: Utils.addDaysISO(start, 14) },
          { id: 'VAC-3', day: 21, name: 'تحصين لاسوتا (نيوكاسل)', done: false, doneDate: '' }
        ],
        checklist: DEFAULT_PREPLACEMENT_CHECKLIST.map((title, i) => ({ id: 'CHK-' + i, title, done: true })),
        logs: [
          { id: 'LOG-1', date: Utils.addDaysISO(start, 1), createdAt: start + 'T18:00:00Z', mortality: 14, culling: 3, transfersIn: 0, transfersOut: 0, feedKg: 85, waterLiters: 175, avgWeightG: 56, tempC: 32.0, humidityPct: 60, feedItemId: 'ITM-1', medicine: 'فيتامينات استقبال + أملاح', notes: 'تسكين ممتاز وانتشار متجانس', voided: false },
          { id: 'LOG-2', date: d5, createdAt: d5 + 'T18:00:00Z', mortality: 11, culling: 2, transfersIn: 0, transfersOut: 0, feedKg: 145, waterLiters: 300, avgWeightG: 140, tempC: 30.0, humidityPct: 62, feedItemId: 'ITM-1', medicine: 'مضاد حيوي تنفسي وقائي', notes: 'استهلاك علف جيد', voided: false },
          { id: 'LOG-3', date: d10, createdAt: d10 + 'T18:00:00Z', mortality: 9, culling: 2, transfersIn: 0, transfersOut: 0, feedKg: 260, waterLiters: 540, avgWeightG: 315, tempC: 28.0, humidityPct: 63, feedItemId: 'ITM-1', medicine: 'منشط نمو وأحماض عضوية', notes: 'تحويل متوافق مع جدول Cobb', voided: false },
          { id: 'LOG-4', date: d14, createdAt: d14 + 'T18:00:00Z', mortality: 12, culling: 3, transfersIn: 0, transfersOut: 0, feedKg: 350, waterLiters: 720, avgWeightG: 485, tempC: 26.5, humidityPct: 64, feedItemId: 'ITM-1', medicine: 'تحصين جمبورو', notes: 'تجانس جيد', voided: false },
          { id: 'LOG-5', date: d18, createdAt: d18 + 'T18:00:00Z', mortality: 10, culling: 1, transfersIn: 0, transfersOut: 0, feedKg: 465, waterLiters: 960, avgWeightG: 760, tempC: 25.0, humidityPct: 62, feedItemId: 'ITM-2', medicine: 'مضاد سموم + غسيل كلوي', notes: 'بدء العلف النامي 21%', voided: false },
          { id: 'LOG-6', date: today, createdAt: today + 'T17:00:00Z', mortality: 8, culling: 1, transfersIn: 0, transfersOut: 0, feedKg: 510, waterLiters: 1050, avgWeightG: 910, tempC: 24.5, humidityPct: 60, feedItemId: 'ITM-2', medicine: '', notes: 'حالة القطيع مستقرة وممتازة', voided: false }
        ]
      }
    ];

    db.weightSamples = [
      { id: 'WS-1', cycleId: 'CYC-1', date: d14, ageDays: 14, shedId: 'SHED-1', tolerancePct: 10, weightsG: [460, 475, 490, 485, 510, 470, 495, 480, 465, 505, 490, 485, 455, 500, 490], notes: 'عينة الأسبوع الثاني من 3 أدوار بالبطارية' },
      { id: 'WS-2', cycleId: 'CYC-1', date: today, ageDays: 20, shedId: 'SHED-1', tolerancePct: 10, weightsG: [870, 910, 930, 895, 945, 900, 880, 920, 950, 905, 890, 915, 860, 940, 925], notes: 'عينة اليوم العشرين — تجانس مرتفع' }
    ];

    db.purchases = [
      { id: 'PUR-1001', date: start, createdAt: start + 'T09:00:00Z', dueDate: start, supplierId: 'SUP-1', cycleId: 'CYC-1', category: 'كتاكيت', itemId: '', qty: 5000, unitPrice: 32, total: 160000, paid: 160000, remaining: 0, paymentMethod: 'بنك', accountId: 'BNK-1', partnerId: '', receiptPhoto: '', notes: 'توريد 5000 كتكوت Cobb 500', voided: false },
      { id: 'PUR-1002', date: start, createdAt: start + 'T09:30:00Z', dueDate: Utils.addDaysISO(start, 14), supplierId: 'SUP-2', cycleId: 'CYC-1', category: 'أعلاف', itemId: 'ITM-1', qty: 3000, unitPrice: 22.8, total: 68400, paid: 50000, remaining: 18400, paymentMethod: 'بنك', accountId: 'BNK-1', partnerId: '', receiptPhoto: '', notes: '3 طن علف بادي 23%', voided: false },
      { id: 'PUR-1003', date: d10, createdAt: d10 + 'T11:00:00Z', dueDate: Utils.addDaysISO(d10, 14), supplierId: 'SUP-2', cycleId: 'CYC-1', category: 'أعلاف', itemId: 'ITM-2', qty: 4000, unitPrice: 21.9, total: 87600, paid: 40000, remaining: 47600, paymentMethod: 'بنك', accountId: 'BNK-1', partnerId: '', receiptPhoto: '', notes: '4 طن علف نامي 21%', voided: false }
    ];

    db.expenses = [
      { id: 'EXP-1', date: d5, createdAt: d5 + 'T11:00:00Z', cycleId: 'CYC-1', category: 'كهرباء وتدفئة (غاز/سولار)', description: 'أسطوانات غاز وتدفئة الأسبوع الأول', amount: 8500, isCapex: false, party: 'مورد الغاز والتدفئة', paymentMethod: 'خزنة', accountId: 'TR-1', partnerId: '', receiptPhoto: '', voided: false }
    ];

    db.employees = [
      { id: 'EMP-1', name: 'محمود عامل العنبر', job: 'رعاية وتشغيل يومي', phone: '01099887766', hireDate: start, salary: 6000, active: true, performanceNote: 'ملتزم بمواعيد التهوية والتسجيل' }
    ];
    db.employeeLedger = [
      { id: 'EML-1', date: d10, createdAt: d10 + 'T12:00:00Z', employeeId: 'EMP-1', type: 'ADVANCE', amount: 1000, accountMethod: 'خزنة', accountId: 'TR-1', settled: false, notes: 'سلفة منتصف الشهر', voided: false }
    ];
    db.treasuryTx.push({ id: 'TTX-3', date: d10, createdAt: d10 + 'T12:00:00Z', treasuryId: 'TR-1', type: 'صرف', amount: 1000, party: 'محمود عامل العنبر', ref: 'EML-1', refType: 'employeeLedger', notes: 'سلفة موظف', voided: false });

    db.fixedAssets = [
      { id: 'FA-1', farmId: 'FARM-1', shedId: 'SHED-1', name: 'خط بطاريات H-Frame مجلفن', category: 'معدات تربية', purchaseDate: start, cost: 280000, salvageValue: 30000, usefulLifeMonths: 84, status: 'نشط' },
      { id: 'FA-2', farmId: 'FARM-1', shedId: 'SHED-1', name: 'شفاطات نفقية 140×140 + خلايا تبريد', category: 'تهوية وتبريد', purchaseDate: start, cost: 95000, salvageValue: 10000, usefulLifeMonths: 60, status: 'نشط' }
    ];

    db.equipment = [
      { id: 'EQ-1', farmId: 'FARM-1', shedId: 'SHED-1', name: 'شفاط نفقي رئيسي #1', category: 'شفاطات', model: 'Munters-140', serialNo: 'FN-2026-01', purchaseDate: start, purchaseCost: 22000, warrantyUntil: '2027-11-01', usefulLifeYears: 7, location: 'نهاية العنبر الشرقي', status: 'يعمل', pmIntervalDays: 30, lastServiceDate: start, nextServiceDate: Utils.addDaysISO(start, 30) },
      { id: 'EQ-2', farmId: 'FARM-1', shedId: 'SHED-1', name: 'مولد كهرباء ديزل 45 KVA', category: 'مولدات', model: 'Perkins-45', serialNo: 'GN-2026-01', purchaseDate: start, purchaseCost: 145000, warrantyUntil: '2028-01-01', usefulLifeYears: 10, location: 'غرفة المولد', status: 'يعمل', pmIntervalDays: 15, lastServiceDate: start, nextServiceDate: Utils.addDaysISO(today, -2) }
    ];

    db.envLogs = [
      { id: 'ENV-1', cycleId: 'CYC-1', shedId: 'SHED-1', date: today, time: '08:00', tempC: 24.8, humidityPct: 61, ammoniaPpm: 8, co2Ppm: 1650, waterLiters: 520, litterCondition: 'جاف ومفكك', ventilationStage: 'المرحلة 2', coolingPadStatus: 'متوقف', fansRunning: 2, generatorStatus: 'احتياطي', notes: 'قراءة الصباح' },
      { id: 'ENV-2', cycleId: 'CYC-1', shedId: 'SHED-1', date: today, time: '14:00', tempC: 26.2, humidityPct: 58, ammoniaPpm: 10, co2Ppm: 1850, waterLiters: 530, litterCondition: 'جاف', ventilationStage: 'المرحلة 3', coolingPadStatus: 'يعمل متقطع', fansRunning: 3, generatorStatus: 'احتياطي', notes: 'ذروة الظهيرة' }
    ];

    db.energyLogs = [
      { id: 'ENR-1', cycleId: 'CYC-1', shedId: 'SHED-1', date: d14, meterPrev: 12400, meterCurr: 12950, kwhUsed: 550, elecUnitPrice: 2.1, elecCost: 1155, genHours: 4.5, dieselLiters: 36, dieselPrice: 13.5, dieselCost: 486, notes: 'انقطاع كهرباء 4.5 ساعة' },
      { id: 'ENR-2', cycleId: 'CYC-1', shedId: 'SHED-1', date: today, meterPrev: 12950, meterCurr: 13480, kwhUsed: 530, elecUnitPrice: 2.1, elecCost: 1113, genHours: 2.0, dieselLiters: 16, dieselPrice: 13.5, dieselCost: 216, notes: 'تشغيل أسبوعي طبيعي' }
    ];

    db.biosecurityLogs = [
      { id: 'BIO-1', shedId: 'SHED-1', date: d14, visitorName: 'د. طارق (الطبيب البيطري)', purpose: 'فحص قطيع وتحصين جمبورو', vehiclePlate: 'س أ م 4821', entryTime: '10:15', exitTime: '11:30', disinfected: true, footbathChecked: true, ppeWorn: true, notes: 'تم تعقيم السيارة وارتداء أوفرول وغطاء حذاء' }
    ];

    db.recurringRules = [
      { id: 'REC-1', name: 'إيجار المزرعة الشهري', category: 'إيجار المزرعة', amount: 10000, dayOfMonth: 1, paymentMethod: 'بنك', accountId: 'BNK-1', cycleId: '', autoPost: false, active: true, lastGeneratedMonth: '' },
      { id: 'REC-2', name: 'باقة إنترنت راوتر كاميرات المزرعة', category: 'مصروفات أخرى', amount: 450, dayOfMonth: 5, paymentMethod: 'خزنة', accountId: 'TR-1', cycleId: '', autoPost: false, active: true, lastGeneratedMonth: '' }
    ];

    db.settings.nextPurchaseNum = 1004;
    if (ERP.Inventory) ERP.Inventory.recalculateAll(db);
    return db;
  }

  ERP.Schema = {
    SCHEMA_VERSION,
    BREED_CURVES,
    ALL_SECTIONS,
    WORKER_SECTIONS,
    ROLE_TEMPLATES,
    DEFAULT_PREPLACEMENT_CHECKLIST,
    DEFAULT_ALERT_CONFIG,
    DEFAULT_WIDGETS,
    createEmptyDatabase,
    createDemoDatabase
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.Schema;
})(typeof window !== 'undefined' ? window : globalThis);
