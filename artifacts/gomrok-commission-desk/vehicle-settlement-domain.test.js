import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRemittanceReceiptLimit,
  calculateVehicleSettlementRows,
} from './vehicle-settlement-domain.js';

test('remittance receipts are capped by gross less Saraf deductions and prior receipts', () => {
  const saraf = [{ transaction_type: 'repayment', remittance_id: 'r1', amount: 100 }];
  const receipts = [{ id: 'receipt-1', remittance_id: 'r1', amount: 250 }];
  assert.equal(calculateRemittanceReceiptLimit('r1', 500, saraf, receipts), 150);
  assert.equal(calculateRemittanceReceiptLimit('r1', 500, saraf, receipts, 'receipt-1'), 400);
});

test('grouped remittance deductions and receipts allocate evenly per vehicle', () => {
  const rows = calculateVehicleSettlementRows({
    records: [
      { id: 'v1', plate_number: 'A-1', customer_name: 'One', remittance_id: 'r1', remittance: 300 },
      { id: 'v2', plate_number: 'B-2', customer_name: 'Two', remittance_id: 'r1', remittance: 300 },
    ],
    remittances: [{ id: 'r1', remittance_number: '1049' }],
    sarafTransactions: [{ id: 's1', transaction_type: 'repayment', remittance_id: 'r1', amount: 100 }],
    receipts: [{ id: 'rct1', remittance_id: 'r1', amount: 300 }],
  });

  assert.deepEqual(rows.map((row) => ({
    plate: row.plateNumber,
    deduction: row.sarafDeduction,
    netDue: row.netDue,
    received: row.received,
    outstanding: row.outstanding,
    status: row.remittanceStatus,
  })), [
    { plate: 'A-1', deduction: 50, netDue: 250, received: 150, outstanding: 100, status: 'partial' },
    { plate: 'B-2', deduction: 50, netDue: 250, received: 150, outstanding: 100, status: 'partial' },
  ]);
});

test('equal allocation caps each vehicle at its available share and redistributes remainder', () => {
  const rows = calculateVehicleSettlementRows({
    records: [
      { id: 'v1', plate_number: 'A-1', remittance_id: 'r1', remittance: 10 },
      { id: 'v2', plate_number: 'B-2', remittance_id: 'r1', remittance: 90 },
    ],
    remittances: [{ id: 'r1', remittance_number: 'R-1' }],
    sarafTransactions: [{ transaction_type: 'repayment', remittance_id: 'r1', amount: 30 }],
    receipts: [{ remittance_id: 'r1', amount: 70 }],
  });
  const first = rows.find((row) => row.vehicleId === 'v1');
  const second = rows.find((row) => row.vehicleId === 'v2');
  assert.equal(first.sarafDeduction, 10);
  assert.equal(second.sarafDeduction, 20);
  assert.equal(first.received, 0);
  assert.equal(second.received, 70);
  assert.equal(first.outstanding, 0);
  assert.equal(second.outstanding, 0);
});

test('vehicles without remittance still show their separate customer invoice balance', () => {
  const [row] = calculateVehicleSettlementRows({
    records: [{ id: 'v1', plate_number: 'P-1', customer_name: 'Buyer', remittance: 0 }],
    customerInvoices: [{ id: 'inv1', vehicle_id: 'v1', customer_name: 'Buyer', amount: 200 }],
    dailyTransactions: [{
      id: 'pay1', transaction_type: 'customer_payment', customer_invoice_id: 'inv1', amount: 75,
    }],
  });
  assert.equal(row.remittanceStatus, 'not_applicable');
  assert.equal(row.customerInvoiced, 200);
  assert.equal(row.customerPaid, 75);
  assert.equal(row.customerOutstanding, 125);
  assert.equal(row.customerStatus, 'partial');
});
