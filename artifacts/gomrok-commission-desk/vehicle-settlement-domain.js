import { calculateInvoicePaymentSummary } from './customer-domain.js';
import { getRemittanceSarafDeduction } from './saraf-domain.js';

const CENTS = 100;
const roundMoney = (value) => Math.round((Number(value) || 0) * CENTS);

export function calculateRemittanceReceiptLimit(
  remittanceId,
  grossAmount,
  sarafTransactions = [],
  receipts = [],
  excludedReceiptId = '',
) {
  const sarafDeduction = getRemittanceSarafDeduction(remittanceId, sarafTransactions);
  const received = (Array.isArray(receipts) ? receipts : [])
    .filter((receipt) =>
      String(receipt.remittance_id || '') === String(remittanceId || '') &&
      String(receipt.id || '') !== String(excludedReceiptId))
    .reduce((sum, receipt) => sum + (Number(receipt.amount) || 0), 0);
  return Math.max(0, Number(((Number(grossAmount) || 0) - sarafDeduction - received).toFixed(2)));
}

export function calculateVehicleSettlementRows({
  records = [],
  remittances = [],
  receipts = [],
  sarafTransactions = [],
  customerInvoices = [],
  dailyTransactions = [],
} = {}) {
  const groups = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    if (record.is_sample_record) continue;
    const remittanceId = String(record.remittance_id || '');
    if (!remittanceId) continue;
    if (!groups.has(remittanceId)) groups.set(remittanceId, []);
    groups.get(remittanceId).push(record);
  }

  const allocations = new Map();
  for (const [remittanceId, groupedRecords] of groups) {
    const stableRecords = groupedRecords.slice().sort((a, b) =>
      String(a.plate_number || a.id).localeCompare(String(b.plate_number || b.id)));
    const grossById = new Map(stableRecords.map((record) => [
      String(record.id),
      Math.max(0, roundMoney(record.remittance)),
    ]));
    const sarafAmount = getRemittanceSarafDeduction(remittanceId, sarafTransactions);
    const sarafById = allocateCappedEvenly(sarafAmount, stableRecords, grossById);
    const netDueById = new Map(stableRecords.map((record) => [
      String(record.id),
      Math.max(0, grossById.get(String(record.id)) - (sarafById.get(String(record.id)) || 0)),
    ]));
    const receiptAmount = (Array.isArray(receipts) ? receipts : [])
      .filter((receipt) => String(receipt.remittance_id || '') === remittanceId)
      .reduce((sum, receipt) => sum + (Number(receipt.amount) || 0), 0);
    const receivedById = allocateCappedEvenly(receiptAmount, stableRecords, netDueById);
    const remittance = (Array.isArray(remittances) ? remittances : [])
      .find((item) => String(item.id) === remittanceId);
    const remittanceNumber = remittance?.remittance_number ||
      stableRecords.find((record) => record.remittance_number)?.remittance_number || '';
    const hasReceiptHistory = (Array.isArray(receipts) ? receipts : [])
      .some((receipt) => String(receipt.remittance_id || '') === remittanceId);

    for (const record of stableRecords) {
      const id = String(record.id);
      const gross = (grossById.get(id) || 0) / CENTS;
      const sarafDeduction = (sarafById.get(id) || 0) / CENTS;
      const netDue = (netDueById.get(id) || 0) / CENTS;
      const received = (receivedById.get(id) || 0) / CENTS;
      const outstanding = Math.max(0, Number((netDue - received).toFixed(2)));
      allocations.set(id, {
        remittanceId,
        remittanceNumber,
        remittanceGross: gross,
        sarafDeduction,
        netDue,
        received,
        outstanding,
        remittanceStatus: !hasReceiptHistory && outstanding > 0
          ? 'not_recorded'
          : outstanding <= 0.005 ? 'settled' : received > 0 ? 'partial' : 'open',
      });
    }
  }

  const invoicesByVehicle = new Map();
  for (const invoice of Array.isArray(customerInvoices) ? customerInvoices : []) {
    const vehicleId = String(invoice.vehicle_id || '');
    if (!vehicleId) continue;
    if (!invoicesByVehicle.has(vehicleId)) invoicesByVehicle.set(vehicleId, []);
    invoicesByVehicle.get(vehicleId).push(invoice);
  }

  return (Array.isArray(records) ? records : [])
    .filter((record) => !record.is_sample_record)
    .map((record) => {
      const invoices = invoicesByVehicle.get(String(record.id)) || [];
      const invoiceTotals = invoices.reduce((totals, invoice) => {
        const summary = calculateInvoicePaymentSummary(invoice, dailyTransactions);
        totals.invoiced += summary.amount;
        totals.paid += summary.paid;
        totals.outstanding += summary.outstanding;
        return totals;
      }, { invoiced: 0, paid: 0, outstanding: 0 });
      const remittance = allocations.get(String(record.id)) || {
        remittanceId: '',
        remittanceNumber: '',
        remittanceGross: 0,
        sarafDeduction: 0,
        netDue: 0,
        received: 0,
        outstanding: 0,
        remittanceStatus: 'not_applicable',
      };
      const customerStatus = !invoices.length
        ? 'none'
        : invoiceTotals.outstanding <= 0.005
          ? 'settled'
          : invoiceTotals.paid > 0 ? 'partial' : 'open';
      return {
        vehicleId: record.id,
        plateNumber: record.plate_number || '',
        customerName: record.customer_name || '',
        ...remittance,
        customerInvoiceCount: invoices.length,
        customerInvoiced: Number(invoiceTotals.invoiced.toFixed(2)),
        customerPaid: Number(invoiceTotals.paid.toFixed(2)),
        customerOutstanding: Number(invoiceTotals.outstanding.toFixed(2)),
        customerStatus,
      };
    })
    .sort((a, b) => String(a.plateNumber).localeCompare(String(b.plateNumber)));
}

function allocateCappedEvenly(total, records, capacityById) {
  let remaining = Math.max(0, roundMoney(total));
  const result = new Map(records.map((record) => [String(record.id), 0]));
  let active = records.filter((record) => (capacityById.get(String(record.id)) || 0) > 0);

  while (remaining > 0 && active.length) {
    const baseShare = Math.floor(remaining / active.length);
    const extraCents = remaining % active.length;
    let allocatedThisRound = 0;
    active.forEach((record, index) => {
      const id = String(record.id);
      const room = Math.max(0, (capacityById.get(id) || 0) - (result.get(id) || 0));
      const requested = baseShare + (index < extraCents ? 1 : 0);
      const allocated = Math.min(room, requested);
      result.set(id, (result.get(id) || 0) + allocated);
      allocatedThisRound += allocated;
    });
    if (!allocatedThisRound) break;
    remaining -= allocatedThisRound;
    active = active.filter((record) =>
      (capacityById.get(String(record.id)) || 0) > (result.get(String(record.id)) || 0));
  }
  return result;
}
