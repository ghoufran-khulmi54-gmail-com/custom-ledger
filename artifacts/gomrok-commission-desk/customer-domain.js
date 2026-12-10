export function calculateInvoicePaymentSummary(invoice, transactions = [], excludedTransactionId = '') {
  const paid = (Array.isArray(transactions) ? transactions : [])
    .filter((transaction) =>
      transaction.transaction_type === 'customer_payment' &&
      String(transaction.customer_invoice_id) === String(invoice?.id) &&
      String(transaction.id) !== String(excludedTransactionId))
    .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
  const amount = Number(invoice?.amount) || 0;
  return { invoice, amount, paid, outstanding: amount - paid };
}

export function calculateCustomerAccountSummary(invoices = [], transactions = []) {
  const invoiceRows = (Array.isArray(invoices) ? invoices : []).map((invoice) => ({
    ...calculateInvoicePaymentSummary(invoice, transactions),
    customerName: String(invoice.customer_name || '').trim(),
    vehicleId: invoice.vehicle_id || '',
  }));
  const customers = groupInvoices(invoiceRows, (invoice) => normalizeName(invoice.customerName));
  const vehicles = groupInvoices(invoiceRows.filter((invoice) => invoice.vehicleId), (invoice) => String(invoice.vehicleId));
  const totals = invoiceRows.reduce((summary, invoice) => {
    summary.invoiced += invoice.amount;
    summary.paid += invoice.paid;
    summary.outstanding += invoice.outstanding;
    return summary;
  }, { invoiced: 0, paid: 0, outstanding: 0 });
  return { ...totals, invoices: invoiceRows, customers, vehicles };
}

export function isCustomerPaymentAllowed(amount, invoiceSummary, tolerance = 0.005) {
  const value = Number(amount);
  return Number.isFinite(value) && value > 0 &&
    Number(invoiceSummary?.outstanding) > 0 &&
    value - Number(invoiceSummary.outstanding) <= tolerance;
}

function groupInvoices(invoices, getKey) {
  const groups = new Map();
  for (const invoice of invoices) {
    const key = getKey(invoice);
    if (!key) continue;
    const group = groups.get(key) || {
      key,
      customerName: invoice.customerName,
      vehicleId: invoice.vehicleId,
      invoiced: 0,
      paid: 0,
      outstanding: 0,
      invoiceCount: 0,
    };
    group.invoiced += invoice.amount;
    group.paid += invoice.paid;
    group.outstanding += invoice.outstanding;
    group.invoiceCount += 1;
    groups.set(key, group);
  }
  return [...groups.values()];
}

function normalizeName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}
