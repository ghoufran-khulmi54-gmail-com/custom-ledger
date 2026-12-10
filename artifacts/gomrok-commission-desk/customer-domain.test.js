import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCustomerAccountSummary,
  calculateInvoicePaymentSummary,
  isCustomerPaymentAllowed,
} from './customer-domain.js';

test('invoice balance subtracts only payments linked to that invoice', () => {
  const summary = calculateInvoicePaymentSummary(
    { id: 'i1', amount: 500 },
    [
      { id: 'p1', transaction_type: 'customer_payment', customer_invoice_id: 'i1', amount: 120 },
      { id: 'p2', transaction_type: 'customer_payment', customer_invoice_id: 'i2', amount: 90 },
      { id: 'd1', transaction_type: 'income', amount: 40 },
    ],
  );
  assert.equal(summary.paid, 120);
  assert.equal(summary.outstanding, 380);
});

test('customer and vehicle summaries group invoices without changing vehicle profit', () => {
  const summary = calculateCustomerAccountSummary([
    { id: 'i1', customer_name: 'Customer A', vehicle_id: 'v1', amount: 500 },
    { id: 'i2', customer_name: 'customer a', vehicle_id: 'v1', amount: 300 },
    { id: 'i3', customer_name: 'Customer B', vehicle_id: 'v2', amount: 200 },
  ], [
    { id: 'p1', transaction_type: 'customer_payment', customer_invoice_id: 'i1', amount: 100 },
    { id: 'p2', transaction_type: 'customer_payment', customer_invoice_id: 'i2', amount: 300 },
  ]);

  assert.equal(summary.invoiced, 1000);
  assert.equal(summary.paid, 400);
  assert.equal(summary.outstanding, 600);
  assert.equal(summary.customers.length, 2);
  assert.equal(summary.customers.find((customer) => customer.key === 'customer a').outstanding, 400);
  assert.equal(summary.vehicles.find((vehicle) => vehicle.vehicleId === 'v1').outstanding, 400);
});

test('editing a payment excludes its current amount from the available invoice balance', () => {
  const summary = calculateInvoicePaymentSummary(
    { id: 'i1', amount: 500 },
    [{ id: 'p1', transaction_type: 'customer_payment', customer_invoice_id: 'i1', amount: 300 }],
    'p1',
  );
  assert.equal(summary.outstanding, 500);
  assert.equal(isCustomerPaymentAllowed(500, summary), true);
  assert.equal(isCustomerPaymentAllowed(500.01, summary), false);
});
