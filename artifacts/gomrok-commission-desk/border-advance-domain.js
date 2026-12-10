const toCents = (value) => Math.round((Number(value) || 0) * 100);
const fromCents = (value) => Number((value / 100).toFixed(2));

export function getBorderAdvanceBalances(transactions = []) {
  const rows = Array.isArray(transactions) ? transactions : [];
  const advances = rows.filter((row) => row.transaction_type === 'border_advance');
  return advances.map((advance) => {
    const linked = rows.filter((row) =>
      String(row.advance_transaction_id || '') === String(advance.id));
    const expenseCents = linked
      .filter((row) => row.transaction_type === 'expense')
      .reduce((sum, row) => sum + toCents(row.amount), 0);
    const returnedCents = linked
      .filter((row) => row.transaction_type === 'border_advance_return')
      .reduce((sum, row) => sum + toCents(row.amount), 0);
    const amountCents = toCents(advance.amount);
    const outstandingCents = amountCents - expenseCents - returnedCents;
    return {
      advance,
      amount: fromCents(amountCents),
      expenseSettled: fromCents(expenseCents),
      returned: fromCents(returnedCents),
      outstanding: fromCents(outstandingCents),
      isSettled: outstandingCents <= 0,
    };
  });
}

export function getBorderAdvanceBalance(advanceId, transactions = [], excludedTransactionId = '') {
  const balance = getBorderAdvanceBalances(transactions).find((row) =>
    String(row.advance.id) === String(advanceId));
  if (!balance) return null;
  if (!excludedTransactionId) return balance;

  const excluded = transactions.find((row) => String(row.id) === String(excludedTransactionId));
  if (!excluded || String(excluded.advance_transaction_id || '') !== String(advanceId)) {
    return balance;
  }
  const restoredCents = toCents(excluded.amount);
  const expenseSettled = balance.expenseSettled -
    (excluded.transaction_type === 'expense' ? fromCents(restoredCents) : 0);
  const returned = balance.returned -
    (excluded.transaction_type === 'border_advance_return' ? fromCents(restoredCents) : 0);
  const outstanding = balance.outstanding + fromCents(restoredCents);
  return {
    ...balance,
    expenseSettled: Number(expenseSettled.toFixed(2)),
    returned: Number(returned.toFixed(2)),
    outstanding: Number(outstanding.toFixed(2)),
    isSettled: outstanding <= 0,
  };
}

export function isBorderAdvanceSettlementAllowed(amount, balance, tolerance = 0.005) {
  const value = Number(amount);
  return Number.isFinite(value) && value > 0 &&
    Number(balance?.outstanding) >= 0 &&
    value - Number(balance.outstanding) <= tolerance;
}
