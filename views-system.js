(function (root) {
  'use strict';
  const ERP = root.Mar3yERP;
  const U = ERP.Utils;
  const Schema = ERP.Schema;
  const Store = ERP.Store;
  const Tx = ERP.Transactions;
  const AI = ERP.AI;
  const UI = (root.Mar3yUI = root.Mar3yUI || {});

  let aiMessages = [];

  // ==================== 1. AI ASSISTANT + VOICE-TO-TEXT + DRAFT CONFIRMATION ====================
  UI.renderAIAssistant = (container) => {
    const quickQs = [
      'ما هو أداء الدورة الحالية؟',
      'ما هو احتياج العلف للـ 7 أيام القادمة؟',
      'ما سعر البيع المطلوب للتعادل؟',
      'ماذا لو زاد سعر العلف 2 جنيه؟',
      'ما هي أكبر بنود التكلفة؟',
      'ما هي المدفوعات القادمة؟',
      'أي مؤشرات تحتاج انتباهاً؟',
      'اليوم النافق 14 والعلف 490 كيلو والمياه 1000 لتر والوزن 980 والحرارة 24'
    ];
    const hasSpeech = 'SpeechRecognition' in root || 'webkitSpeechRecognition' in root;

    container.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div class="lg:col-span-2 erp-card flex flex-col gap-3">
          <div class="flex items-center justify-between pb-2 border-b" style="border-color:var(--border-subtle);">
            <div>
              <h3 class="font-bold text-sm flex items-center gap-2"><i data-lucide="bot" class="w-4 h-4 text-emerald-600"></i> المساعد الذكي لبيانات المزرعة</h3>
              <p class="text-[11px]" style="color:var(--text-muted);">يحلل بيانات التطبيق الفعلية فقط ويحترم صلاحياتك — لا يختلق أرقاماً ولا يشخص أمراضاً ولا يحفظ أي سجل بدون موافقتك.</p>
            </div>
            <span class="badge badge-success">محرك محلي نشط</span>
          </div>

          <div class="flex flex-wrap gap-1.5">
            ${quickQs.map(q => `<button onclick="Mar3yUI.askAI('${U.esc(q)}')" class="btn btn-secondary btn-sm text-[11px]">${U.esc(q)}</button>`).join('')}
          </div>

          <div id="ai-chat-log" class="space-y-3 max-h-[420px] overflow-y-auto p-3 rounded-xl border" style="border-color:var(--border-subtle);background:var(--bg-subtle);">
            ${!aiMessages.length ? '<div class="text-xs text-center py-8" style="color:var(--text-muted);">اختر سؤالاً أعلاه أو اكتب استفساراً أو جملة إدخال يومي (مثال: "اليوم النافق 12 والعلف 500 كيلو").</div>' :
              aiMessages.map((m, idx) => `
                <div class="p-3 rounded-xl text-xs ${m.role === 'user' ? 'mr-8' : 'ml-4'}" style="${m.role === 'user' ? 'background:var(--brand-primary);color:#fff;' : 'background:var(--bg-surface);border:1px solid var(--border-subtle);'}">
                  <div class="whitespace-pre-line leading-relaxed">${U.esc(m.text)}</div>
                  ${m.draft ? `<div class="mt-2.5 p-2.5 rounded-lg space-y-2" style="background:var(--brand-soft);color:var(--brand-soft-text);">
                    <div class="font-bold">مسودة يومية مستخرجة (غير محفوظة بعد):</div>
                    <div class="num">النافق: ${m.draft.mortality} | العلف: ${m.draft.feedKg} كجم | المياه: ${m.draft.waterLiters} لتر | الوزن: ${m.draft.avgWeightG} جم | الحرارة: ${m.draft.tempC || '-'}°</div>
                    <button onclick="Mar3yUI.openAIDraft(${idx})" class="btn btn-primary btn-sm">مراجعة واعتماد المسودة في نموذج اليومية</button>
                  </div>` : ''}
                  ${(m.sources || []).length ? `<div class="mt-2 pt-1.5 border-t text-[10.5px]" style="border-color:var(--border-subtle);color:var(--text-muted);">المصادر: ${m.sources.map(U.esc).join(' • ')}</div>` : ''}
                </div>`).join('')}
          </div>

          <form onsubmit="Mar3yUI.submitAIForm(event)" class="flex gap-2">
            <input id="ai-input" placeholder="اسأل عن الأداء أو التكاليف أو اكتب بيانات اليومية بالعامية..." required class="erp-input flex-1" />
            ${hasSpeech ? `<button type="button" onclick="Mar3yUI.startVoiceInput()" title="إدخال صوتي عربي" class="btn btn-secondary"><i data-lucide="mic" class="w-4 h-4"></i></button>` : ''}
            <button class="btn btn-primary">إرسال</button>
          </form>
        </div>

        <div class="erp-card space-y-3 text-xs">
          <h4 class="font-bold text-sm">قراءة الفواتير (Invoice OCR) والربط الخارجي</h4>
          <p style="color:var(--text-secondary);">لتحليل صور الفواتير تلقائياً (OCR) أو استخدام نماذج LLM خارجية، اربط خادم Proxy آمن (Gemini Vision / OpenAI) من الإعدادات. في حال عدم التهيئة، لن يقوم التطبيق بتوليد بيانات وهمية.</p>
          <div class="p-3 rounded-xl space-y-2" style="background:var(--bg-subtle);">
            <div class="font-semibold">الحالة الحالية لـ OCR الخارجي:</div>
            <span class="badge ${Store.getState().settings.aiConfig?.endpointUrl ? 'badge-success' : 'badge-warn'}">${Store.getState().settings.aiConfig?.endpointUrl ? 'مربوط بنقطة API' : 'غير مهيأ (الوضع المحلي فقط)'}</span>
          </div>
          <label class="btn btn-secondary w-full cursor-pointer">
            <i data-lucide="scan-line" class="w-4 h-4"></i><span>اختبار قراءة صورة فاتورة (OCR)</span>
            <input type="file" accept="image/*" class="hidden" onchange="Mar3yUI.testInvoiceOCR(event)" />
          </label>
        </div>
      </div>`;
  };

  UI.askAI = (q) => {
    aiMessages.push({ role: 'user', text: q });
    const res = AI.answerQuestion(Store.getState(), Store.getUser(), q);
    aiMessages.push({ role: 'assistant', text: res.answer, sources: res.sources, assumptions: res.assumptions, draft: res.draft || null });
    UI.renderCurrentSection();
  };
  UI.submitAIForm = (e) => { e.preventDefault(); const inp = document.getElementById('ai-input'); if (inp.value.trim()) UI.askAI(inp.value.trim()); };
  UI.openAIDraft = (idx) => { const m = aiMessages[idx]; if (m?.draft) UI.openDailyLogModal('', '', m.draft); };
  UI.startVoiceInput = () => {
    const SR = root.SpeechRecognition || root.webkitSpeechRecognition;
    if (!SR) return UI.showToast('المتصفح لا يدعم الإدخال الصوتي.', 'warning');
    const rec = new SR(); rec.lang = 'ar-EG'; rec.interimResults = false;
    UI.showToast('تحدث الآن بالبيانات اليومية...', 'info');
    rec.onresult = (ev) => { const txt = ev.results[0][0].transcript; document.getElementById('ai-input').value = txt; UI.askAI(txt); };
    rec.onerror = () => UI.showToast('تعذر التقاط الصوت.', 'error');
    rec.start();
  };
  UI.testInvoiceOCR = (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    U.compressPhotoFile(f, async (b64) => {
      const res = await AI.extractInvoiceWithExternalAPI(Store.getState(), b64);
      UI.showToast(res.message || 'تم استخراج الفاتورة', res.ok ? 'success' : 'warning');
    });
  };

  // ==================== 2. USERS, RBAC & WORKER APPROVAL QUEUE ====================
  UI.renderUsers = (container) => {
    const st = Store.getState();
    const pending = (st.pendingSubmissions || []).filter(p => p.status === 'pending');
    container.innerHTML = `
      ${pending.length && UI.can('approve') ? `
        <div class="erp-card space-y-2.5" style="border-color:var(--status-warn);">
          <div class="font-bold text-sm flex items-center gap-2"><i data-lucide="inbox" class="w-4 h-4 text-amber-600"></i> طلبات العمال بانتظار اعتماد المدير (<span class="num">${pending.length}</span>)</div>
          ${pending.map(sub => `<div class="p-3 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs" style="background:var(--bg-subtle);">
            <div><strong>يومية عنبر مرفوعة من ${U.esc(sub.submittedBy)}</strong> (${U.esc(sub.submittedAt)}) — تاريخ ${sub.payload.date}: نافق ${sub.payload.mortality}، علف ${sub.payload.feedKg} كجم، وزن ${sub.payload.avgWeightG} جم</div>
            <div class="flex gap-1.5">
              <button onclick="Mar3yUI.reviewWorkerSub('${sub.id}', true)" class="btn btn-primary btn-sm">اعتماد وحفظ</button>
              <button onclick="Mar3yUI.reviewWorkerSub('${sub.id}', false)" class="btn btn-danger btn-sm">رفض</button>
            </div>
          </div>`).join('')}
        </div>` : ''}

      <div class="erp-card flex flex-wrap justify-between items-center gap-3">
        <div>
          <h3 class="font-bold text-sm">المستخدمون والصلاحيات (RBAC)</h3>
          <p class="text-xs" style="color:var(--text-muted);">ملاحظة أمنية شفافة: الصلاحيات الحالية تعمل محلياً على المتصفح؛ للتشغيل متعدد المستخدمين الآمن استخدم الخادم المرفق في <span class="num">backend/server.js</span>.</p>
        </div>
        ${UI.can('add') ? `<button onclick="Mar3yUI.openUserModal()" class="btn btn-primary btn-sm">+ مستخدم جديد</button>` : ''}
      </div>

      ${UI.renderDataTable('tbl-users', {
        rows: st.users,
        columns: [
          { key: 'name', label: 'الاسم', tdClass: 'font-semibold' },
          { key: 'username', label: 'اسم الدخول', tdClass: 'num font-semibold' },
          { key: 'role', label: 'الدور' },
          { key: 'mode', label: 'الوضع المالي / العامل', render: r => `<span class="badge ${r.permissions?.workerMode ? 'badge-warn' : 'badge-info'}">${r.permissions?.workerMode ? 'وضع العامل (بدون ماليات)' : (r.permissions?.viewFinancials ? 'صلاحية مالية' : 'تشغيلي فقط')}</span>` },
          { key: 'active', label: 'الحالة', render: r => `<span class="badge ${r.active ? 'badge-success' : 'badge-danger'}">${r.active ? 'نشط' : 'موقوف'}</span>` },
          {
            key: '_act', label: 'إجراءات', sortable: false, noExport: true, className: 'no-print', tdClass: 'no-print',
            render: r => UI.can('edit') ? `<button onclick="Mar3yUI.openUserModal('${r.id}')" class="btn btn-secondary btn-sm">تعديل</button>` : '-'
          }
        ]
      })}`;
  };

  UI.reviewWorkerSub = (subId, approve) => {
    const st = Store.getState(); const sub = (st.pendingSubmissions || []).find(x => x.id === subId); if (!sub) return;
    if (approve) {
      const res = Tx.saveDailyLog(st, sub.cycleId, sub.payload, Store.getUser());
      if (!res.ok) return UI.showToast(res.error, 'error');
      sub.status = 'approved'; sub.reviewedBy = Store.getUser()?.name; sub.reviewedAt = U.nowReadable();
      Store.commit('worker:approved'); UI.showToast('تم اعتماد اليومية وإضافتها للدورة');
    } else {
      sub.status = 'rejected'; sub.reviewedBy = Store.getUser()?.name; sub.reviewedAt = U.nowReadable();
      Store.commit('worker:rejected'); UI.showToast('تم رفض الإدخال', 'info');
    }
  };

  UI.openUserModal = (editId = '') => {
    const st = Store.getState(); const u = editId ? st.users.find(x => x.id === editId) : null;
    UI.openModal(u ? `تعديل مستخدم: ${u.name}` : 'إضافة مستخدم جديد', `<form onsubmit="Mar3yUI.saveUserUI(event,'${editId}')" class="grid grid-cols-2 gap-3">
      <div><label class="erp-label">الاسم الكامل *</label><input id="u-name" value="${U.esc(u?.name||'')}" required class="erp-input" /></div>
      <div><label class="erp-label">اسم الدخول *</label><input id="u-uname" value="${U.esc(u?.username||'')}" ${u?.id==='USR-1'?'readonly':''} required class="erp-input num" /></div>
      <div><label class="erp-label">كلمة المرور ${u ? '(اتركها فارغة للإبقاء على الحالية)' : '*'}</label><input type="password" id="u-pass" ${u ? '' : 'required'} class="erp-input" /></div>
      <div><label class="erp-label">الدور والصلاحيات</label><select id="u-role" class="erp-select">${Object.keys(Schema.ROLE_TEMPLATES).map(r => `<option ${u?.role===r?'selected':''}>${r}</option>`).join('')}</select></div>
      <div class="col-span-2"><label class="flex items-center gap-2 font-semibold"><input type="checkbox" id="u-act" ${(u?.active ?? true) ? 'checked' : ''} ${u?.id==='USR-1'?'disabled':''} class="accent-emerald-600" /> الحساب نشط</label></div>
      <div class="col-span-2 flex justify-end gap-2"><button type="button" onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button class="btn btn-primary">حفظ المستخدم</button></div>
    </form>`, 'max-w-lg');
  };
  UI.saveUserUI = (e, editId = '') => {
    e.preventDefault(); const st = Store.getState();
    const name = document.getElementById('u-name').value.trim(), username = document.getElementById('u-uname').value.trim();
    const pass = document.getElementById('u-pass').value, role = document.getElementById('u-role').value;
    const active = editId === 'USR-1' ? true : document.getElementById('u-act').checked;
    const perms = U.deepClone(Schema.ROLE_TEMPLATES[role] || Schema.ROLE_TEMPLATES['شريك (مشاهدة فقط)']);
    if (editId) {
      const u = st.users.find(x => x.id === editId);
      if (u) { u.name = name; u.role = role; u.active = active; u.permissions = perms; if (pass) u.passwordHash = U.hashSecret(pass); }
    } else {
      if (st.users.some(x => x.username.toLowerCase() === username.toLowerCase())) return UI.showToast('اسم الدخول مستخدم بالفعل', 'error');
      st.users.push({ id: U.uid('USR'), name, username, passwordHash: U.hashSecret(pass), role, active, permissions: perms });
    }
    Tx.addAudit(st, Store.getUser(), 'حفظ مستخدم', `${name} (${role})`);
    Store.commit('user:saved'); UI.closeModal(true); UI.showToast('تم حفظ المستخدم بكلمة مرور مشفرة');
  };

  // ==================== 3. SETTINGS, THEMES, BACKUP/RESTORE PREVIEW & QA TEST RUNNER ====================
  UI.renderSettings = (container) => {
    const st = Store.getState(); const s = st.settings;
    const backups = Store.getBackupsList();
    container.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <!-- المظهر والهوية -->
        <div class="erp-card space-y-3">
          <h3 class="font-bold text-sm">المظهر والسمات وكثافة العرض</h3>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="erp-label">السمة (Theme)</label><select id="set-theme" onchange="Mar3yUI.updateVisualPref('theme',this.value)" class="erp-select">
              <option value="forest" ${s.theme==='forest'?'selected':''}>غابات داكن/أخضر (Forest)</option>
              <option value="neutral" ${s.theme==='neutral'?'selected':''}>محايد تنفيذي (Neutral)</option>
            </select></div>
            <div><label class="erp-label">اللون المميز (Accent)</label><select id="set-accent" onchange="Mar3yUI.updateVisualPref('accent',this.value)" class="erp-select">
              <option value="emerald" ${s.accent==='emerald'?'selected':''}>زمردي (Emerald)</option>
              <option value="teal" ${s.accent==='teal'?'selected':''}>أزرق مخضر (Teal)</option>
              <option value="slate" ${s.accent==='slate'?'selected':''}>رمادي رسمي (Slate)</option>
            </select></div>
            <div><label class="erp-label">كثافة الجداول والبطاقات</label><select id="set-dens" onchange="Mar3yUI.updateVisualPref('density',this.value)" class="erp-select">
              <option value="comfortable" ${s.density==='comfortable'?'selected':''}>مريح (Comfortable)</option>
              <option value="compact" ${s.density==='compact'?'selected':''}>مكثف للبيانات (Compact)</option>
            </select></div>
            <div><label class="erp-label">اسم المزرعة</label><input id="set-fname" value="${U.esc(s.farmName)}" class="erp-input" /></div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="erp-label">تغيير رمز الحماية (PIN) — اختياري</label><input type="password" id="set-newpin" placeholder="اتركه فارغاً للإبقاء" class="erp-input" /></div>
            <div class="flex flex-col justify-end gap-1.5 text-xs">
              <label class="flex items-center gap-2 font-semibold"><input type="checkbox" id="set-neg" ${s.allowNegativeStock?'checked':''} class="accent-emerald-600" /> السماح بالمخزون السالب</label>
              <label class="flex items-center gap-2 font-semibold"><input type="checkbox" id="set-wrkapp" ${s.workerRequiresApproval?'checked':''} class="accent-emerald-600" /> إدخالات العامل تحتاج اعتماد المدير</label>
            </div>
          </div>
          <button onclick="Mar3yUI.saveGeneralSettingsUI()" class="btn btn-primary btn-sm">حفظ الإعدادات العامة</button>
        </div>

        <!-- النسخ السحابي الموثق -->
        <div class="erp-card space-y-3">
          <h3 class="font-bold text-sm">النسخ الاحتياطي السحابي الموثق (Google Drive Apps Script v3)</h3>
          <div class="text-xs p-2.5 rounded-lg" style="background:var(--bg-subtle);">الحالة: <strong>${U.esc(s.lastCloudStatus || 'غير متصل')}</strong> ${s.lastCloudSync ? `• آخر تأكيد: <span class="num">${s.lastCloudSync}</span>` : ''}</div>
          <div><label class="erp-label">رابط Google Apps Script Web App URL</label><input id="set-webhook" value="${U.esc(s.cloudWebhookUrl || '')}" placeholder="https://script.google.com/macros/s/.../exec" class="erp-input num" /></div>
          <label class="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" id="set-autosync" ${s.cloudAutoSync ? 'checked' : ''} class="accent-emerald-600" /> تفعيل المزامنة التلقائية بعد التعديلات</label>
          <div class="flex flex-wrap gap-2">
            <button onclick="Mar3yUI.saveCloudUI()" class="btn btn-primary btn-sm">حفظ الرابط</button>
            <button onclick="Mar3yUI.pushCloudUI()" class="btn btn-secondary btn-sm">رفع والتحقق الآن</button>
            <button onclick="Mar3yUI.pullCloudUI()" class="btn btn-secondary btn-sm">معاينة وسحب من السحابة</button>
          </div>
        </div>
      </div>

      <!-- النسخ المحلية المؤرخة ومعاينة الاستعادة -->
      <div class="erp-card space-y-3">
        <div class="flex flex-wrap justify-between items-center gap-2">
          <div><h3 class="font-bold text-sm">النسخ الاحتياطية المؤرخة والاستعادة الآمنة (مع نسخة أمان قبل الاستعادة)</h3></div>
          <div class="flex flex-wrap gap-2">
            <button onclick="Mar3yUI.createManualBackupUI()" class="btn btn-primary btn-sm">إنشاء نسخة مؤرخة الآن</button>
            <button onclick="Mar3yUI.exportBackupJSONUI()" class="btn btn-secondary btn-sm">تنزيل ملف JSON</button>
            <label class="btn btn-secondary btn-sm cursor-pointer">استعادة ملف JSON (مع معاينة)<input type="file" accept=".json" onchange="Mar3yUI.previewImportJSON(event)" class="hidden" /></label>
          </div>
        </div>
        <div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>التاريخ</th><th>الوصف</th><th>التحقق Checksum</th><th>المحتوى</th><th>إجراء</th></tr></thead><tbody>
          ${backups.map(b => `<tr><td class="num">${U.esc(b.timestamp)}</td><td class="font-semibold">${U.esc(b.label)}</td><td class="num text-[11px]">${U.esc(b.checksum)}</td><td class="num text-[11px]">دورات:${b.counts.cycles} • شراء:${b.counts.purchases} • بيع:${b.counts.sales} • شركاء:${b.counts.partners}</td><td><button onclick="Mar3yUI.restoreSnapshotUI('${b.id}')" class="btn btn-secondary btn-sm">استعادة</button></td></tr>`).join('') || '<tr><td colspan="5" class="p-4 text-center" style="color:var(--text-muted);">لا توجد نسخ محفوظة</td></tr>'}
        </tbody></table></div>
      </div>

      <!-- الاختبارات الآلية المدمجة QA Test Suite -->
      <div class="erp-card space-y-3">
        <div class="flex flex-wrap justify-between items-center gap-2">
          <div><h3 class="font-bold text-sm">اختبارات الجودة والتكامل المحاسبي الآلية (QA Regression Suite)</h3><p class="text-xs" style="color:var(--text-muted);">تعمل على قاعدة بيانات اختبارية معزولة تماماً ولا تمس بيانات المزرعة الفعلية.</p></div>
          <button onclick="Mar3yUI.runInAppTests()" class="btn btn-primary btn-sm">تشغيل جميع الاختبارات الآن</button>
        </div>
        <div id="qa-test-results" class="text-xs"></div>
      </div>

      <!-- سجل الرقابة -->
      <div class="erp-card-flush">
        <div class="p-3 font-bold text-xs border-b" style="background:var(--bg-subtle);border-color:var(--border-subtle);">سجل العمليات والرقابة (Audit Log — آخر 60 عملية)</div>
        <div class="erp-table-wrap"><table class="erp-table"><thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>التفاصيل</th></tr></thead><tbody>
          ${(st.auditLogs || []).slice(0, 60).map(a => `<tr><td class="num">${U.esc(a.timestamp)}</td><td class="font-semibold">${U.esc(a.user)}</td><td>${U.esc(a.action)}</td><td>${U.esc(a.details)}</td></tr>`).join('')}
        </tbody></table></div>
      </div>`;
  };

  UI.updateVisualPref = (k, v) => { Store.getState().settings[k] = v; UI.applyTheme(); Store.commit('ui:pref', { silentCloud: true }); };
  UI.saveGeneralSettingsUI = () => {
    const st = Store.getState();
    st.settings.farmName = document.getElementById('set-fname').value.trim() || 'Mar3y Poultry Farm';
    const newPin = document.getElementById('set-newpin').value.trim();
    if (newPin) st.settings.managerPinHash = U.hashSecret(newPin);
    st.settings.allowNegativeStock = document.getElementById('set-neg').checked;
    st.settings.workerRequiresApproval = document.getElementById('set-wrkapp').checked;
    document.getElementById('sidebar-farm-name').textContent = st.settings.farmName;
    Store.commit('settings:saved'); UI.showToast('تم حفظ الإعدادات بنجاح');
  };
  UI.saveCloudUI = () => {
    const st = Store.getState();
    st.settings.cloudWebhookUrl = document.getElementById('set-webhook').value.trim();
    st.settings.cloudAutoSync = document.getElementById('set-autosync').checked;
    Store.commit('cloud:config', { silentCloud: true }); UI.showToast('تم حفظ إعدادات السحابة');
  };
  UI.pushCloudUI = async () => {
    UI.saveCloudUI();
    const res = await Store.pushCloudBackup(true);
    UI.showToast(res.message, res.ok ? 'success' : 'error');
    UI.renderCurrentSection();
  };
  UI.pullCloudUI = async () => {
    UI.saveCloudUI();
    const res = await Store.pullCloudBackup();
    if (!res.ok) return UI.showToast(res.message || res.error, 'error');
    UI.__pendingRestore = res.rawData;
    const sum = res.preview.summary;
    UI.openModal('معاينة النسخة السحابية قبل الاستعادة', `<div class="space-y-3">
      ${res.localNewer ? '<div class="p-2.5 rounded-lg font-bold" style="background:var(--status-warn-bg);color:var(--status-warn);">تنبيه تعارض: النسخة المحلية على جهازك أحدث من النسخة السحابية!</div>' : ''}
      <div class="p-3 rounded-xl space-y-1" style="background:var(--bg-subtle);">
        <div>المزرعة: <strong>${U.esc(sum.farmName)}</strong></div>
        <div class="num">الدورات: ${sum.cycles} | المشتريات: ${sum.purchases} | المبيعات: ${sum.sales} | الشركاء: ${sum.partners}</div>
      </div>
      <div class="flex justify-end gap-2"><button onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button onclick="Mar3yUI.confirmRestorePending()" class="btn btn-primary">اعتماد الاستعادة (مع نسخة أمان تلقائية)</button></div>
    </div>`, 'max-w-md');
  };
  UI.createManualBackupUI = () => { Store.createVersionedBackup('نسخة يدوية مؤرخة'); UI.renderCurrentSection(); UI.showToast('تم إنشاء نسخة احتياطية مؤرخة'); };
  UI.exportBackupJSONUI = () => {
    const st = Store.getState(); const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(st, null, 2)], { type: 'application/json' }));
    a.download = `Mar3y_ERP_v3_Backup_${U.todayISO()}.json`; a.click();
    UI.showToast('تم تنزيل ملف النسخة الاحتياطية JSON');
  };
  UI.previewImportJSON = (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const r = new FileReader();
    r.onload = ev => {
      try {
        const raw = JSON.parse(ev.target.result);
        const check = Store.validateBackupPayload(raw);
        if (!check.ok) return UI.showToast(check.error, 'error');
        UI.__pendingRestore = raw;
        UI.openModal('معاينة ملف الاستعادة قبل التنفيذ', `<div class="space-y-3">
          <div class="p-3 rounded-xl space-y-1" style="background:var(--bg-subtle);">
            <div>الإصدار: <strong class="num">v${check.schemaVersion}</strong> • سلامة البصمة: <strong>${check.checksumMatch ? 'سليمة ✓' : 'تم تعديل الملف يدوياً'}</strong></div>
            <div class="num">الدورات: ${check.summary.cycles} • المشتريات: ${check.summary.purchases} • المبيعات: ${check.summary.sales} • الشركاء: ${check.summary.partners}</div>
          </div>
          <p class="text-xs" style="color:var(--text-muted);">سيتم تلقائياً حفظ نسخة أمان من بياناتك الحالية قبل استعادة هذا الملف.</p>
          <div class="flex justify-end gap-2"><button onclick="Mar3yUI.closeModal(true)" class="btn btn-secondary">إلغاء</button><button onclick="Mar3yUI.confirmRestorePending()" class="btn btn-primary">تأكيد الاستعادة</button></div>
        </div>`, 'max-w-md');
      } catch (_) { UI.showToast('ملف JSON غير صالح', 'error'); }
    };
    r.readAsText(f);
  };
  UI.confirmRestorePending = () => {
    if (!UI.__pendingRestore) return;
    const res = Store.restoreFromPayload(UI.__pendingRestore);
    UI.__pendingRestore = null; UI.closeModal(true);
    if (!res.ok) return UI.showToast(res.error, 'error');
    UI.showToast('تمت الاستعادة بنجاح مع حفظ نسخة أمان سابقة');
  };
  UI.restoreSnapshotUI = (bkpId) => {
    const b = Store.getBackupsList().find(x => x.id === bkpId);
    if (!b || !confirm(`استعادة النسخة "${b.label}" بتاريخ ${b.timestamp}؟`)) return;
    const res = Store.restoreFromPayload(b.payload);
    if (!res.ok) return UI.showToast(res.error, 'error');
    UI.showToast('تمت استعادة النسخة المؤرخة بنجاح');
  };
  UI.runInAppTests = () => {
    if (!ERP.Tests) return UI.showToast('ملف الاختبارات غير محمّل.', 'error');
    const r = ERP.Tests.runAllTests();
    const box = document.getElementById('qa-test-results');
    box.innerHTML = `
      <div class="p-3 rounded-xl mb-2 font-bold ${r.failed === 0 ? 'badge-success' : 'badge-danger'}">
        النتيجة: نجح ${r.passed} من ${r.total} اختبار (${r.failed} فشل)
      </div>
      <div class="max-h-60 overflow-y-auto divide-y" style="border-color:var(--border-subtle);">
        ${r.results.map(t => `<div class="py-1.5 flex justify-between gap-2"><span>${t.ok ? '✅' : '❌'} ${U.esc(t.name)}</span><span class="text-[11px]" style="color:var(--text-muted);">${t.ok ? 'PASS' : U.esc(t.error)}</span></div>`).join('')}
      </div>`;
  };
})(window);
