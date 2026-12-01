(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});
  const Utils = ERP.Utils || (typeof require !== 'undefined' ? require('./utils.js') : null);

  /**
   * Moving Weighted-Average Cost (MWAC) Chronological Replay Engine.
   *
   * Costing Policy (Documented):
   * - Every inventory item maintains an immutable openingQty and openingUnitCost.
   * - All active (non-voided) stock movements (Purchases, Daily Cycle Feed Consumption,
   *   and Manual Stock Adjustments/Damages/Physical Counts) are replayed strictly in
   *   chronological order (date ASC, eventPriority ASC, createdAt ASC).
   * - Inbound movements (PURCHASE, ADJUST_IN) recompute the moving weighted-average unit cost:
   *     newAvgCost = (runningQty * runningAvgCost + inQty * inUnitCost) / (runningQty + inQty)
   * - Outbound movements (CYCLE_FEED, ADJUST_OUT, DAMAGED, EXPIRED, MAINTENANCE_PART) consume
   *   stock at the exact current runningAvgCost at that moment in time, recording
   *   computedUnitCost & computedTotalCost on the movement ledger.
   * - Editing or voiding ANY historical purchase automatically recalculates all subsequent
   *   moving average costs and outbound consumption valuations with zero valuation drift.
   */

  function collectEventsForItem(db, itemId) {
    const events = [];

    // 1. Purchases (Inbound)
    (db.purchases || []).forEach(p => {
      if (p.voided || p.itemId !== itemId || Number(p.qty || 0) <= 0) return;
      events.push({
        id: `MOV-PUR-${p.id}`,
        refId: p.id,
        refType: 'purchase',
        date: p.date || Utils.todayISO(),
        createdAt: p.createdAt || ((p.date || '') + 'T09:00:00Z'),
        priority: 1, // Inbound purchases processed before same-day outbound consumption
        direction: 'IN',
        label: `شراء فاتورة ${p.id}`,
        qty: Number(p.qty),
        unitCost: Number(p.unitPrice || 0),
        cycleId: p.cycleId || ''
      });
    });

    // 2. Manual Stock Adjustments / Damages / Physical Counts (Excluding legacy auto-generated cycle feed rows)
    (db.stockTx || []).forEach(st => {
      if (st.voided || st.itemId !== itemId) return;
      if (st.source === 'cycle_log' || st.type === 'صرف علف دورة') return; // Derived live from cycle logs to prevent duplication!
      const isIn = st.direction === 'IN' || String(st.type || '').includes('إضافة') || String(st.type || '').includes('زيادة');
      events.push({
        id: st.id,
        refId: st.id,
        refType: 'stockTx',
        date: st.date || Utils.todayISO(),
        createdAt: st.createdAt || ((st.date || '') + 'T11:00:00Z'),
        priority: isIn ? 2 : 4,
        direction: isIn ? 'IN' : 'OUT',
        label: st.type || (isIn ? 'تسوية بالزيادة' : 'تسوية بالنقص'),
        qty: Math.abs(Number(st.qty || 0)),
        unitCost: st.unitCost !== undefined && st.unitCost !== null && st.unitCost !== '' ? Number(st.unitCost) : null,
        cycleId: st.cycleId || '',
        notes: st.notes || ''
      });
    });

    // 3. Cycle Daily Feed Consumption (Outbound — single source of truth from cycle.logs!)
    (db.cycles || []).forEach(c => {
      (c.logs || []).forEach(l => {
        if (l.voided || l.feedItemId !== itemId || Number(l.feedKg || 0) <= 0) return;
        events.push({
          id: `MOV-LOG-${l.id}`,
          refId: l.id,
          refType: 'dailyLog',
          date: l.date || Utils.todayISO(),
          createdAt: l.createdAt || ((l.date || '') + 'T16:00:00Z'),
          priority: 3,
          direction: 'OUT',
          label: `صرف علف: ${c.name}`,
          qty: Number(l.feedKg),
          unitCost: null,
          cycleId: c.id
        });
      });
    });

    events.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.priority !== b.priority) return a.priority - b.priority;
      return String(a.createdAt).localeCompare(String(b.createdAt));
    });
    return events;
  }

  function simulateItem(db, itemId, overrideEvents = null) {
    const it = (db.items || []).find(x => x.id === itemId);
    if (!it) return null;
    const events = overrideEvents || collectEventsForItem(db, itemId);

    let runningQty = Number(it.openingQty ?? 0);
    let runningCost = Number(it.openingUnitCost ?? it.unitCost ?? 0);
    let minRunningQty = runningQty;
    let totalConsumedCost = 0;
    const ledger = [];

    ledger.push({
      id: `OPEN-${it.id}`,
      date: 'افتتاحي',
      direction: 'OPEN',
      label: 'رصيد افتتاحي',
      qty: runningQty,
      unitCost: runningCost,
      totalCost: Utils.round(runningQty * runningCost, 2),
      balanceQty: Utils.round(runningQty, 3),
      movingAvgCost: Utils.round(runningCost, 4),
      balanceValue: Utils.round(runningQty * runningCost, 2)
    });

    for (const ev of events) {
      if (ev.direction === 'IN') {
        const inCost = ev.unitCost !== null ? ev.unitCost : runningCost;
        const prevVal = Math.max(0, runningQty) * runningCost;
        const inVal = ev.qty * inCost;
        const nextQty = runningQty + ev.qty;
        runningCost = nextQty > 0 ? (prevVal + inVal) / nextQty : inCost;
        runningQty = nextQty;
        ledger.push({
          ...ev,
          computedUnitCost: Utils.round(inCost, 4),
          computedTotalCost: Utils.round(inVal, 2),
          balanceQty: Utils.round(runningQty, 3),
          movingAvgCost: Utils.round(runningCost, 4),
          balanceValue: Utils.round(runningQty * runningCost, 2)
        });
      } else {
        const outCost = runningCost;
        const outVal = ev.qty * outCost;
        runningQty = runningQty - ev.qty;
        if (runningQty < minRunningQty) minRunningQty = runningQty;
        totalConsumedCost += outVal;
        ledger.push({
          ...ev,
          computedUnitCost: Utils.round(outCost, 4),
          computedTotalCost: Utils.round(outVal, 2),
          balanceQty: Utils.round(runningQty, 3),
          movingAvgCost: Utils.round(runningCost, 4),
          balanceValue: Utils.round(Math.max(0, runningQty) * runningCost, 2)
        });
      }
    }

    return {
      itemId,
      qty: Utils.round(runningQty, 3),
      unitCost: Utils.round(runningCost, 4),
      totalValue: Utils.round(Math.max(0, runningQty) * runningCost, 2),
      totalConsumedCost: Utils.round(totalConsumedCost, 2),
      minRunningQty: Utils.round(minRunningQty, 3),
      hasNegativeBreach: minRunningQty < -0.0001,
      ledger
    };
  }

  function recalculateItem(db, itemId) {
    const sim = simulateItem(db, itemId);
    if (!sim) return null;
    const it = db.items.find(x => x.id === itemId);
    if (it) {
      it.qty = sim.qty;
      it.unitCost = sim.unitCost;
      it._hasNegativeBreach = sim.hasNegativeBreach;
    }
    return sim;
  }

  function recalculateAll(db) {
    const results = {};
    (db.items || []).forEach(it => {
      results[it.id] = recalculateItem(db, it.id);
    });
    return results;
  }

  function validateStockAfterMutation(candidateDb, itemId) {
    if (!itemId) return { ok: true };
    const sim = simulateItem(candidateDb, itemId);
    if (!sim) return { ok: true };
    if (sim.hasNegativeBreach && !candidateDb.settings?.allowNegativeStock) {
      const it = candidateDb.items.find(x => x.id === itemId);
      return {
        ok: false,
        error: `العملية تؤدي إلى رصيد مخزني سالب للصنف "${it?.name || itemId}" (أدنى رصيد: ${sim.minRunningQty}). فعّل السماح بالمخزون السالب من الإعدادات أو راجع الكميات.`
      };
    }
    return { ok: true, sim };
  }

  function getTotalStockValue(db) {
    return Utils.round((db.items || []).reduce((s, i) => s + Math.max(0, Number(i.qty || 0)) * Number(i.unitCost || 0), 0), 2);
  }

  function getCycleConsumedFeedCost(db, cycleId) {
    let total = 0;
    (db.items || []).forEach(it => {
      const sim = simulateItem(db, it.id);
      if (!sim) return;
      sim.ledger.forEach(row => {
        if (row.refType === 'dailyLog' && row.cycleId === cycleId) {
          total += Number(row.computedTotalCost || 0);
        }
      });
    });
    return Utils.round(total, 2);
  }

  function getItemLedger(db, itemId) {
    const sim = simulateItem(db, itemId);
    return sim ? sim.ledger : [];
  }

  ERP.Inventory = {
    collectEventsForItem,
    simulateItem,
    recalculateItem,
    recalculateAll,
    validateStockAfterMutation,
    getTotalStockValue,
    getCycleConsumedFeedCost,
    getItemLedger
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.Inventory;
})(typeof window !== 'undefined' ? window : globalThis);
