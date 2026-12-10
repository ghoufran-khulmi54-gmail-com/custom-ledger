export function calculateSarafLedger(transactions = []) {
  const advances = transactions
    .filter((item) => item.transaction_type === 'advance')
    .reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const repayments = transactions
    .filter((item) => item.transaction_type === 'repayment')
    .reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  return {
    advances,
    repayments,
    outstanding: Number((advances - repayments).toFixed(2)),
  };
}

export function calculateSarafLedgerByCurrency(transactions = [], currency = 'AFN') {
  return calculateSarafLedger(transactions.filter((item) =>
    currency === 'USD' ? item.currency === 'USD' : item.currency !== 'USD'));
}

export function getRemittanceSarafDeduction(remittanceId, transactions = [], currency = 'AFN') {
  return transactions
    .filter((item) => item.transaction_type === 'repayment'
      && String(item.remittance_id) === String(remittanceId)
      && (currency === 'USD' ? item.currency === 'USD' : item.currency !== 'USD'))
    .reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
}

export function getSarafRepaymentLimit(remittanceId, remittanceAmount, transactions = []) {
  const ledger = calculateSarafLedgerByCurrency(transactions, 'AFN');
  const remainingRemittance = Math.max(0, (Number(remittanceAmount) || 0) - getRemittanceSarafDeduction(remittanceId, transactions, 'AFN'));
  return Number(Math.max(0, Math.min(ledger.outstanding, remainingRemittance)).toFixed(2));
}
