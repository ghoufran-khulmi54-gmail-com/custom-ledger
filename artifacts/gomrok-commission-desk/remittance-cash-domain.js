import { createRemittanceSummaryIndex } from './remittance-domain.js';
import { parseReportDate, getCurrentPeriods } from './partner-domain.js';
import { getExpensePaymentSource } from './daily-ledger-domain.js';

export function createRemittanceCashPositionIndex(
  dailyTransactions = [],
  sarafTransactions = [],
  remittanceReceipts = [],
) {
  const sarafDeductions = new Map();
  const receiptTotals = new Map();
  const fundedExpenseTotals = new Map();
  const partnerDrawTotals = new Map();

  for (const transaction of sarafTransactions) {
    if (transaction.transaction_type !== 'repayment' || transaction.currency === 'USD') continue;
    const key = String(transaction.remittance_id);
    sarafDeductions.set(key, (sarafDeductions.get(key) || 0) + (Number(transaction.amount) || 0));
  }

  for (const receipt of remittanceReceipts) {
    const key = String(receipt.remittance_id || '');
    const current = receiptTotals.get(key) || { amount: 0, count: 0 };
    current.amount += Number(receipt.amount) || 0;
    current.count += 1;
    receiptTotals.set(key, current);
  }

  for (const transaction of dailyTransactions) {
    if (transaction.transaction_type === 'partner_draw' &&
        getExpensePaymentSource(transaction) === 'remittance_cash') {
      const key = String(transaction.funding_remittance_id || '');
      partnerDrawTotals.set(key, (partnerDrawTotals.get(key) || 0) + (Number(transaction.amount) || 0));
      continue;
    }
    if (!['expense', 'border_advance'].includes(transaction.transaction_type) ||
        getExpensePaymentSource(transaction) !== 'remittance_cash') continue;
    const key = String(transaction.funding_remittance_id || '');
    fundedExpenseTotals.set(key, (fundedExpenseTotals.get(key) || 0) + (Number(transaction.amount) || 0));
  }

  function get(remittanceId, grossAmount) {
    const amount = Number(grossAmount) || 0;
    const sarafDeduction = sarafDeductions.get(String(remittanceId)) || 0;
    const remittanceKey = String(remittanceId || '');
    const receipts = receiptTotals.get(remittanceKey) || { amount: 0, count: 0 };
    const receivedFromSaraf = receipts.amount;
    const fundedExpensesPaid = remittanceKey ? fundedExpenseTotals.get(remittanceKey) || 0 : 0;
    const cashAfterSaraf = amount - sarafDeduction;
    const hasReceipts = receipts.count > 0;
    const fundedPartnerDrawsPaid = remittanceKey ? partnerDrawTotals.get(remittanceKey) || 0 : 0;

    return {
      grossAmount: amount,
      sarafDeduction,
      cashAfterSaraf,
      receivedFromSaraf,
      outstandingFromSaraf: hasReceipts ? cashAfterSaraf - receivedFromSaraf : null,
      receiptStatus: hasReceipts ? 'recorded' : 'not_recorded',
      fundedExpensesPaid,
      fundedPartnerDrawsPaid,
      availableCash: hasReceipts
        ? receivedFromSaraf - fundedExpensesPaid - fundedPartnerDrawsPaid
        : null,
    };
  }

  return { get };
}

export function calculateRemittanceCashPosition(
  remittanceId,
  grossAmount,
  dailyTransactions = [],
  sarafTransactions = [],
  remittanceReceipts = [],
) {
  return createRemittanceCashPositionIndex(
    dailyTransactions, sarafTransactions, remittanceReceipts,
  ).get(remittanceId, grossAmount);
}

export function calculateRemittanceCashPeriodReports({
  periods = getCurrentPeriods(),
  period,
  remittances = [],
  records = [],
  dailyTransactions = [],
  sarafTransactions = [],
  remittanceReceipts = [],
} = {}) {
  const reportPeriods = period ? [period] : [periods.week, periods.month];
  const summaryIndex = createRemittanceSummaryIndex(records, dailyTransactions);
  const cashPositionIndex = createRemittanceCashPositionIndex(
    dailyTransactions, sarafTransactions, remittanceReceipts,
  );
  const receiptsByRemittance = groupBy(
    remittanceReceipts, (receipt) => String(receipt.remittance_id || ''),
  );
  const repaymentsByRemittance = groupBy(
    sarafTransactions.filter((transaction) => transaction.transaction_type === 'repayment'),
    (transaction) => String(transaction.remittance_id || ''),
  );
  const fundedExpensesByRemittance = groupBy(
    dailyTransactions.filter((transaction) =>
      ['expense', 'border_advance'].includes(transaction.transaction_type) &&
      getExpensePaymentSource(transaction) === 'remittance_cash'),
    (transaction) => String(transaction.funding_remittance_id || ''),
  );
  const partnerDrawsByRemittance = groupBy(
    dailyTransactions.filter((transaction) =>
      transaction.transaction_type === 'partner_draw' &&
      getExpensePaymentSource(transaction) === 'remittance_cash'),
    (transaction) => String(transaction.funding_remittance_id || ''),
  );

  return reportPeriods.map((period) => {
    const rows = [];
    let received = 0;
    let sarafDeduction = 0;
    let borderConsumption = 0;
    let partnerDraws = 0;

    for (const remittance of remittances) {
      const remittanceKey = String(remittance.id || '');
      const remittanceRecords = summaryIndex.recordsFor(remittance.id);
      const remittanceDate = parseReportDate(remittance.remittance_date) ||
        remittanceRecords.map((record) => parseReportDate(record.remittance_date)).find(Boolean);
      const remittanceReceiptRows = receiptsByRemittance.get(remittanceKey) || [];
      const receivedInPeriod = remittanceReceiptRows
        .filter((receipt) => isDateInPeriod(receipt.transaction_date, period))
        .reduce((sum, receipt) => sum + (Number(receipt.amount) || 0), 0);
      const receiptStatus = remittanceReceiptRows.length ? 'recorded' : 'not_recorded';
      const sarafInPeriod = (repaymentsByRemittance.get(remittanceKey) || [])
        .filter((transaction) => isDateInPeriod(transaction.transaction_date, period))
        .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
      const fundedExpenses = (fundedExpensesByRemittance.get(remittanceKey) || [])
        .filter((transaction) => isDateInPeriod(transaction.transaction_date, period));
      const remittancePartnerDraws = (partnerDrawsByRemittance.get(remittanceKey) || [])
        .filter((transaction) => isDateInPeriod(transaction.transaction_date, period));
      const borderInPeriod = fundedExpenses
        .filter((transaction) => transaction.category === 'border_consumption')
        .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
      const fundedInPeriod = fundedExpenses
        .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
      const partnerDrawInPeriod = remittancePartnerDraws
        .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);

      const remittanceDateInPeriod = Boolean(remittanceDate && remittanceDate >= period.start && remittanceDate <= period.end);
      if (!receivedInPeriod && !sarafInPeriod && !fundedInPeriod && !partnerDrawInPeriod &&
          !(remittanceDateInPeriod && receiptStatus === 'not_recorded')) continue;

      const summary = summaryIndex.get(remittance);
      const cashPosition = cashPositionIndex.get(remittance.id, summary.totalAmount);
      received += receivedInPeriod;
      sarafDeduction += sarafInPeriod;
      borderConsumption += borderInPeriod;
      partnerDraws += partnerDrawInPeriod;
      rows.push({
        remittanceId: remittance.id,
        remittanceNumber: remittance.remittance_number || '',
        received: receivedInPeriod,
        receiptStatus,
        sarafDeduction: sarafInPeriod,
        borderConsumption: borderInPeriod,
        partnerDraws: partnerDrawInPeriod,
        currentAvailableCash: cashPosition.availableCash,
      });
    }

    return {
      period,
      rows,
      totals: { received, sarafDeduction, borderConsumption, partnerDraws },
    };
  });
}

function groupBy(rows, keyFor) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyFor(row);
    const group = groups.get(key) || [];
    group.push(row);
    groups.set(key, group);
  }
  return groups;
}

function isDateInPeriod(value, period) {
  const date = parseReportDate(value);
  return Boolean(date && date >= period.start && date <= period.end);
}
