import { parseReportDate, reportDateToISO } from './partner-domain.js';

export function calculateDailyLedgerSummary(transactions = []) {
  const entries = Array.isArray(transactions) ? transactions : [];
  const income = sumAmounts(entries.filter((item) =>
    item.transaction_type === 'income' || item.transaction_type === 'customer_payment'));
  const customerPayments = sumAmounts(entries.filter((item) => item.transaction_type === 'customer_payment'));
  const expenseEntries = entries.filter((item) => item.transaction_type === 'expense');
  const expenses = sumAmounts(expenseEntries);
  const cashExpenses = sumAmounts(expenseEntries.filter((item) =>
    !['saraf_deduction', 'border_advance'].includes(getExpensePaymentSource(item))));
  const sarafPaidExpenses = sumAmounts(expenseEntries.filter((item) => getExpensePaymentSource(item) === 'saraf_deduction'));
  const borderConsumption = sumAmounts(expenseEntries.filter((item) => item.category === 'border_consumption'));
  const settlements = sumAmounts(entries.filter((item) => item.transaction_type === 'partner_settlement'));
  const partnerDraws = sumAmounts(entries.filter((item) => item.transaction_type === 'partner_draw'));
  const advances = sumAmounts(entries.filter((item) => item.transaction_type === 'border_advance'));
  const advanceReturns = sumAmounts(entries.filter((item) => item.transaction_type === 'border_advance_return'));

  return {
    income,
    customerPayments,
    expenses,
    cashExpenses,
    sarafPaidExpenses,
    borderConsumption,
    settlements,
    partnerDraws,
    advances,
    advanceReturns,
    cashNet: income + advanceReturns - cashExpenses - settlements - partnerDraws - advances,
  };
}

export function calculateCashDrawerPosition({
  dailyTransactions = [],
  remittanceReceipts = [],
  date,
  currency = 'AFN',
} = {}) {
  const endDate = normalizeCashDate(date);
  const targetCurrency = currency === 'USD' ? 'USD' : 'AFN';
  if (!endDate) {
    return { currency: targetCurrency, openingBalance: 0, inflows: 0, outflows: 0, closingBalance: 0 };
  }

  let openingBalance = 0;
  let inflows = 0;
  let outflows = 0;

  const applyMovement = (movementDate, direction, amount) => {
    const normalizedDate = normalizeCashDate(movementDate);
    const value = Number(amount) || 0;
    if (!normalizedDate || normalizedDate > endDate || value <= 0) return;
    if (normalizedDate < endDate) {
      openingBalance += direction * value;
    } else if (direction > 0) {
      inflows += value;
    } else {
      outflows += value;
    }
  };

  for (const transaction of Array.isArray(dailyTransactions) ? dailyTransactions : []) {
    const transactionCurrency = transaction.currency === 'USD' ? 'USD' : 'AFN';
    if (transactionCurrency !== targetCurrency) continue;
    const amount = Number(transaction.amount) || 0;
    if (transaction.transaction_type === 'income' ||
        transaction.transaction_type === 'customer_payment') {
      applyMovement(transaction.transaction_date, 1, amount);
    } else if (transaction.transaction_type === 'border_advance_return') {
      applyMovement(transaction.transaction_date, 1, amount);
    } else if (transaction.transaction_type === 'border_advance' &&
        getExpensePaymentSource(transaction) !== 'saraf_deduction') {
      applyMovement(transaction.transaction_date, -1, amount);
    } else if (transaction.transaction_type === 'expense' &&
        !['saraf_deduction', 'border_advance'].includes(getExpensePaymentSource(transaction))) {
      applyMovement(transaction.transaction_date, -1, amount);
    } else if (transaction.transaction_type === 'partner_settlement') {
      applyMovement(transaction.transaction_date, -1, amount);
    } else if (transaction.transaction_type === 'partner_draw' &&
        getExpensePaymentSource(transaction) !== 'saraf_deduction') {
      applyMovement(transaction.transaction_date, -1, amount);
    }
  }

  // Recorded remittance receipts are real cash received; the remittance ledger is AFN-only.
  if (targetCurrency === 'AFN') {
    for (const receipt of Array.isArray(remittanceReceipts) ? remittanceReceipts : []) {
      applyMovement(receipt.transaction_date, 1, receipt.amount);
    }
  }

  return {
    currency: targetCurrency,
    openingBalance,
    inflows,
    outflows,
    closingBalance: openingBalance + inflows - outflows,
  };
}

export function getExpensePaymentSource(transaction = {}) {
  if (['company_cash', 'remittance_cash', 'saraf_deduction', 'border_advance'].includes(transaction.payment_source)) {
    return transaction.payment_source;
  }
  // Backward compatibility: older linked expenses came from remittance cash.
  return transaction.funding_remittance_id ? 'remittance_cash' : 'company_cash';
}

function normalizeCashDate(value) {
  const date = parseReportDate(value);
  return date ? reportDateToISO(date) : '';
}

export function getBorderConsumptionEntries(transactions = [], date = '') {
  const rows = Array.isArray(transactions) ? transactions : [];
  return rows
    .filter((item) =>
      item.transaction_type === 'expense' &&
      item.category === 'border_consumption' &&
      (!date || item.transaction_date === date))
    .slice()
    .sort((a, b) =>
      String(b.transaction_date || '').localeCompare(String(a.transaction_date || '')) ||
      String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

export function calculatePartnerSettlementBalance(companyProfit, partner, transactions = [], excludedTransactionId = '') {
  const earned = Math.max(0, (Number(companyProfit) || 0) * (Number(partner?.share_percent) || 0) / 100);
  const paid = (Array.isArray(transactions) ? transactions : [])
    .filter((transaction) =>
      transaction.transaction_type === 'partner_settlement' &&
      String(transaction.partner_id) === String(partner?.id) &&
      String(transaction.id) !== String(excludedTransactionId))
    .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
  const drawn = (Array.isArray(transactions) ? transactions : [])
    .filter((transaction) =>
      transaction.transaction_type === 'partner_draw' &&
      String(transaction.partner_id) === String(partner?.id) &&
      String(transaction.id) !== String(excludedTransactionId))
    .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);

  return { partner, earned, paid, drawn, outstanding: earned - paid - drawn };
}

export function isPartnerSettlementAllowed(amount, balance, tolerance = 0.005) {
  const value = Number(amount);
  return Number.isFinite(value) && value > 0 &&
    Number(balance?.outstanding) > 0 &&
    value - Number(balance.outstanding) <= tolerance;
}

export function getPartnerSettlementPayoutId(transaction) {
  if (transaction?.transaction_type !== 'partner_settlement') return '';
  return String(transaction.payout_group_id || transaction.id || '');
}

export function groupPartnerSettlementRows(transactions = []) {
  const result = [];
  const groups = new Map();
  const groupIndexes = new Map();
  for (const transaction of Array.isArray(transactions) ? transactions : []) {
    const payoutId = getPartnerSettlementPayoutId(transaction);
    if (!payoutId) {
      result.push(transaction);
      continue;
    }
    let group = groups.get(payoutId);
    if (!group) {
      group = [];
      groups.set(payoutId, group);
      groupIndexes.set(payoutId, result.length);
      result.push(null);
    }
    group.push(transaction);
  }

  for (const [payoutId, rows] of groups) {
    const primary = rows[0];
    if (rows.length === 1) {
      result[groupIndexes.get(payoutId)] = { ...primary, payout_group_id: payoutId };
      continue;
    }
    const allocations = rows.flatMap((row) => {
      if (Array.isArray(row.vehicle_allocations) && row.vehicle_allocations.length) {
        return row.vehicle_allocations.map((allocation) => ({
          vehicle_id: String(allocation.vehicle_id ?? allocation.vehicleId ?? ''),
          amount: Number(allocation.amount) || 0,
        }));
      }
      return row.vehicle_id
        ? [{ vehicle_id: String(row.vehicle_id), amount: Number(row.amount) || 0 }]
        : [];
    }).filter((allocation) => allocation.vehicle_id && allocation.amount > 0);
    result[groupIndexes.get(payoutId)] = {
      ...primary,
      payout_group_id: payoutId,
      amount: rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
      vehicle_id: allocations.length === 1 ? allocations[0].vehicle_id : null,
      vehicle_allocations: allocations.length > 1 ? allocations : null,
      _payout_row_ids: rows.map((row) => String(row.id)),
      _pending_sync: rows.some((row) => row._pending_sync),
      _sync_conflict: rows.find((row) => row._sync_conflict)?._sync_conflict,
    };
  }
  return result;
}

function sumAmounts(transactions) {
  return transactions.reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
}
