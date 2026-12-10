import assert from 'node:assert/strict';
import test from 'node:test';
import { BACKUP_FIELDS, createAccountingBackup, planBackupMerge } from './backup-domain.js';
import { DEFAULT_PARTNERS } from './partner-domain.js';

function makeState() {
  const state = Object.fromEntries(Object.keys(BACKUP_FIELDS).map((key) => [key, []]));
  state.partners = DEFAULT_PARTNERS.map((partner) => ({ ...partner }));
  return state;
}

test('tracking cases are included in backup and can be restored with vehicle links', () => {
  const state = makeState();
  const vehicleId = '22c69ab2-04e1-4c16-98d7-d3d9da0aa95d';
  const caseRow = {
    id: '088cf61c-35a7-4203-bcb2-d90cad4ce192',
    vehicle_id: vehicleId,
    vehicle_plate: '12345',
    container_number: 'ABCD1234567',
    status: 'waiting_documents',
    missing_documents: 'invoice, packing list',
    tracking_code: '64550e80-c897-42d0-a079-4766b9fbc99a',
    archived: false,
  };
  state.records = [{ id: vehicleId, plate_number: '12345', customer_name: 'Sample' }];
  state.clearanceTrackingCases = [caseRow];

  const backup = createAccountingBackup(state);
  assert.deepEqual(backup.data.clearanceTrackingCases, [caseRow]);

  const plan = planBackupMerge(makeState(), backup);
  assert.deepEqual(plan.merged.clearanceTrackingCases, [{ ...caseRow, _pending_sync: true }]);
});

test('older backups without tracking cases remain importable', () => {
  const state = makeState();
  const legacyBackup = createAccountingBackup(state);
  delete legacyBackup.data.clearanceTrackingCases;

  const plan = planBackupMerge(state, legacyBackup);
  assert.deepEqual(plan.merged.clearanceTrackingCases, []);
});

test('archived tracking cases remain restorable after their vehicle link is removed', () => {
  const state = makeState();
  state.clearanceTrackingCases = [{
    id: '088cf61c-35a7-4203-bcb2-d90cad4ce192',
    vehicle_id: null,
    vehicle_plate: '12345',
    status: 'waiting_documents',
    missing_documents: '',
    tracking_code: '64550e80-c897-42d0-a079-4766b9fbc99a',
    archived: true,
  }];

  const plan = planBackupMerge(makeState(), createAccountingBackup(state));
  assert.deepEqual(plan.merged.clearanceTrackingCases, [
    { ...state.clearanceTrackingCases[0], _pending_sync: true },
  ]);
});
