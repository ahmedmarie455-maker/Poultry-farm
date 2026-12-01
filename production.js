(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});
  const Utils = ERP.Utils || (typeof require !== 'undefined' ? require('./utils.js') : null);
  const Schema = ERP.Schema || (typeof require !== 'undefined' ? require('./schema.js') : null);
  const Inventory = ERP.Inventory || (typeof require !== 'undefined' ? require('./inventory.js') : null);

  function resolveBreedKey(breedName) {
    const b = String(breedName || '').toLowerCase();
    if (b.includes('ross') || b.includes('روس')) return 'Ross 308';
    if (b.includes('arbor') || b.includes('أربور') || b.includes('اربور')) return 'Arbor Acres';
    return 'Cobb 500';
  }

  function getBreedTarget(breedName, ageDays) {
    const key = resolveBreedKey(breedName);
    const curve = Schema.BREED_CURVES[key] || Schema.BREED_CURVES['Cobb 500'];
    const day = Math.max(0, Number(ageDays || 0));
    if (day <= curve[0][0]) {
      return { breed: key, day, targetWeightG: curve[0][1], dailyFeedG: curve[0][2], cumFeedG: curve[0][3], targetFCR: curve[0][4] };
    }
    for (let i = 1; i < curve.length; i++) {
      if (day <= curve[i][0]) {
        const p0 = curve[i - 1], p1 = curve[i];
        const t = (day - p0[0]) / Math.max(1, p1[0] - p0[0]);
        return {
          breed: key,
          day,
          targetWeightG: Utils.round(p0[1] + (p1[1] - p0[1]) * t, 0),
          dailyFeedG: Utils.round(p0[2] + (p1[2] - p0[2]) * t, 1),
          cumFeedG: Utils.round(p0[3] + (p1[3] - p0[3]) * t, 1),
          targetFCR: Utils.round(p0[4] + (p1[4] - p0[4]) * t, 2)
        };
      }
    }
    const last = curve[curve.length - 1];
    const prev = curve[curve.length - 2];
    const extraDays = day - last[0];
    const slopeWt = (last[1] - prev[1]) / (last[0] - prev[0]);
    const slopeFeed = (last[3] - prev[3]) / (last[0] - prev[0]);
    const targetWeightG = Utils.round(last[1] + slopeWt * extraDays, 0);
    const cumFeedG = Utils.round(last[3] + slopeFeed * extraDays, 1);
    return {
      breed: key,
      day,
      targetWeightG,
      dailyFeedG: last[2],
      cumFeedG,
      targetFCR: targetWeightG > 0 ? Utils.round(cumFeedG / targetWeightG, 2) : last[4]
    };
  }

  function getSortedActiveLogs(cycle) {
    return (cycle?.logs || [])
      .filter(l => !l.voided)
      .slice()
      .sort((a, b) => {
        if (a.date !== b.date) return String(a.date).localeCompare(String(b.date));
        return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      });
  }

  function reconcileBirdCounts(db, cycle) {
    if (!cycle) return { valid: true, rows: [], closingBirds: 0, totalMortality: 0, totalCulling: 0, totalTransfersIn: 0, totalTransfersOut: 0, soldBirds: 0 };
    const logs = getSortedActiveLogs(cycle);
    const salesByDate = {};
    (db.sales || []).filter(s => !s.voided && s.cycleId === cycle.id && s.saleType === 'لحم فراخ').forEach(s => {
      salesByDate[s.date] = (salesByDate[s.date] || 0) + Number(s.birdsCount || 0);
    });

    let running = Number(cycle.initialCount || 0);
    let totalMortality = 0, totalCulling = 0, totalTransfersIn = 0, totalTransfersOut = 0;
    let valid = true;
    const rows = [];

    logs.forEach(l => {
      const opening = running;
      const mort = Number(l.mortality || 0);
      const cull = Number(l.culling || 0);
      const tIn = Number(l.transfersIn || 0);
      const tOut = Number(l.transfersOut || 0);
      const closing = opening - mort - cull - tOut + tIn;
      totalMortality += mort;
      totalCulling += cull;
      totalTransfersIn += tIn;
      totalTransfersOut += tOut;
      if (closing < 0) valid = false;
      rows.push({ logId: l.id, date: l.date, opening, mortality: mort, culling: cull, transfersIn: tIn, transfersOut: tOut, closing });
      running = closing;
    });

    const soldBirds = (db.sales || [])
      .filter(s => !s.voided && s.cycleId === cycle.id && s.saleType === 'لحم فراخ')
      .reduce((sum, s) => sum + Number(s.birdsCount || 0), 0);

    const closingAfterSales = running - soldBirds;
    if (closingAfterSales < 0) valid = false;

    return {
      valid,
      initialCount: Number(cycle.initialCount || 0),
      totalMortality,
      totalCulling,
      totalLost: totalMortality + totalCulling,
      totalTransfersIn,
      totalTransfersOut,
      soldBirds,
      closingBirds: closingAfterSales,
      rows
    };
  }

  function analyzeWeightSample(sample, breedName = 'Cobb 500') {
    const weights = (sample?.weightsG || []).map(Number).filter(w => Number.isFinite(w) && w > 0);
    const count = weights.length;
    if (!count) {
      return { count: 0, avgG: 0, minG: 0, maxG: 0, stdDevG: 0, cvPct: 0, uniformityPct: 0, tolerancePct: Number(sample?.tolerancePct || 10), targetWeightG: 0, variancePct: 0 };
    }
    const sum = weights.reduce((a, b) => a + b, 0);
    const avgG = sum / count;
    const minG = Math.min(...weights);
    const maxG = Math.max(...weights);
    const variance = count > 1 ? weights.reduce((s, w) => s + Math.pow(w - avgG, 2), 0) / (count - 1) : 0;
    const stdDevG = Math.sqrt(variance);
    const cvPct = avgG > 0 ? (stdDevG / avgG) * 100 : 0;
    const tolerancePct = Number(sample?.tolerancePct || 10);
    const lowBound = avgG * (1 - tolerancePct / 100);
    const highBound = avgG * (1 + tolerancePct / 100);
    const withinRange = weights.filter(w => w >= lowBound && w <= highBound).length;
    const uniformityPct = (withinRange / count) * 100;
    const target = getBreedTarget(breedName, Number(sample?.ageDays || 0));
    const variancePct = target.targetWeightG > 0 ? ((avgG - target.targetWeightG) / target.targetWeightG) * 100 : 0;

    return {
      count,
      avgG: Utils.round(avgG, 1),
      minG: Utils.round(minG, 1),
      maxG: Utils.round(maxG, 1),
      stdDevG: Utils.round(stdDevG, 1),
      cvPct: Utils.round(cvPct, 2),
      uniformityPct: Utils.round(uniformityPct, 1),
      tolerancePct,
      lowBoundG: Utils.round(lowBound, 1),
      highBoundG: Utils.round(highBound, 1),
      withinRange,
      targetWeightG: target.targetWeightG,
      variancePct: Utils.round(variancePct, 1),
      formulaNote: `التجانس = نسبة الطيور داخل نطاق ±${tolerancePct}% من متوسط العينة (${Utils.round(lowBound, 0)}–${Utils.round(highBound, 0)} جم)`
    };
  }

  function getCycleStats(db, c) {
    if (!c) {
      return {
        ageDays: 0, initialCount: 0, dead: 0, culling: 0, totalLost: 0, soldBirds: 0, soldWeightKg: 0,
        alive: 0, mortPct: 0, livabilityPct: 100, feedKg: 0, waterLiters: 0, waterFeedRatio: 0,
        avgWeightG: 0, targetWeightG: 0, weightVariancePct: 0,
        biomassKg: 0, liveStandingKg: 0, biologicalFCR: 0, economicFCR: 0, adjustedFCR: 0, fcr: 0, epef: 0,
        dailyFeedLastKg: 0, dailyFeedPerBirdG: 0,
        salesTotal: 0, otherRevenues: 0, totalRevenue: 0,
        chickCost: 0, feedConsumedCost: 0, feedPurchasedCost: 0, medCost: 0, energyCost: 0, laborCost: 0, otherOpex: 0, allocatedRent: 0,
        directCosts: 0, costPerKg: 0, estimatedOperationalResult: 0, netProfit: 0,
        reconciliationValid: true, formulas: {}
      };
    }

    const logs = getSortedActiveLogs(c);
    const recon = reconcileBirdCounts(db, c);
    const dead = recon.totalMortality;
    const culling = recon.totalCulling;
    const totalLost = recon.totalLost;
    const feedKg = Utils.round(logs.reduce((s, l) => s + Number(l.feedKg || 0), 0), 2);
    const waterLiters = Utils.round(logs.reduce((s, l) => s + Number(l.waterLiters || 0), 0), 1);

    // Latest weight from chronological logs OR latest weight sample
    const latestWtLog = [...logs].reverse().find(l => Number(l.avgWeightG || 0) > 0);
    const cycleSamples = (db.weightSamples || []).filter(ws => ws.cycleId === c.id).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const latestSample = cycleSamples[cycleSamples.length - 1];
    let avgWeightG = 42;
    if (latestSample && (!latestWtLog || latestSample.date >= latestWtLog.date)) {
      avgWeightG = analyzeWeightSample(latestSample, c.breed).avgG || 42;
    } else if (latestWtLog) {
      avgWeightG = Number(latestWtLog.avgWeightG);
    }

    const cycleSales = (db.sales || []).filter(s => !s.voided && s.cycleId === c.id);
    const soldBirds = recon.soldBirds;
    const soldWeightKg = Utils.round(cycleSales.filter(s => s.saleType === 'لحم فراخ').reduce((s, x) => s + Number(x.weightKg || 0), 0), 2);
    const alive = Math.max(0, recon.closingBirds);
    const initialCount = Number(c.initialCount || 0);
    const mortPct = initialCount > 0 ? Utils.round((totalLost / initialCount) * 100, 2) : 0;
    const livabilityPct = Utils.round(Math.max(0, 100 - mortPct), 2);

    // Fix: locked/closed cycles freeze ageDays at closedDate instead of decaying daily!
    const refEndDate = (c.locked || c.status === 'مغلقة') && c.closedDate ? c.closedDate : Utils.todayISO();
    const ageDays = Math.max(1, Utils.diffDays(c.startDate || Utils.todayISO(), refEndDate) + 1);

    const target = getBreedTarget(c.breed, ageDays);
    const weightVariancePct = target.targetWeightG > 0 ? Utils.round(((avgWeightG - target.targetWeightG) / target.targetWeightG) * 100, 1) : 0;

    const liveStandingKg = Utils.round((alive * avgWeightG) / 1000, 2);
    const biomassKg = Utils.round(liveStandingKg + soldWeightKg, 2);
    const initialBiomassKg = Utils.round((initialCount * 42) / 1000, 2);
    const netWeightGainKg = Math.max(0, biomassKg - initialBiomassKg);

    // Documented FCR Formulas:
    // 1. Economic FCR: Total Feed Consumed (kg) / Total Saleable Live Biomass (Standing + Sold kg)
    // 2. Biological FCR: Total Feed Consumed (kg) / Net Live Weight Gain (kg)
    // 3. Adjusted FCR (2.0 kg standard): Economic FCR - ((AvgWeightKg - 2.0) * 0.15)
    const economicFCR = biomassKg > 0 ? Utils.round(feedKg / biomassKg, 3) : 0;
    const biologicalFCR = netWeightGainKg > 0 ? Utils.round(feedKg / netWeightGainKg, 3) : economicFCR;
    const avgWeightKg = avgWeightG / 1000;
    const adjustedFCR = economicFCR > 0 ? Utils.round(economicFCR - ((avgWeightKg - 2.0) * 0.15), 3) : 0;
    const epef = (economicFCR > 0 && ageDays > 0) ? Utils.round(((livabilityPct * avgWeightKg) / (economicFCR * ageDays)) * 100, 1) : 0;

    const lastLog = logs[logs.length - 1];
    const dailyFeedLastKg = Number(lastLog?.feedKg || 0);
    const dailyFeedPerBirdG = alive > 0 ? Utils.round((dailyFeedLastKg * 1000) / alive, 1) : 0;
    const waterFeedRatio = feedKg > 0 ? Utils.round(waterLiters / feedKg, 2) : 0;

    // Financial Breakdown (separating stock-based feed consumption cost vs cash purchases!)
    const salesTotal = Utils.round(cycleSales.reduce((s, x) => s + Number(x.total || 0), 0), 2);
    const otherRevenues = Utils.round((db.revenues || []).filter(r => !r.voided && r.cycleId === c.id).reduce((s, x) => s + Number(x.amount || 0), 0), 2);
    const totalRevenue = Utils.round(salesTotal + otherRevenues, 2);

    const cyclePurchases = (db.purchases || []).filter(p => !p.voided && p.cycleId === c.id);
    const chickPurchases = cyclePurchases.filter(p => p.category === 'كتاكيت').reduce((s, x) => s + Number(x.total || 0), 0);
    const chickCost = Utils.round(chickPurchases > 0 ? chickPurchases : (initialCount * Number(c.chickPrice || 0)), 2);

    const feedPurchasedCost = Utils.round(cyclePurchases.filter(p => p.category === 'أعلاف').reduce((s, x) => s + Number(x.total || 0), 0), 2);
    const feedConsumedCost = Inventory ? Inventory.getCycleConsumedFeedCost(db, c.id) : 0;
    // Use MWAC consumed feed cost when feed is tracked in inventory; fallback to cycle feed purchases if not stock-linked
    const effectiveFeedCost = feedConsumedCost > 0 ? feedConsumedCost : feedPurchasedCost;

    const nonStockPurchases = cyclePurchases.filter(p => p.category !== 'كتاكيت' && p.category !== 'أعلاف').reduce((s, x) => s + Number(x.total || 0), 0);
    const cycleExpenses = (db.expenses || []).filter(e => !e.voided && e.cycleId === c.id && !e.isCapex);
    const medCost = Utils.round(
      nonStockPurchases +
      cycleExpenses.filter(e => String(e.category || '').includes('أدوية') || String(e.category || '').includes('تحصين')).reduce((s, x) => s + Number(x.amount || 0), 0),
      2
    );
    const energyFromLogs = (db.energyLogs || []).filter(e => e.cycleId === c.id).reduce((s, x) => s + Number(x.elecCost || 0) + Number(x.dieselCost || 0), 0);
    const energyFromExp = cycleExpenses.filter(e => String(e.category || '').includes('كهرباء') || String(e.category || '').includes('تدفئة')).reduce((s, x) => s + Number(x.amount || 0), 0);
    const energyCost = Utils.round(Math.max(energyFromLogs, energyFromExp), 2);

    const laborFromExp = cycleExpenses.filter(e => String(e.category || '').includes('رواتب') || String(e.category || '').includes('عمالة')).reduce((s, x) => s + Number(x.amount || 0), 0);
    const laborFromDaily = (db.dailyLabor || []).filter(l => !l.voided && l.cycleId === c.id).reduce((s, x) => s + Number(x.total || 0), 0);
    const laborCost = Utils.round(laborFromExp + laborFromDaily, 2);

    const otherOpex = Utils.round(
      cycleExpenses.filter(e => {
        const cat = String(e.category || '');
        return !cat.includes('أدوية') && !cat.includes('تحصين') && !cat.includes('كهرباء') && !cat.includes('تدفئة') && !cat.includes('رواتب') && !cat.includes('عمالة');
      }).reduce((s, x) => s + Number(x.amount || 0), 0),
      2
    );

    const allocatedRent = Utils.round(Number(c.allocatedRent || 0), 2);
    const directCosts = Utils.round(chickCost + effectiveFeedCost + medCost + energyCost + laborCost + otherOpex + allocatedRent, 2);
    const costPerKg = biomassKg > 0 ? Utils.round(directCosts / biomassKg, 2) : 0;
    const estimatedOperationalResult = Utils.round(totalRevenue - directCosts, 2);

    return {
      ageDays, initialCount, dead, culling, totalLost, soldBirds, soldWeightKg,
      alive, mortPct, livabilityPct, feedKg, waterLiters, waterFeedRatio,
      avgWeightG, targetWeightG: target.targetWeightG, weightVariancePct,
      biomassKg, liveStandingKg,
      biologicalFCR, economicFCR, adjustedFCR, fcr: economicFCR, epef,
      dailyFeedLastKg, dailyFeedPerBirdG, targetDailyFeedG: target.dailyFeedG,
      salesTotal, otherRevenues, totalRevenue,
      chickCost, feedConsumedCost, feedPurchasedCost, effectiveFeedCost,
      medCost, energyCost, laborCost, otherOpex, allocatedRent,
      directCosts, costPerKg, estimatedOperationalResult, netProfit: estimatedOperationalResult,
      reconciliationValid: recon.valid,
      formulas: {
        economicFCR: `${feedKg} كجم علف ÷ ${biomassKg} كجم وزن حي (قائم + مباع)`,
        biologicalFCR: `${feedKg} كجم علف ÷ ${Utils.round(netWeightGainKg, 2)} كجم صافي زيادة وزنية`,
        adjustedFCR: `FCR اقتصادي (${economicFCR}) − ((${Utils.round(avgWeightKg, 3)} − 2.000) × 0.15)`,
        epef: `((${livabilityPct}% حيوية × ${Utils.round(avgWeightKg, 3)} كجم) ÷ (${economicFCR} FCR × ${ageDays} يوم)) × 100`
      }
    };
  }

  function forecastCycle(db, cycle, opts = {}) {
    if (!cycle) return null;
    const st = getCycleStats(db, cycle);
    const targetHarvestAge = Number(opts.harvestAgeDays || 35);
    const remainingDays = Math.max(0, targetHarvestAge - st.ageDays);
    const dailyMortRatePct = Number(opts.dailyMortRatePct ?? (st.ageDays > 0 ? Math.min(0.35, Math.max(0.08, st.mortPct / st.ageDays)) : 0.15));
    const avgFeedPrice = Number(opts.feedPricePerKg || (() => {
      const feedItems = (db.items || []).filter(i => i.category === 'أعلاف' && Number(i.unitCost || 0) > 0);
      return feedItems.length ? feedItems.reduce((s, i) => s + Number(i.unitCost), 0) / feedItems.length : 22;
    })());

    // Adjust growth ratio vs breed standard
    const currentTarget = getBreedTarget(cycle.breed, st.ageDays);
    const growthRatio = currentTarget.targetWeightG > 0 ? Math.min(1.18, Math.max(0.80, st.avgWeightG / currentTarget.targetWeightG)) : 1.0;

    let simBirds = st.alive;
    let next7DaysFeedKg = 0;
    let totalRemainingFeedKg = 0;
    const dailyPlan = [];

    for (let d = 1; d <= Math.max(7, remainingDays); d++) {
      const futureAge = st.ageDays + d;
      const t = getBreedTarget(cycle.breed, futureAge);
      const expectedMort = Math.round(simBirds * (dailyMortRatePct / 100));
      simBirds = Math.max(0, simBirds - expectedMort);
      const dayFeedKg = Utils.round((simBirds * t.dailyFeedG * growthRatio) / 1000, 1);
      if (d <= 7) next7DaysFeedKg += dayFeedKg;
      if (d <= remainingDays) totalRemainingFeedKg += dayFeedKg;
      dailyPlan.push({
        ageDays: futureAge,
        date: Utils.addDaysISO(Utils.todayISO(), d),
        projectedBirds: simBirds,
        projectedWeightG: Utils.round(t.targetWeightG * growthRatio, 0),
        projectedFeedKg: dayFeedKg
      });
    }

    const harvestTarget = getBreedTarget(cycle.breed, targetHarvestAge);
    const expectedFinalBirds = remainingDays > 0 ? dailyPlan[remainingDays - 1].projectedBirds : st.alive;
    const expectedFinalAvgWeightG = Utils.round(harvestTarget.targetWeightG * growthRatio, 0);
    const expectedFinalLiveKg = Utils.round((expectedFinalBirds * expectedFinalAvgWeightG) / 1000 + st.soldWeightKg, 1);
    const expectedRemainingFeedCost = Utils.round(totalRemainingFeedKg * avgFeedPrice, 2);
    const extraDailyOpexPerDay = st.ageDays > 0 ? (st.energyCost + st.laborCost + st.otherOpex) / st.ageDays : 500;
    const expectedTotalCost = Utils.round(st.directCosts + expectedRemainingFeedCost + (extraDailyOpexPerDay * remainingDays), 2);
    const expectedCostPerKg = expectedFinalLiveKg > 0 ? Utils.round(expectedTotalCost / expectedFinalLiveKg, 2) : 0;

    const basePrice = Number(opts.marketPricePerKg || 76);
    const priceScenarios = [
      { label: 'سعر متحفظ', pricePerKg: Utils.round(basePrice * 0.92, 2) },
      { label: 'سعر متوقع (أساسي)', pricePerKg: basePrice },
      { label: 'سعر مرتفع', pricePerKg: Utils.round(basePrice * 1.08, 2) }
    ].map(sc => {
      const rev = Utils.round(expectedFinalLiveKg * sc.pricePerKg, 2);
      return { ...sc, revenue: rev, estResult: Utils.round(rev - expectedTotalCost, 2) };
    });

    return {
      cycleId: cycle.id,
      cycleName: cycle.name,
      breed: resolveBreedKey(cycle.breed),
      currentAgeDays: st.ageDays,
      targetHarvestAge,
      remainingDays,
      growthRatio: Utils.round(growthRatio, 3),
      next7DaysFeedKg: Utils.round(next7DaysFeedKg, 1),
      totalRemainingFeedKg: Utils.round(totalRemainingFeedKg, 1),
      expectedFinalBirds,
      expectedFinalAvgWeightG,
      expectedFinalLiveKg,
      expectedRemainingFeedCost,
      expectedTotalCost,
      expectedCostPerKg,
      uncertaintyPct: 8,
      priceScenarios,
      dailyPlan,
      assumptions: [
        `منحنى السلالة المرجعي: ${resolveBreedKey(cycle.breed)} مع معامل نمو فعلي (${Utils.round(growthRatio * 100, 1)}% من القياسي).`,
        `معدل نافق يومي مفترض: ${Utils.round(dailyMortRatePct, 2)}% يومياً حتى عمر ${targetHarvestAge} يوماً.`,
        `متوسط سعر العلف التقديري: ${Utils.fmtMoney(avgFeedPrice)}/كجم.`,
        'التوقعات تقديرية وتخضع لهامش عدم يقين ±8% حسب حرارة العنبر وجودة العلف وأسعار البورصة.'
      ]
    };
  }

  ERP.Production = {
    resolveBreedKey,
    getBreedTarget,
    getSortedActiveLogs,
    reconcileBirdCounts,
    analyzeWeightSample,
    getCycleStats,
    forecastCycle
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.Production;
})(typeof window !== 'undefined' ? window : globalThis);
