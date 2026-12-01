(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});
  const Utils = ERP.Utils || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const Production = ERP.Production || (typeof require !== 'undefined' ? require('./production.js') : null);
  const Finance = ERP.Finance || (typeof require !== 'undefined' ? require('./finance.js') : null);
  const Alerts = ERP.Alerts || (typeof require !== 'undefined' ? require('./alerts.js') : null);

  // Medical safety guardrail
  function isMedicalDiagnosisRequest(text) {
    const q = String(text || '').toLowerCase();
    return /(تشخيص|علاج مرض|مضاد حيوي ل|جرعة دواء|وصف دواء|diagnose|prescribe|antibiotic dose|عالج الفراخ|مرض ايه)/.test(q);
  }

  // Natural Language Operational Draft Entry Parser (Arabic & English)
  // Example: "اليوم النافق 18 والعلف 900 كيلو والمياه 1800 لتر والوزن 1450 والحرارة 25"
  function parseOperationalDraft(text) {
    const t = String(text || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
    const draft = { date: Utils.todayISO(), mortality: null, culling: null, feedKg: null, waterLiters: null, avgWeightG: null, tempC: null, humidityPct: null, notes: text.trim() };

    const matchNum = (regex) => {
      const m = t.match(regex);
      return m ? Number(m[1]) : null;
    };

    draft.mortality = matchNum(/(?:النافق|نافق|مات|mortality)\s*(?:كان|هو|=|:|اليوم)?\s*(\d+(?:\.\d+)?)/i);
    draft.culling = matchNum(/(?:الفرز|فرز|استبعاد|culling)\s*(?:كان|=|:)?\s*(\d+(?:\.\d+)?)/i);
    draft.feedKg = matchNum(/(?:العلف|علف|feed)\s*(?:كان|استهلاك|=|:)?\s*(\d+(?:\.\d+)?)/i);
    draft.waterLiters = matchNum(/(?:المياه|الميه|مياه|ماء|water)\s*(?:كان|استهلاك|=|:)?\s*(\d+(?:\.\d+)?)/i);
    draft.avgWeightG = matchNum(/(?:الوزن|وزن|متوسط الوزن|weight)\s*(?:كان|=|:)?\s*(\d+(?:\.\d+)?)/i);
    draft.tempC = matchNum(/(?:الحرارة|حرارة|temp|temperature)\s*(?:كان|=|:)?\s*(\d+(?:\.\d+)?)/i);
    draft.humidityPct = matchNum(/(?:الرطوبة|رطوبة|humidity)\s*(?:كان|=|:)?\s*(\d+(?:\.\d+)?)/i);

    const extractedCount = ['mortality', 'culling', 'feedKg', 'waterLiters', 'avgWeightG', 'tempC', 'humidityPct'].filter(k => draft[k] !== null).length;
    if (extractedCount === 0) return null;

    // Normalize kg weight if user wrote e.g. 1.45 kg instead of grams
    if (draft.avgWeightG !== null && draft.avgWeightG > 0 && draft.avgWeightG < 10) {
      draft.avgWeightG = Math.round(draft.avgWeightG * 1000);
    }

    return {
      type: 'daily_log_draft',
      extractedCount,
      draft: {
        date: draft.date,
        mortality: draft.mortality ?? 0,
        culling: draft.culling ?? 0,
        feedKg: draft.feedKg ?? 0,
        waterLiters: draft.waterLiters ?? 0,
        avgWeightG: draft.avgWeightG ?? 0,
        tempC: draft.tempC ?? '',
        humidityPct: draft.humidityPct ?? '',
        notes: `مسودة مستخرجة تلقائياً: ${text.trim()}`
      }
    };
  }

  function answerQuestion(db, user, rawQuestion) {
    const q = String(rawQuestion || '').trim();
    const ql = q.toLowerCase();
    const canSeeFinance = user?.role === 'مدير البرنامج' || user?.permissions?.viewFinancials;

    if (isMedicalDiagnosisRequest(ql)) {
      return {
        answer: 'تنبيه مهني: المساعد الذكي غير مخول بتشخيص أمراض الدواجن أو وصف الأدوية والجرعات العلاجية. يرجى التواصل فوراً مع الطبيب البيطري المختص وإجراء فحص تشريحي/معملي عند ارتفاع النافق.',
        sources: ['سياسة السلامة البيطرية'],
        assumptions: []
      };
    }

    // Check if user is entering operational data in natural language
    const parsedDraft = parseOperationalDraft(q);
    if (parsedDraft && parsedDraft.extractedCount >= 2 && /(نافق|علف|مياه|وزن|حرارة|mortality|feed)/i.test(ql) && !/(كم|ما هو|توقع|مقارنة|what|compare|forecast|\?|؟)/i.test(ql)) {
      return {
        answer: `تم تحليل النص وتحويله إلى مسودة يومية عنبر جاهزة للمراجعة والاعتماد (لن يتم الحفظ تلقائياً إلا بعد موافقتك):`,
        draft: parsedDraft.draft,
        sources: ['محلل الإدخال اللغوي المحلي'],
        assumptions: ['تاريخ التسجيل المفترض هو تاريخ اليوم، ويمكن تعديل أي قيمة قبل الاعتماد.']
      };
    }

    const activeCycle = (db.cycles || []).find(c => c.status === 'نشطة') || db.cycles?.[0];
    const st = activeCycle ? Production.getCycleStats(db, activeCycle) : null;

    // 1. Feed price sensitivity (+X EGP/kg)
    const priceMatch = q.match(/(?:سعر العلف|العلف|feed price).*?(\d+(?:\.\d+)?)/i);
    if (/(لو زاد|زيادة سعر|what happens if|يزيد|ارتفع)/.test(ql) && /(علف|feed)/.test(ql)) {
      if (!canSeeFinance) return { answer: 'ليس لديك صلاحية الاطلاع على التحليلات المالية.', sources: [], assumptions: [] };
      const delta = priceMatch ? Number(priceMatch[1]) : 2;
      const fc = activeCycle ? Production.forecastCycle(db, activeCycle) : null;
      const totalFeed = (st?.feedKg || 0) + (fc?.totalRemainingFeedKg || 0);
      const extraRemainingCost = Utils.round((fc?.totalRemainingFeedKg || 0) * delta, 2);
      const extraFullCycleCost = Utils.round(totalFeed * delta, 2);
      const impactPerKg = (fc?.expectedFinalLiveKg || st?.biomassKg || 1) > 0 ? Utils.round(extraFullCycleCost / (fc?.expectedFinalLiveKg || st?.biomassKg || 1), 2) : 0;
      return {
        answer: `إذا ارتفع سعر العلف بمقدار ${Utils.fmtMoney(delta)}/كجم:\n• أثر الزيادة على العلف المتبقي للدورة (${Utils.fmtNum(fc?.totalRemainingFeedKg || 0, 1)} كجم): +${Utils.fmtMoney(extraRemainingCost)}\n• أثر الزيادة على كامل استهلاك الدورة المتوقع (${Utils.fmtNum(totalFeed, 1)} كجم): +${Utils.fmtMoney(extraFullCycleCost)}\n• زيادة تكلفة الكيلو الحي المتوقعة: +${Utils.fmtMoney(impactPerKg)}/كجم.`,
        sources: [`الدورة: ${activeCycle?.name || '-'}`, `نموذج التوقع الإنتاجي`],
        assumptions: fc ? fc.assumptions : []
      };
    }

    // 2. Break-even selling price
    if (/(تعادل|break-?even|أقل سعر بيع|سعر البيع)/.test(ql)) {
      if (!canSeeFinance) return { answer: 'ليس لديك صلاحية الاطلاع على حسابات نقطة التعادل.', sources: [], assumptions: [] };
      if (!activeCycle) return { answer: 'لا توجد دورة مسجلة لحساب نقطة التعادل.', sources: [], assumptions: [] };
      const fc = Production.forecastCycle(db, activeCycle);
      return {
        answer: `نقطة التعادل للدورة "${activeCycle.name}":\n• التكلفة اللحظية الحالية للكيلو الحي: ${Utils.fmtMoney(st.costPerKg)}/كجم (بناءً على تكاليف ${Utils.fmtMoney(st.directCosts)} وكتلة حية ${Utils.fmtNum(st.biomassKg, 1)} كجم).\n• سعر البيع المتوقع للتعادل عند نهاية الدورة (عمر ${fc.targetHarvestAge} يوم): ${Utils.fmtMoney(fc.expectedCostPerKg)}/كجم (تكلفة كلية متوقعة ${Utils.fmtMoney(fc.expectedTotalCost)} ÷ ${Utils.fmtNum(fc.expectedFinalLiveKg, 1)} كجم).`,
        sources: [`دورة ${activeCycle.name}`, `المشتريات والمصروفات وتكلفة العلف المرجحة`],
        assumptions: fc.assumptions
      };
    }

    // 3. 7-day feed forecast / Feed consistency
    if (/(علف|feed).*(7|سبعة|الأسبوع|توقع|متوافق|كافي|احتياج|next seven)/.test(ql) || /(متوافق|consistent).*(علف|feed)/.test(ql)) {
      if (!activeCycle) return { answer: 'لا توجد دورة نشطة حالياً.', sources: [], assumptions: [] };
      const fc = Production.forecastCycle(db, activeCycle);
      const feedStock = (db.items || []).filter(i => i.category === 'أعلاف').reduce((s, i) => s + Number(i.qty || 0), 0);
      const deficit = Math.max(0, Utils.round(fc.next7DaysFeedKg - feedStock, 1));
      const diffG = Utils.round(st.dailyFeedPerBirdG - st.targetDailyFeedG, 1);
      return {
        answer: `تحليل وتوقعات العلف لدورة "${activeCycle.name}" (عمر ${st.ageDays} يوم، عدد حي ${Utils.fmtNum(st.alive, 0)}):\n• الاستهلاك اليومي الفعلي للطائر: ${st.dailyFeedPerBirdG} جم مقابل القياسي لسلالة ${fc.breed}: ${st.targetDailyFeedG} جم (فرق ${diffG >= 0 ? '+' : ''}${diffG} جم/طائر).\n• الاحتياج المتوقع للـ 7 أيام القادمة: ${Utils.fmtNum(fc.next7DaysFeedKg, 1)} كجم.\n• رصيد العلف المتاح حالياً بالمخازن: ${Utils.fmtNum(feedStock, 1)} كجم${deficit > 0 ? ` ← يوجد عجز متوقع ${Utils.fmtNum(deficit, 1)} كجم يلزم توريده.` : ' ← الرصيد يغطي الـ 7 أيام القادمة.'}`,
        sources: [`يوميات دورة ${activeCycle.name}`, `مخزن الأعلاف`, `منحنى سلالة ${fc.breed}`],
        assumptions: fc.assumptions
      };
    }

    // 4. Highest supplier cost
    if (/(مورد|الموردين|supplier)/.test(ql)) {
      if (!canSeeFinance) return { answer: 'ليس لديك صلاحية الاطلاع على بيانات الموردين المالية.', sources: [], assumptions: [] };
      const totals = (db.suppliers || []).map(sup => {
        const spend = (db.purchases || []).filter(p => !p.voided && p.supplierId === sup.id).reduce((s, p) => s + Number(p.total || 0), 0);
        const bal = Finance.getSupplierBalance(db, sup.id);
        return { name: sup.name, spend: Utils.round(spend, 2), bal };
      }).sort((a, b) => b.spend - a.spend);
      if (!totals.length) return { answer: 'لا يوجد موردون مسجلون حالياً.', sources: [], assumptions: [] };
      const top = totals[0];
      return {
        answer: `أعلى مورد من حيث إجمالي المشتريات التاريخية:\n• ${top.name}: إجمالي توريدات ${Utils.fmtMoney(top.spend)} (الرصيد المتبقي له: ${Utils.fmtMoney(top.bal)}).\n${totals.slice(1, 4).map((x, i) => `${i + 2}. ${x.name}: ${Utils.fmtMoney(x.spend)} (متبقي: ${Utils.fmtMoney(x.bal)})`).join('\n')}`,
        sources: [`فواتير المشتريات النشطة (${(db.purchases || []).filter(p => !p.voided).length} فاتورة)`],
        assumptions: ['يستبعد الفواتير الملغاة (Voided).']
      };
    }

    // 5. Upcoming payments / cash obligations
    if (/(مدفوعات|استحقاق|مستحق|payments|approaching|التزامات|سيولة)/.test(ql)) {
      if (!canSeeFinance) return { answer: 'ليس لديك صلاحية الاطلاع على المدفوعات والسيولة.', sources: [], assumptions: [] };
      const cf = Finance.getCashFlowForecast(db, 30);
      return {
        answer: `ملخص الالتزامات والمدفوعات خلال الـ 30 يوماً القادمة:\n• السيولة المتاحة حالياً (خزنة + بنوك): ${Utils.fmtMoney(cf.openingLiquidity)}\n• مستحقات الموردين القائمة (مؤكدة): ${Utils.fmtMoney(cf.confirmed.payables)}\n• شيكات صادرة مستحقة (مؤكدة): ${Utils.fmtMoney(cf.confirmed.chequesOut)}\n• رواتب والتزامات متكررة (مؤكدة): ${Utils.fmtMoney(cf.confirmed.payroll + cf.confirmed.recurring)}\n• مشتريات علف متوقعة لسد العجز (تقديرية): ${Utils.fmtMoney(cf.estimated.feedPurchaseCost)}\n• الرصيد النقدي المتوقع بعد الالتزامات المؤكدة: ${Utils.fmtMoney(cf.confirmed.endingBalance)}.`,
        sources: ['الخزنة والبنوك', 'ذمم الموردين', 'الشيكات', 'الموظفون والقواعد المتكررة'],
        assumptions: ['يميز بين الالتزامات المؤكدة والتقديرية بوضوح.']
      };
    }

    // 6. Largest cost driver
    if (/(أكبر تكلفة|أعلى مصروف|زيادة التكاليف|cost|تكاليف)/.test(ql)) {
      if (!canSeeFinance) return { answer: 'ليس لديك صلاحية الاطلاع على تفاصيل التكاليف.', sources: [], assumptions: [] };
      if (!st) return { answer: 'لا توجد دورة لتحليل تكاليفها.', sources: [], assumptions: [] };
      const items = [
        ['الكتاكيت', st.chickCost],
        ['الأعلاف (بتكلفة الاستهلاك/المشتريات)', st.effectiveFeedCost],
        ['الأدوية والتحصينات', st.medCost],
        ['الكهرباء والتدفئة والسولار', st.energyCost],
        ['العمالة والرواتب', st.laborCost],
        ['نصيب الإيجار', st.allocatedRent],
        ['مصروفات تشغيلية أخرى', st.otherOpex]
      ].sort((a, b) => b[1] - a[1]);
      return {
        answer: `تفكيك هيكل تكاليف دورة "${activeCycle.name}" (الإجمالي: ${Utils.fmtMoney(st.directCosts)}):\n` +
          items.map(([k, v]) => `• ${k}: ${Utils.fmtMoney(v)} (${st.directCosts > 0 ? Utils.fmtNum((v / st.directCosts) * 100, 1) : 0}%)`).join('\n'),
        sources: [`سجل تكاليف دورة ${activeCycle.name}`],
        assumptions: ['تستثني المصاريف التأسيسية (CAPEX) من تكلفة تشغيل الدورة.']
      };
    }

    // 7. Cycle comparison
    if (/(قارن|مقارنة|compare|السابقة|previous)/.test(ql)) {
      if ((db.cycles || []).length < 2) {
        return {
          answer: `يوجد حالياً ${(db.cycles || []).length} دورة فقط مسجلة (${activeCycle?.name || 'لا يوجد'}). للمقارنة بين دورتين، أضف دورة سابقة أو جديدة وسيتم حساب فروق النافق و FCR و EPEF وتكلفة الكيلو تلقائياً.`,
          sources: ['سجل الدورات'],
          assumptions: []
        };
      }
      const c1 = db.cycles[0], c2 = db.cycles[1];
      const s1 = Production.getCycleStats(db, c1), s2 = Production.getCycleStats(db, c2);
      return {
        answer: `مقارنة "${c1.name}" مقابل "${c2.name}":\n• النافق: ${s1.mortPct}% مقابل ${s2.mortPct}%\n• متوسط الوزن: ${s1.avgWeightG} جم مقابل ${s2.avgWeightG} جم\n• معامل التحويل FCR: ${s1.economicFCR} مقابل ${s2.economicFCR}\n• مؤشر الكفاءة EPEF: ${s1.epef} مقابل ${s2.epef}${canSeeFinance ? `\n• تكلفة الكيلو: ${Utils.fmtMoney(s1.costPerKg)} مقابل ${Utils.fmtMoney(s2.costPerKg)}` : ''}`,
        sources: [`دورة ${c1.name}`, `دورة ${c2.name}`],
        assumptions: []
      };
    }

    // 8. Alerts / Attention
    if (/(انتباه|تنبيه|مشاكل|attention|alert|مؤشرات)/.test(ql)) {
      const openAlerts = Alerts.evaluateAlerts(db).filter(a => a.status === 'open');
      if (!openAlerts.length) return { answer: 'ممتاز! لا توجد تنبيهات مفتوحة تحتاج تدخلاً فورياً حالياً.', sources: ['محرك التنبيهات'], assumptions: [] };
      return {
        answer: `يوجد ${openAlerts.length} مؤشر يحتاج انتباهاً:\n` + openAlerts.slice(0, 8).map((a, i) => `${i + 1}. [${a.severity === 'critical' ? 'حرج' : (a.severity === 'warning' ? 'تحذير' : 'معلومة')}] ${a.title} — ${a.reason}`).join('\n'),
        sources: ['محرك التنبيهات الحقيقي'],
        assumptions: ['مبني على حدود التنبيه المضبوطة في الإعدادات.']
      };
    }

    // Default: Current Cycle Performance Overview
    if (!activeCycle) return { answer: 'لا توجد دورات مسجلة بعد. ابدأ بإنشاء دورة جديدة من قسم "الدورات والإنتاج اليومي".', sources: [], assumptions: [] };
    return {
      answer: `ملخص أداء الدورة النشطة "${activeCycle.name}" (عمر ${st.ageDays} يوم • سلالة ${activeCycle.breed}):\n• الطيور الحية: ${Utils.fmtNum(st.alive, 0)} من ${Utils.fmtNum(st.initialCount, 0)} | النافق والفرز: ${st.totalLost} (${st.mortPct}%)\n• متوسط الوزن الفعلي: ${st.avgWeightG} جم (المستهدف: ${st.targetWeightG} جم • فرق ${st.weightVariancePct}%)\n• العلف التراكمي: ${Utils.fmtNum(st.feedKg, 1)} كجم | FCR اقتصادي: ${st.economicFCR} | EPEF: ${st.epef}${canSeeFinance ? `\n• التكلفة التقديرية حتى الآن: ${Utils.fmtMoney(st.directCosts)} (${Utils.fmtMoney(st.costPerKg)}/كجم)` : ''}`,
      sources: [`يوميات دورة ${activeCycle.name} (${(activeCycle.logs || []).filter(l => !l.voided).length} يومية)`],
      assumptions: ['النتائج تعكس السجلات النشطة غير الملغاة حتى تاريخ ' + Utils.todayISO()]
    };
  }

  // External LLM / Invoice OCR Adapter Architecture (Honest Check — Never Simulates Fake OCR!)
  async function extractInvoiceWithExternalAPI(db, imageBase64) {
    const cfg = db.settings?.aiConfig || {};
    if (!cfg.endpointUrl || !cfg.apiKey || cfg.provider === 'local_only') {
      return {
        ok: false,
        configured: false,
        message: 'خدمة قراءة الفواتير بالذكاء الاصطناعي (Invoice OCR) تتطلب ربط نقطة نهاية API خارجية (مثل خادم Proxy آمن لـ Gemini Vision أو OpenAI Vision) من صفحة الإعدادات. لن يقوم النظام باختلاق بيانات فاتورة وهمية.'
      };
    }
    try {
      const res = await fetch(cfg.endpointUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({ task: 'invoice_ocr', model: cfg.modelName, imageBase64 })
      });
      if (!res.ok) return { ok: false, configured: true, message: `فشل اتصال خدمة OCR (HTTP ${res.status}).` };
      const data = await res.json();
      return { ok: true, configured: true, extracted: data };
    } catch (err) {
      return { ok: false, configured: true, message: 'تعذر الاتصال بخادم OCR الخارجي.' };
    }
  }

  ERP.AI = {
    parseOperationalDraft,
    answerQuestion,
    extractInvoiceWithExternalAPI,
    isMedicalDiagnosisRequest
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.AI;
})(typeof window !== 'undefined' ? window : globalThis);
