import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocatePartnerSettlementProportionally,
  buildFullPartnerSettlementPlan,
  calculateVehicleSettlementBalances,
  getPartnerSettlementVehicleAllocations,
} from './partner-settlement-allocation-domain.js';
import { calculatePartnerSettlementBalance } from './daily-ledger-domain.js';

test('vehicle share balances add up to the same aggregate share, including loss vehicles', () => {
  const partner = { id: 'p1', share_percent: 52 };
  const balances = calculateVehicleSettlementBalances(partner, [
    { id: 'car-a', netProfit: 1000 },
    { id: 'car-b', netProfit: 500 },
    { id: 'car-loss', netProfit: -300 },
  ]);

  assert.deepEqual(balances.map(({ vehicleId, earned, outstanding }) => ({
    vehicleId,
    earned: Number(earned.toFixed(2)),
    outstanding: Number(outstanding.toFixed(2)),
  })), [
    { vehicleId: 'car-a', earned: 416, outstanding: 416 },
    { vehicleId: 'car-b', earned: 208, outstanding: 208 },
    { vehicleId: 'car-loss', earned: 0, outstanding: 0 },
  ]);
  assert.equal(Number(balances.reduce((sum, row) => sum + row.earned, 0).toFixed(2)), 624);
});

test('linked partner settlements reduce only the matching vehicle share', () => {
  const balances = calculateVehicleSettlementBalances(
    { id: 'p1', share_percent: 50 },
    [
      { id: 'car-a', netProfit: 1000 },
      { id: 'car-b', netProfit: 1000 },
    ],
    [
      { id: 'paid-a', partner_id: 'p1', vehicle_id: 'car-a', transaction_type: 'partner_settlement', amount: 100 },
      { id: 'paid-other', partner_id: 'p2', vehicle_id: 'car-b', transaction_type: 'partner_settlement', amount: 50 },
    ],
  );

  assert.deepEqual(balances.map(({ vehicleId, earned, paid, outstanding }) => ({
    vehicleId, earned, paid, outstanding,
  })), [
    { vehicleId: 'car-a', earned: 500, paid: 100, outstanding: 400 },
    { vehicleId: 'car-b', earned: 500, paid: 0, outstanding: 500 },
  ]);
});

test('partner draws reduce the same partner share proportionally across vehicles', () => {
  const partner = { id: 'p1', share_percent: 50 };
  const transactions = [
    { id: 'paid-a', partner_id: 'p1', vehicle_id: 'car-a', transaction_type: 'partner_settlement', amount: 100 },
    { id: 'draw-1', partner_id: 'p1', transaction_type: 'partner_draw', amount: 300 },
  ];
  const balances = calculateVehicleSettlementBalances(partner, [
    { id: 'car-a', netProfit: 1000 },
    { id: 'car-b', netProfit: 1000 },
  ], transactions);
  const partnerBalance = calculatePartnerSettlementBalance(2000, partner, transactions);

  assert.deepEqual(balances.map(({ vehicleId, paid, drawn, outstanding }) => ({
    vehicleId,
    paid,
    drawn: Number(drawn.toFixed(2)),
    outstanding: Number(outstanding.toFixed(2)),
  })), [
    { vehicleId: 'car-a', paid: 100, drawn: 133.33, outstanding: 266.67 },
    { vehicleId: 'car-b', paid: 0, drawn: 166.67, outstanding: 333.33 },
  ]);
  assert.equal(Number(balances.reduce((sum, row) => sum + row.outstanding, 0).toFixed(2)),
    Number(partnerBalance.outstanding.toFixed(2)));
});

test('one existing payout can retain its total while being attributed to multiple vehicles', () => {
  const partner = { id: 'p1', share_percent: 50 };
  const payout = {
    id: 'old-payout',
    partner_id: 'p1',
    transaction_type: 'partner_settlement',
    amount: 200,
    vehicle_allocations: [
      { vehicle_id: 'car-a', amount: 150 },
      { vehicle_id: 'car-b', amount: 50 },
    ],
  };
  const partnerBalanceBefore = calculatePartnerSettlementBalance(1000, partner, [payout]);
  payout.vehicle_allocations = [
    { vehicle_id: 'car-a', amount: 150 },
    { vehicle_id: 'car-b', amount: 50 },
  ];
  const partnerBalanceAfter = calculatePartnerSettlementBalance(1000, partner, [payout]);
  const balances = calculateVehicleSettlementBalances(
    partner,
    [{ id: 'car-a', netProfit: 1000 }, { id: 'car-b', netProfit: 1000 }],
    [payout],
  );

  assert.equal(payout.amount, 200);
  assert.equal(payout.vehicle_id, undefined);
  assert.deepEqual(partnerBalanceAfter, partnerBalanceBefore);
  assert.deepEqual(getPartnerSettlementVehicleAllocations(payout), [
    { vehicleId: 'car-a', amount: 150 },
    { vehicleId: 'car-b', amount: 50 },
  ]);
  assert.deepEqual(balances.map(({ vehicleId, paid, outstanding }) => ({
    vehicleId, paid, outstanding,
  })), [
    { vehicleId: 'car-a', paid: 150, outstanding: 350 },
    { vehicleId: 'car-b', paid: 50, outstanding: 450 },
  ]);
});

test('single-vehicle legacy links remain compatible with allocation reads', () => {
  assert.deepEqual(getPartnerSettlementVehicleAllocations({
    vehicle_id: 'car-a',
    amount: 125,
  }), [{ vehicleId: 'car-a', amount: 125 }]);
});

test('proportional allocation preserves the exact payout and clears selected shares', () => {
  const balances = [
    { vehicleId: 'car-a', outstanding: 300 },
    { vehicleId: 'car-b', outstanding: 100 },
  ];

  assert.deepEqual(allocatePartnerSettlementProportionally(200, balances), [
    { vehicleId: 'car-a', amount: 150 },
    { vehicleId: 'car-b', amount: 50 },
  ]);
  assert.deepEqual(allocatePartnerSettlementProportionally(400, balances), [
    { vehicleId: 'car-a', amount: 300 },
    { vehicleId: 'car-b', amount: 100 },
  ]);
});

test('cent rounding is deterministic and does not overpay any vehicle', () => {
  const allocations = allocatePartnerSettlementProportionally(1, [
    { vehicleId: 'car-a', outstanding: 0.34 },
    { vehicleId: 'car-b', outstanding: 0.33 },
    { vehicleId: 'car-c', outstanding: 0.33 },
  ]);

  assert.deepEqual(allocations, [
    { vehicleId: 'car-a', amount: 0.34 },
    { vehicleId: 'car-b', amount: 0.33 },
    { vehicleId: 'car-c', amount: 0.33 },
  ]);
});

test('allocation rejects duplicate IDs, empty balances, and overpayment', () => {
  assert.throws(() => allocatePartnerSettlementProportionally(1, []), /exceeds/);
  assert.throws(() => allocatePartnerSettlementProportionally(1, [
    { vehicleId: 'car-a', outstanding: 0.5 },
  ]), /exceeds/);
  assert.throws(() => allocatePartnerSettlementProportionally(1, [
    { vehicleId: 'car-a', outstanding: 1 },
    { vehicleId: 'car-a', outstanding: 1 },
  ]), /unique IDs/);
});

test('full settlement plan covers every partner and vehicle balance exactly', () => {
  const plan = buildFullPartnerSettlementPlan([
    {
      partner: { id: 'p1', name: 'غفران' },
      outstanding: 400,
      vehicleBalances: [
        { vehicleId: 'car-a', outstanding: 300 },
        { vehicleId: 'car-b', outstanding: 100 },
      ],
    },
    {
      partner: { id: 'p2', name: 'شریک دوم' },
      outstanding: 0,
      vehicleBalances: [{ vehicleId: 'car-a', outstanding: 0 }],
    },
    {
      partner: { id: 'p3', name: 'شریک سوم' },
      outstanding: 60,
      vehicleBalances: [{ vehicleId: 'car-b', outstanding: 60 }],
    },
  ]);

  assert.equal(plan.ready, true);
  assert.equal(plan.total, 460);
  assert.deepEqual(plan.issues, []);
  assert.deepEqual(plan.settlements, [
    {
      partnerId: 'p1',
      partnerName: 'غفران',
      amount: 400,
      vehicleAllocations: [
        { vehicleId: 'car-a', amount: 300 },
        { vehicleId: 'car-b', amount: 100 },
      ],
    },
    {
      partnerId: 'p3',
      partnerName: 'شریک سوم',
      amount: 60,
      vehicleAllocations: [{ vehicleId: 'car-b', amount: 60 }],
    },
  ]);
});

test('full settlement plan refuses to zero accounts when partner and vehicle balances differ', () => {
  const plan = buildFullPartnerSettlementPlan([{
    partner: { id: 'p1', name: 'غفران' },
    outstanding: 400,
    vehicleBalances: [{ vehicleId: 'car-a', outstanding: 390 }],
  }]);

  assert.equal(plan.ready, false);
  assert.equal(plan.total, 0);
  assert.deepEqual(plan.settlements, []);
  assert.deepEqual(plan.issues, [{
    partnerId: 'p1',
    partnerName: 'غفران',
    code: 'BALANCE_MISMATCH',
    partnerOutstanding: 400,
    vehicleOutstanding: 390,
  }]);
});

test('full settlement plan refuses negative balances instead of hiding overpayments', () => {
  const plan = buildFullPartnerSettlementPlan([{
    partner: { id: 'p1', name: 'غفران' },
    outstanding: -5,
    vehicleBalances: [{ vehicleId: 'car-a', outstanding: 0 }],
  }]);

  assert.equal(plan.ready, false);
  assert.deepEqual(plan.issues.map(({ code }) => code), ['OVERPAID_PARTNER']);
});

test('full settlement distinguishes an advance beyond the current share from an overpayment', () => {
  const plan = buildFullPartnerSettlementPlan([{
    partner: { id: 'p1', name: 'غفران' },
    outstanding: -20,
    drawn: 80,
    vehicleBalances: [{ vehicleId: 'car-a', outstanding: 0 }],
  }]);

  assert.equal(plan.ready, false);
  assert.deepEqual(plan.issues, [{
    partnerId: 'p1',
    partnerName: 'غفران',
    code: 'ADVANCE_EXCEEDS_SHARE',
    partnerOutstanding: -20,
    vehicleOutstanding: 0,
    drawn: 80,
  }]);
});
