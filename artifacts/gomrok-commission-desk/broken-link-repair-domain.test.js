import test from 'node:test';
import assert from 'node:assert/strict';
import {
  brokenLinkReferenceKey,
  findApprovedBrokenLinkCandidates,
  findRepairableBrokenLinkReferences,
  relinkApprovedBrokenLinkGroup,
  unlinkApprovedBrokenLinks,
} from './broken-link-repair-domain.js';

const state = () => ({
  records: [],
  remittances: [],
  sarafTransactions: [],
  dailyTransactions: [],
});

test('finds broken links across sync states without accepting parents that still exist', () => {
  const data = state();
  data.sarafTransactions = [
    { id: 's1', remittance_id: '00000000-0000-4000-8000-00000000a101', amount: 100, _pending_sync: true },
    { id: 's2', remittance_id: '00000000-0000-4000-8000-00000000a202', amount: 50, _pending_sync: true },
    { id: 's3', remittance_id: '00000000-0000-4000-8000-00000000a303', amount: 30, _pending_sync: false },
    { id: 's4', remittance_id: '00000000-0000-4000-8000-00000000a404', amount: 25, _pending_sync: true, _sync_conflict: {} },
  ];
  data.dailyTransactions = [
    { id: 'd1', vehicle_id: '00000000-0000-4000-8000-00000000b101', amount: 10, _pending_sync: true },
    { id: 'd2', vehicle_id: '00000000-0000-4000-8000-00000000b202', amount: 20, _pending_sync: true },
  ];
  data.remittances = [{
    id: '00000000-0000-4000-8000-00000000a202',
    _pending_sync: false,
  }];

  const references = findRepairableBrokenLinkReferences(data);
  assert.deepEqual(references.map(({ parentType, parentId }) => [parentType, parentId]), [
    ['remittance', '00000000-0000-4000-8000-00000000a101'],
    ['remittance', '00000000-0000-4000-8000-00000000a202'],
    ['remittance', '00000000-0000-4000-8000-00000000a303'],
    ['vehicle', '00000000-0000-4000-8000-00000000b101'],
    ['vehicle', '00000000-0000-4000-8000-00000000b202'],
  ]);

  const candidates = findApprovedBrokenLinkCandidates(data, {
    missingRemittanceIds: [
      '00000000-0000-4000-8000-00000000a101',
      '00000000-0000-4000-8000-00000000a303',
    ],
    missingVehicleIds: ['00000000-0000-4000-8000-00000000b101'],
  });
  assert.deepEqual(candidates.groups.map(({ parentId }) => parentId), [
    '00000000-0000-4000-8000-00000000a101',
    '00000000-0000-4000-8000-00000000a303',
    '00000000-0000-4000-8000-00000000b101',
  ]);
  assert.equal(candidates.total, 3);
});

test('does not flag references while their local parent is pending or conflicted', () => {
  const data = state();
  data.records = [{ id: 'vehicle-pending', _pending_sync: true }];
  data.remittances = [{ id: 'remittance-conflict', _sync_conflict: {} }];
  data.dailyTransactions = [
    { id: 'd1', vehicle_id: 'vehicle-pending', _pending_sync: true },
    { id: 'd2', funding_remittance_id: 'remittance-conflict', _pending_sync: true },
  ];
  assert.deepEqual(findRepairableBrokenLinkReferences(data), []);
});

test('repairs vehicle and remittance references without changing financial details', () => {
  const data = state();
  const saraf = {
    id: 's1',
    remittance_id: '00000000-0000-4000-8000-00000000a101',
    amount: 1250,
    transaction_type: 'repayment',
    transaction_date: '1405-07-15',
    description: 'ثبت بازپرداخت',
    _pending_sync: true,
  };
  const daily = {
    id: 'd1',
    vehicle_id: '00000000-0000-4000-8000-00000000b101',
    funding_remittance_id: '00000000-0000-4000-8000-00000000a101',
    amount: 200,
    transaction_date: '1405-07-15',
    description: 'مصرف مرز',
    _pending_sync: true,
  };
  data.sarafTransactions = [saraf];
  data.dailyTransactions = [daily];
  data.records = [{
    id: '00000000-0000-4000-8000-00000000b909',
    plate_number: 'BLH464',
    _pending_sync: false,
  }];
  data.remittances = [{
    id: '00000000-0000-4000-8000-00000000a909',
    remittance_number: 'H-909',
    _pending_sync: false,
  }];
  const options = {
    missingVehicleIds: ['00000000-0000-4000-8000-00000000b101'],
    missingRemittanceIds: ['00000000-0000-4000-8000-00000000a101'],
  };

  const vehicleGroup = findApprovedBrokenLinkCandidates(data, options).groups
    .find(({ parentType }) => parentType === 'vehicle');
  const vehicleResult = relinkApprovedBrokenLinkGroup(
    data,
    vehicleGroup,
    '00000000-0000-4000-8000-00000000b909',
    '2026-11-16T00:00:00.000Z',
  );
  const remittanceGroup = findApprovedBrokenLinkCandidates(data, options).groups
    .find(({ parentType }) => parentType === 'remittance');
  const remittanceResult = relinkApprovedBrokenLinkGroup(
    data,
    remittanceGroup,
    '00000000-0000-4000-8000-00000000a909',
    '2026-11-16T00:00:00.000Z',
  );

  assert.deepEqual(vehicleResult.rows, [daily]);
  assert.deepEqual(remittanceResult.rows, [saraf, daily]);
  assert.equal(daily.vehicle_id, '00000000-0000-4000-8000-00000000b909');
  assert.equal(saraf.remittance_id, '00000000-0000-4000-8000-00000000a909');
  assert.equal(daily.funding_remittance_id, '00000000-0000-4000-8000-00000000a909');
  assert.deepEqual(
    [saraf.amount, saraf.transaction_date, saraf.description],
    [1250, '1405-07-15', 'ثبت بازپرداخت'],
  );
  assert.deepEqual(
    [daily.amount, daily.transaction_date, daily.description],
    [200, '1405-07-15', 'مصرف مرز'],
  );
  assert.equal(saraf._pending_sync, true);
  assert.equal(daily._pending_sync, true);
});

test('groups mixed-case remittance UUIDs and relinks every ledger row', () => {
  const data = state();
  const missingRemittanceId = '00000000-0000-4000-8000-00000000a505';
  const replacementRemittanceId = '00000000-0000-4000-8000-00000000a909';
  const saraf = {
    id: 'saraf-mixed-case',
    remittance_id: missingRemittanceId,
    amount: 1250,
    transaction_date: '1405-07-15',
    description: 'ثبت بازپرداخت',
  };
  const daily = {
    id: 'daily-mixed-case',
    funding_remittance_id: missingRemittanceId.toUpperCase(),
    amount: 875,
    transaction_date: '1405-07-16',
    description: 'هزینه روزانه',
  };
  data.sarafTransactions = [saraf];
  data.dailyTransactions = [daily];
  data.remittances = [{ id: replacementRemittanceId, _pending_sync: false }];

  const candidates = findApprovedBrokenLinkCandidates(data, {
    missingRemittanceIds: [missingRemittanceId.toUpperCase()],
  });
  assert.equal(candidates.total, 1);
  assert.equal(candidates.groups[0].references.length, 2);
  assert.equal(candidates.sarafRemittanceLinks.length, 1);
  assert.equal(candidates.groups[0].references[0].collection, 'sarafTransactions');
  assert.equal(candidates.groups[0].references[1].collection, 'dailyTransactions');

  const result = relinkApprovedBrokenLinkGroup(
    data,
    candidates.groups[0],
    replacementRemittanceId,
    '2026-11-16T00:00:00.000Z',
  );

  assert.equal(result.rows.length, 2);
  assert.equal(saraf.remittance_id, replacementRemittanceId);
  assert.equal(daily.funding_remittance_id, replacementRemittanceId);
  assert.deepEqual(
    [saraf.amount, saraf.transaction_date, saraf.description],
    [1250, '1405-07-15', 'ثبت بازپرداخت'],
  );
  assert.deepEqual(
    [daily.amount, daily.transaction_date, daily.description],
    [875, '1405-07-16', 'هزینه روزانه'],
  );
});

test('groups mixed-case vehicle UUIDs across direct links and allocations', () => {
  const data = state();
  const missingVehicleId = '00000000-0000-4000-8000-00000000b505';
  const replacementVehicleId = '00000000-0000-4000-8000-00000000b909';
  const directExpense = {
    id: 'direct-lowercase',
    vehicle_id: missingVehicleId,
    amount: 325,
    transaction_date: '1405-07-18',
    description: 'Lowercase vehicle link',
  };
  const directPayment = {
    id: 'direct-uppercase',
    vehicle_id: missingVehicleId.toUpperCase(),
    amount: 940,
    transaction_date: '1405-07-21',
    description: 'Uppercase vehicle link',
  };
  const settlement = {
    id: 'mixed-case-allocations',
    vehicle_allocations: [
      { vehicle_id: missingVehicleId, amount: 65, note: 'lowercase allocation' },
      { vehicle_id: missingVehicleId.toUpperCase(), amount: 25, note: 'uppercase allocation' },
      { vehicle_id: replacementVehicleId, amount: 10, note: 'unrelated allocation' },
    ],
    amount: 100,
    transaction_date: '1405-07-22',
    description: 'Mixed-case settlement',
  };
  const unrelatedExpense = {
    id: 'unrelated-expense',
    vehicle_id: replacementVehicleId,
    amount: 145,
    transaction_date: '1405-07-23',
    description: 'Unrelated expense',
  };
  data.dailyTransactions = [directExpense, directPayment, settlement, unrelatedExpense];
  data.records = [{ id: replacementVehicleId, _pending_sync: false }];

  const candidates = findApprovedBrokenLinkCandidates(data, {
    missingVehicleIds: [missingVehicleId.toUpperCase()],
  });
  assert.equal(candidates.total, 1);
  assert.equal(candidates.groups[0].references.length, 4);
  assert.equal(candidates.dailyVehicleLinks.length, 4);

  const result = relinkApprovedBrokenLinkGroup(
    data,
    candidates.groups[0],
    replacementVehicleId,
    '2026-11-16T00:00:00.000Z',
  );

  assert.deepEqual(result.rows, [directExpense, directPayment, settlement]);
  assert.deepEqual(unrelatedExpense, {
    id: 'unrelated-expense',
    vehicle_id: replacementVehicleId,
    amount: 145,
    transaction_date: '1405-07-23',
    description: 'Unrelated expense',
  });
  assert.equal(directExpense.vehicle_id, replacementVehicleId);
  assert.equal(directPayment.vehicle_id, replacementVehicleId);
  assert.deepEqual(settlement.vehicle_allocations, [
    { vehicle_id: replacementVehicleId, amount: 65, note: 'lowercase allocation' },
    { vehicle_id: replacementVehicleId, amount: 25, note: 'uppercase allocation' },
    { vehicle_id: replacementVehicleId, amount: 10, note: 'unrelated allocation' },
  ]);
  assert.deepEqual(
    [directExpense.amount, directExpense.transaction_date, directExpense.description],
    [325, '1405-07-18', 'Lowercase vehicle link'],
  );
  assert.deepEqual(
    [directPayment.amount, directPayment.transaction_date, directPayment.description],
    [940, '1405-07-21', 'Uppercase vehicle link'],
  );
  assert.deepEqual(
    [settlement.amount, settlement.transaction_date, settlement.description],
    [100, '1405-07-22', 'Mixed-case settlement'],
  );
});

test('relinks approved references across UUID casing changes without accepting new rows', () => {
  const data = state();
  const missingVehicleId = '00000000-0000-4000-8000-00000000b101';
  const replacementVehicleId = '00000000-0000-4000-8000-00000000b909';
  const approvedExpense = {
    id: 'approved-expense',
    vehicle_id: missingVehicleId,
    amount: 325,
    transaction_date: '1405-07-18',
    description: 'Approved expense',
  };
  const laterExpense = {
    id: 'later-expense',
    vehicle_id: missingVehicleId,
    amount: 940,
    transaction_date: '1405-07-21',
    description: 'Added while relinking waited',
  };
  data.dailyTransactions = [approvedExpense];
  data.records = [{ id: replacementVehicleId, _pending_sync: false }];

  const group = findApprovedBrokenLinkCandidates(data, {
    missingVehicleIds: [missingVehicleId],
  }).groups[0];
  const approvedReferenceKeys = new Set(group.references.map(brokenLinkReferenceKey));
  approvedExpense.vehicle_id = missingVehicleId.toUpperCase();
  data.dailyTransactions.push(laterExpense);

  const result = relinkApprovedBrokenLinkGroup(
    data,
    group,
    replacementVehicleId,
    '2026-11-16T00:00:00.000Z',
    approvedReferenceKeys,
  );

  assert.deepEqual(result.rows, [approvedExpense]);
  assert.equal(approvedExpense.vehicle_id, replacementVehicleId);
  assert.equal(laterExpense.vehicle_id, missingVehicleId);
  assert.deepEqual(
    [laterExpense.amount, laterExpense.transaction_date, laterExpense.description],
    [940, '1405-07-21', 'Added while relinking waited'],
  );
  assert.deepEqual(
    [approvedExpense.amount, approvedExpense.transaction_date, approvedExpense.description],
    [325, '1405-07-18', 'Approved expense'],
  );
});

test('keeps differently-cased non-UUID parent IDs in separate groups', () => {
  const data = state();
  data.dailyTransactions = [
    { id: 'daily-upper', vehicle_id: 'Vehicle-A' },
    { id: 'daily-lower', vehicle_id: 'vehicle-a' },
  ];

  const groups = findRepairableBrokenLinkReferences(data);
  assert.deepEqual(groups.map(({ parentId }) => parentId), ['Vehicle-A', 'vehicle-a']);
});

test('relinks missing vehicle references inside vehicle allocations without changing allocations', () => {
  const data = state();
  const settlement = {
    id: 'd1',
    vehicle_allocations: [
      { vehicle_id: '00000000-0000-4000-8000-00000000b101', amount: 80 },
      { vehicle_id: '00000000-0000-4000-8000-00000000b202', amount: 20 },
    ],
    amount: 100,
    transaction_date: '1405-07-15',
    description: 'تسویه شریک',
    _pending_sync: true,
  };
  data.dailyTransactions = [settlement];
  data.records = [{
    id: '00000000-0000-4000-8000-00000000b909',
    _pending_sync: false,
  }];
  const group = findApprovedBrokenLinkCandidates(data, {
    missingVehicleIds: ['00000000-0000-4000-8000-00000000b101'],
  }).groups[0];

  relinkApprovedBrokenLinkGroup(data, group, '00000000-0000-4000-8000-00000000b909');

  assert.deepEqual(settlement.vehicle_allocations, [
    { vehicle_id: '00000000-0000-4000-8000-00000000b909', amount: 80 },
    { vehicle_id: '00000000-0000-4000-8000-00000000b202', amount: 20 },
  ]);
  assert.equal(settlement.amount, 100);
  assert.equal(settlement.transaction_date, '1405-07-15');
  assert.equal(settlement.description, 'تسویه شریک');
});

test('unlinks only direct confirmed missing references and preserves ledger values', () => {
  const data = state();
  const saraf = {
    id: 's1',
    remittance_id: '00000000-0000-4000-8000-00000000a101',
    amount: 1250,
    transaction_date: '1405-07-15',
    description: 'بازپرداخت',
    _pending_sync: true,
  };
  const daily = {
    id: 'd1',
    vehicle_id: '00000000-0000-4000-8000-00000000b101',
    amount: 200,
    transaction_date: '1405-07-15',
    description: 'مصرف',
    _pending_sync: true,
  };
  const settlement = {
    id: 'd2',
    vehicle_allocations: [{ vehicle_id: '00000000-0000-4000-8000-00000000b202', amount: 20 }],
    amount: 20,
    _pending_sync: true,
  };
  data.sarafTransactions = [saraf];
  data.dailyTransactions = [daily, settlement];

  const result = unlinkApprovedBrokenLinks(data, {
    missingVehicleIds: ['00000000-0000-4000-8000-00000000b101', '00000000-0000-4000-8000-00000000b202'],
    missingRemittanceIds: ['00000000-0000-4000-8000-00000000a101'],
  }, '2026-11-16T00:00:00.000Z');

  assert.equal(result.total, 2);
  assert.equal(saraf.remittance_id, null);
  assert.equal(daily.vehicle_id, null);
  assert.deepEqual(settlement.vehicle_allocations, [
    { vehicle_id: '00000000-0000-4000-8000-00000000b202', amount: 20 },
  ]);
  assert.deepEqual([saraf.amount, saraf.transaction_date, saraf.description], [1250, '1405-07-15', 'بازپرداخت']);
  assert.deepEqual([daily.amount, daily.transaction_date, daily.description], [200, '1405-07-15', 'مصرف']);
  assert.equal(saraf.updated_at, '2026-11-16T00:00:00.000Z');
  assert.equal(daily._pending_sync, true);
});

test('does not relink to a replacement that is not confirmed synced', () => {
  const data = state();
  const expense = {
    id: 'd1',
    vehicle_id: '00000000-0000-4000-8000-00000000b101',
    amount: 300,
    _pending_sync: true,
  };
  data.dailyTransactions = [expense];
  data.records = [
    { id: '00000000-0000-4000-8000-00000000b909', _pending_sync: true },
    { id: 'bad-id', _pending_sync: false },
  ];
  const group = findApprovedBrokenLinkCandidates(data, {
    missingVehicleIds: ['00000000-0000-4000-8000-00000000b101'],
  }).groups[0];

  assert.deepEqual(
    relinkApprovedBrokenLinkGroup(data, group, '00000000-0000-4000-8000-00000000b909').rows,
    [],
  );
  assert.equal(expense.vehicle_id, '00000000-0000-4000-8000-00000000b101');
});

test('groups mixed-case customer invoice UUIDs and relinks every payment unchanged', () => {
  const data = state();
  const missingInvoiceId = '00000000-0000-4000-8000-00000000c101';
  const replacementInvoiceId = '00000000-0000-4000-8000-00000000c909';
  const lowercasePayment = {
    id: 'payment-lowercase',
    transaction_type: 'customer_payment',
    customer_invoice_id: missingInvoiceId,
    amount: 450,
    transaction_date: '1405-07-15',
    description: 'پرداخت نخست',
    _pending_sync: true,
  };
  const uppercasePayment = {
    id: 'payment-uppercase',
    transaction_type: 'customer_payment',
    customer_invoice_id: missingInvoiceId.toUpperCase(),
    amount: 275,
    transaction_date: '1405-07-18',
    description: 'پرداخت دوم',
    _pending_sync: true,
  };
  data.dailyTransactions = [lowercasePayment, uppercasePayment];
  data.customerInvoices = [{
    id: replacementInvoiceId,
    invoice_number: 'INV-909',
    _pending_sync: false,
  }];

  const candidates = findApprovedBrokenLinkCandidates(data, {
    missingCustomerInvoiceIds: [missingInvoiceId],
  });
  assert.equal(candidates.total, 1);
  assert.equal(candidates.unlinkableTotal, 0);
  assert.equal(candidates.groups[0].references.length, 2);
  assert.deepEqual(candidates.invoicePaymentLinks.map(({ row }) => row), [
    lowercasePayment,
    uppercasePayment,
  ]);

  const result = relinkApprovedBrokenLinkGroup(
    data,
    candidates.groups[0],
    replacementInvoiceId,
    '2026-11-16T00:00:00.000Z',
  );
  assert.deepEqual(result.rows, [lowercasePayment, uppercasePayment]);
  assert.equal(lowercasePayment.customer_invoice_id, replacementInvoiceId);
  assert.equal(uppercasePayment.customer_invoice_id, replacementInvoiceId);
  assert.deepEqual(
    [lowercasePayment.amount, lowercasePayment.transaction_date, lowercasePayment.description],
    [450, '1405-07-15', 'پرداخت نخست'],
  );
  assert.deepEqual(
    [uppercasePayment.amount, uppercasePayment.transaction_date, uppercasePayment.description],
    [275, '1405-07-18', 'پرداخت دوم'],
  );

  const unlinkResult = unlinkApprovedBrokenLinks(data, {
    missingCustomerInvoiceIds: [replacementInvoiceId],
  });
  assert.equal(unlinkResult.total, 0);
  assert.equal(lowercasePayment.customer_invoice_id, replacementInvoiceId);
  assert.equal(uppercasePayment.customer_invoice_id, replacementInvoiceId);
});

test('relinks only invoice payments included in the approval snapshot', () => {
  const data = state();
  const missingInvoiceId = '00000000-0000-4000-8000-00000000d101';
  const replacementInvoiceId = '00000000-0000-4000-8000-00000000d909';
  const approvedPayment = {
    id: 'payment-approved-before-sync',
    transaction_type: 'customer_payment',
    customer_invoice_id: missingInvoiceId,
    amount: 450,
    transaction_date: '1405-08-17',
    description: 'پرداخت تأییدشده',
    _pending_sync: true,
  };
  const laterPayment = {
    id: 'payment-added-during-sync',
    transaction_type: 'customer_payment',
    customer_invoice_id: missingInvoiceId,
    amount: 275,
    transaction_date: '1405-08-18',
    description: 'پرداخت تازه',
    updated_at: '2026-11-09T00:00:00.000Z',
    _pending_sync: false,
  };
  data.dailyTransactions = [approvedPayment];
  data.customerInvoices = [{ id: replacementInvoiceId, _pending_sync: false }];

  const approvedGroup = findApprovedBrokenLinkCandidates(data, {
    missingCustomerInvoiceIds: [missingInvoiceId],
  }).groups[0];
  const approvedReferenceKeys = new Set(approvedGroup.references.map(brokenLinkReferenceKey));

  data.dailyTransactions.push(laterPayment);
  const refreshedGroup = findApprovedBrokenLinkCandidates(data, {
    missingCustomerInvoiceIds: [missingInvoiceId],
  }).groups[0];
  const result = relinkApprovedBrokenLinkGroup(
    data,
    refreshedGroup,
    replacementInvoiceId,
    '2026-11-16T00:00:00.000Z',
    approvedReferenceKeys,
  );

  assert.deepEqual(result.rows, [approvedPayment]);
  assert.equal(approvedPayment.customer_invoice_id, replacementInvoiceId);
  assert.deepEqual(
    [approvedPayment.amount, approvedPayment.transaction_date, approvedPayment.description],
    [450, '1405-08-17', 'پرداخت تأییدشده'],
  );
  assert.deepEqual(laterPayment, {
    id: 'payment-added-during-sync',
    transaction_type: 'customer_payment',
    customer_invoice_id: missingInvoiceId,
    amount: 275,
    transaction_date: '1405-08-18',
    description: 'پرداخت تازه',
    updated_at: '2026-11-09T00:00:00.000Z',
    _pending_sync: false,
  });
});

test('keeps payments for different missing invoices in separate repair groups', () => {
  const data = state();
  const firstMissingInvoiceId = '00000000-0000-4000-8000-00000000e101';
  const secondMissingInvoiceId = '00000000-0000-4000-8000-00000000e202';
  const replacementInvoiceId = '00000000-0000-4000-8000-00000000e909';
  const firstPayment = {
    id: 'payment-first-invoice-a',
    transaction_type: 'customer_payment',
    customer_invoice_id: firstMissingInvoiceId,
    amount: 450,
    transaction_date: '1405-08-20',
    description: 'پرداخت اول فاکتور نخست',
    _pending_sync: true,
  };
  const secondPayment = {
    id: 'payment-first-invoice-b',
    transaction_type: 'customer_payment',
    customer_invoice_id: firstMissingInvoiceId,
    amount: 275,
    transaction_date: '1405-08-21',
    description: 'پرداخت دوم فاکتور نخست',
    _pending_sync: true,
  };
  const otherInvoicePayment = {
    id: 'payment-second-invoice',
    transaction_type: 'customer_payment',
    customer_invoice_id: secondMissingInvoiceId,
    amount: 620,
    transaction_date: '1405-08-22',
    description: 'پرداخت فاکتور دوم',
    _pending_sync: false,
  };
  data.dailyTransactions = [firstPayment, secondPayment, otherInvoicePayment];
  data.customerInvoices = [{ id: replacementInvoiceId, _pending_sync: false }];

  const candidates = findApprovedBrokenLinkCandidates(data, {
    missingCustomerInvoiceIds: [firstMissingInvoiceId, secondMissingInvoiceId],
  });
  assert.equal(candidates.total, 2);
  assert.deepEqual(
    candidates.groups.map(({ parentId, references }) => [parentId, references.length]),
    [[firstMissingInvoiceId, 2], [secondMissingInvoiceId, 1]],
  );

  const firstInvoiceGroup = candidates.groups.find(({ parentId }) =>
    parentId === firstMissingInvoiceId);
  const result = relinkApprovedBrokenLinkGroup(
    data,
    firstInvoiceGroup,
    replacementInvoiceId,
    '2026-11-16T00:00:00.000Z',
  );

  assert.deepEqual(result.rows, [firstPayment, secondPayment]);
  assert.equal(firstPayment.customer_invoice_id, replacementInvoiceId);
  assert.equal(secondPayment.customer_invoice_id, replacementInvoiceId);
  assert.deepEqual(
    [firstPayment.amount, firstPayment.transaction_date, firstPayment.description],
    [450, '1405-08-20', 'پرداخت اول فاکتور نخست'],
  );
  assert.deepEqual(
    [secondPayment.amount, secondPayment.transaction_date, secondPayment.description],
    [275, '1405-08-21', 'پرداخت دوم فاکتور نخست'],
  );
  assert.deepEqual(otherInvoicePayment, {
    id: 'payment-second-invoice',
    transaction_type: 'customer_payment',
    customer_invoice_id: secondMissingInvoiceId,
    amount: 620,
    transaction_date: '1405-08-22',
    description: 'پرداخت فاکتور دوم',
    _pending_sync: false,
  });
});
