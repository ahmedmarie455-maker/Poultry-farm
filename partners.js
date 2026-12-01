(function (root) {
  'use strict';
  const ERP = (root.Mar3yERP = root.Mar3yERP || {});
  const Utils = ERP.Utils || (typeof require !== 'undefined' ? require('./utils.js') : null);

  /**
   * Partner Accounting Conventions (Explicit & Consistent):
   * Perspective: Partner Personal & Capital Account (Credit-Normal Liability/Equity Account).
   * - CREDIT (دائن — يزيد مستحقات/رأس مال الشريك لدى المزرعة):
   *     INITIAL_CAPITAL, ADDITIONAL_CAPITAL, DIRECT_EXPENSE_PAYMENT,
   *     DIRECT_PURCHASE_PAYMENT, PARTNER_LOAN, PROFIT_ALLOCATION, REFUNDABLE_DEPOSIT
   * - DEBIT (مدين — يُخفض رصيد الشريك أو يمثل مسحوبات/سدادات له):
   *     PARTNER_WITHDRAWAL, LOAN_REPAYMENT, PROFIT_DISTRIBUTION, CAPITAL_REPAYMENT
   * - ADJUSTMENT: positive amount = Credit, negative amount = Debit (or explicit direction field)
   *
   * Strict Separation Rule:
   * - Ownership Percentage (ownershipPct) is contractually fixed and NEVER changes on capital deposits.
   * - Profit-Sharing Percentage (profitSharePct) is configured independently from ownershipPct.
   * - Partner Loans (PARTNER_LOAN / LOAN_REPAYMENT) are Liabilities and NEVER inflate equity.
   * - Refundable Deposits (REFUNDABLE_DEPOSIT) are tracked separately from operating capital.
   */

  const PARTNER_TX_TYPES = {
    INITIAL_CAPITAL: { label: 'رأس مال تأسيسي', side: 'CREDIT', bucket: 'initialCapital', affectsCash: 'IN', group: 'equity' },
    ADDITIONAL_CAPITAL: { label: 'زيادة رأس مال إضافية', side: 'CREDIT', bucket: 'additionalCapital', affectsCash: 'IN', group: 'equity' },
    DIRECT_EXPENSE_PAYMENT: { label: 'سداد مصروف مباشر من الشريك', side: 'CREDIT', bucket: 'directPayments', affectsCash: 'NONE', group: 'current' },
    DIRECT_PURCHASE_PAYMENT: { label: 'سداد مشتريات مباشرة من الشريك', side: 'CREDIT', bucket: 'directPayments', affectsCash: 'NONE', group: 'current' },
    PARTNER_LOAN: { label: 'قرض شريك للمزرعة (التزام)', side: 'CREDIT', bucket: 'loansIn', affectsCash: 'IN', group: 'loan' },
    LOAN_REPAYMENT: { label: 'سداد قرض شريك', side: 'DEBIT', bucket: 'loanRepayments', affectsCash: 'OUT', group: 'loan' },
    PARTNER_WITHDRAWAL: { label: 'مسحوبات جاري شريك', side: 'DEBIT', bucket: 'withdrawals', affectsCash: 'OUT', group: 'current' },
    PROFIT_ALLOCATION: { label: 'تخصيص أرباح معتمدة للشريك', side: 'CREDIT', bucket: 'allocatedProfit', affectsCash: 'NONE', group: 'profit' },
    PROFIT_DISTRIBUTION: { label: 'توزيع / صرف أرباح نقداً', side: 'DEBIT', bucket: 'distributedProfit', affectsCash: 'OUT', group: 'profit' },
    REFUNDABLE_DEPOSIT: { label: 'تأمين مسترد (منفصل عن الملكية)', side: 'CREDIT', bucket: 'refundableDeposits', affectsCash: 'OPTIONAL', group: 'deposit' },
    CAPITAL_REPAYMENT: { label: 'رد جزء من رأس المال', side: 'DEBIT', bucket: 'capitalRepayments', affectsCash: 'OUT', group: 'equity' },
    ADJUSTMENT: { label: 'تسوية محاسبية موثقة', side: 'DYNAMIC', bucket: 'adjustments', affectsCash: 'NONE', group: 'adjustment' }
  };

  function getTxDebitCredit(tx) {
    const meta = PARTNER_TX_TYPES[tx.txType] || PARTNER_TX_TYPES.ADJUSTMENT;
    const amt = Number(tx.amount || 0);
    if (meta.side === 'CREDIT') return { debit: 0, credit: Math.abs(amt) };
    if (meta.side === 'DEBIT') return { debit: Math.abs(amt), credit: 0 };
    if (tx.direction === 'DEBIT' || amt < 0) return { debit: Math.abs(amt), credit: 0 };
    return { debit: 0, credit: Math.abs(amt) };
  }

  function getPartnerSummary(db, partnerId) {
    const p = (db.partners || []).find(x => x.id === partnerId);
    const txs = (db.partnerTx || []).filter(t => t.partnerId === partnerId && !t.voided);

    let initialCapital = 0, additionalCapital = 0, capitalRepayments = 0;
    let directPayments = 0, loansIn = 0, loanRepayments = 0;
    let withdrawals = 0, refundableDeposits = 0;
    let allocatedProfit = 0, distributedProfit = 0, adjustmentsNet = 0;

    txs.forEach(t => {
      const a = Number(t.amount || 0);
      switch (t.txType) {
        case 'INITIAL_CAPITAL': initialCapital += a; break;
        case 'ADDITIONAL_CAPITAL': additionalCapital += a; break;
        case 'CAPITAL_REPAYMENT': capitalRepayments += a; break;
        case 'DIRECT_EXPENSE_PAYMENT':
        case 'DIRECT_PURCHASE_PAYMENT': directPayments += a; break;
        case 'PARTNER_LOAN': loansIn += a; break;
        case 'LOAN_REPAYMENT': loanRepayments += a; break;
        case 'PARTNER_WITHDRAWAL': withdrawals += a; break;
        case 'REFUNDABLE_DEPOSIT': refundableDeposits += a; break;
        case 'PROFIT_ALLOCATION': allocatedProfit += a; break;
        case 'PROFIT_DISTRIBUTION': distributedProfit += a; break;
        case 'ADJUSTMENT': {
          const dc = getTxDebitCredit(t);
          adjustmentsNet += (dc.credit - dc.debit);
          break;
        }
      }
    });

    const totalCapitalContributed = Utils.round(initialCapital + additionalCapital - capitalRepayments, 2);
    const netLoansPayable = Utils.round(loansIn - loanRepayments, 2);
    const undistributedAllocatedProfit = Utils.round(allocatedProfit - distributedProfit, 2);

    // Current Account Balance (Credit - Debit across ALL partner accounts)
    // Payable to partner (>0) vs Owed by partner (<0)
    const currentAccountBalance = Utils.round(
      totalCapitalContributed + directPayments + netLoansPayable + refundableDeposits + undistributedAllocatedProfit - withdrawals + adjustmentsNet,
      2
    );
    // Non-equity current claim (payable to partner outside of permanent capital)
    const currentClaimsBalance = Utils.round(
      directPayments + netLoansPayable + refundableDeposits + undistributedAllocatedProfit - withdrawals + adjustmentsNet,
      2
    );

    const ownershipPct = Number(p?.ownershipPct || 0);
    const profitSharePct = Number(p?.profitSharePct ?? p?.ownershipPct ?? 0);

    return {
      partner: p || null,
      ownershipPct: Utils.round(ownershipPct, 2),
      profitSharePct: Utils.round(profitSharePct, 2),
      initialCapital: Utils.round(initialCapital, 2),
      additionalCapital: Utils.round(additionalCapital, 2),
      capitalRepayments: Utils.round(capitalRepayments, 2),
      totalCapitalContributed,
      directPayments: Utils.round(directPayments, 2),
      loansIn: Utils.round(loansIn, 2),
      loanRepayments: Utils.round(loanRepayments, 2),
      netLoansPayable,
      withdrawals: Utils.round(withdrawals, 2),
      refundableDeposits: Utils.round(refundableDeposits, 2),
      allocatedProfit: Utils.round(allocatedProfit, 2),
      distributedProfit: Utils.round(distributedProfit, 2),
      undistributedAllocatedProfit,
      adjustmentsNet: Utils.round(adjustmentsNet, 2),
      currentAccountBalance,
      currentClaimsBalance,
      payableToPartner: Math.max(0, currentAccountBalance),
      owedByPartner: Math.max(0, -currentAccountBalance),
      txCount: txs.length
    };
  }

  function validateOwnershipTotals(partners, allowUnallocated = false) {
    const ownershipSum = Utils.round((partners || []).reduce((s, p) => s + Number(p.ownershipPct || 0), 0), 2);
    const profitSum = Utils.round((partners || []).reduce((s, p) => s + Number(p.profitSharePct ?? 0), 0), 2);
    const unallocatedOwnership = Utils.round(100 - ownershipSum, 2);
    const unallocatedProfit = Utils.round(100 - profitSum, 2);
    const ownershipValid = allowUnallocated ? (ownershipSum <= 100.01 && ownershipSum >= 0) : (partners.length === 0 || Math.abs(ownershipSum - 100) <= 0.01);
    const profitValid = allowUnallocated ? (profitSum <= 100.01 && profitSum >= 0) : (partners.length === 0 || Math.abs(profitSum - 100) <= 0.01);
    return { ownershipSum, profitSum, unallocatedOwnership, unallocatedProfit, ownershipValid, profitValid };
  }

  function getPartnerLedger(db, partnerId, filters = {}) {
    const { fromDate = '', toDate = '', txType = '', search = '', includeVoided = false } = filters;
    const all = (db.partnerTx || [])
      .filter(t => t.partnerId === partnerId && (includeVoided || !t.voided))
      .sort((a, b) => {
        if (a.date !== b.date) return String(a.date).localeCompare(String(b.date));
        return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
      });

    let openingBalance = 0;
    let runningBalance = 0;
    const entries = [];
    const term = (search || '').trim().toLowerCase();

    all.forEach(t => {
      const dc = t.voided ? { debit: 0, credit: 0 } : getTxDebitCredit(t);
      const delta = dc.credit - dc.debit;

      if (fromDate && t.date < fromDate) {
        openingBalance = Utils.round(openingBalance + delta, 2);
        runningBalance = openingBalance;
        return;
      }
      if (toDate && t.date > toDate) return;

      runningBalance = Utils.round(runningBalance + delta, 2);

      if (txType && t.txType !== txType) return;
      if (term) {
        const hay = `${t.id} ${t.notes || ''} ${PARTNER_TX_TYPES[t.txType]?.label || ''} ${t.linkedRef || ''}`.toLowerCase();
        if (!hay.includes(term)) return;
      }

      entries.push({
        id: t.id,
        date: t.date,
        txType: t.txType,
        txTypeLabel: PARTNER_TX_TYPES[t.txType]?.label || t.txType,
        description: t.notes || PARTNER_TX_TYPES[t.txType]?.label || '-',
        debit: Utils.round(dc.debit, 2),
        credit: Utils.round(dc.credit, 2),
        runningBalance,
        linkedRef: t.linkedRef || '',
        linkedType: t.linkedType || '',
        accountMethod: t.accountMethod || 'مباشر',
        createdBy: t.createdBy || 'System',
        voided: !!t.voided,
        raw: t
      });
    });

    const totalDebit = Utils.round(entries.reduce((s, e) => s + e.debit, 0), 2);
    const totalCredit = Utils.round(entries.reduce((s, e) => s + e.credit, 0), 2);
    const closingBalance = entries.length ? entries[entries.length - 1].runningBalance : openingBalance;

    return { openingBalance, closingBalance, totalDebit, totalCredit, entries };
  }

  function getCapitalEvolutionSeries(db, partnerId = null) {
    const txs = (db.partnerTx || [])
      .filter(t => !t.voided && (!partnerId || t.partnerId === partnerId))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));

    const dates = [...new Set(txs.map(t => t.date))].sort();
    const partners = partnerId ? db.partners.filter(p => p.id === partnerId) : (db.partners || []);
    const series = partners.map(p => {
      let running = 0;
      const data = dates.map(dt => {
        txs.filter(t => t.partnerId === p.id && t.date === dt).forEach(t => {
          if (t.txType === 'INITIAL_CAPITAL' || t.txType === 'ADDITIONAL_CAPITAL') running += Number(t.amount || 0);
          else if (t.txType === 'CAPITAL_REPAYMENT') running -= Number(t.amount || 0);
        });
        return Utils.round(running, 2);
      });
      return { partnerId: p.id, name: p.name, data };
    });
    return { labels: dates, series };
  }

  ERP.Partners = {
    PARTNER_TX_TYPES,
    getTxDebitCredit,
    getPartnerSummary,
    validateOwnershipTotals,
    getPartnerLedger,
    getCapitalEvolutionSeries
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ERP.Partners;
})(typeof window !== 'undefined' ? window : globalThis);
