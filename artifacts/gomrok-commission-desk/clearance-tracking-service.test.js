import assert from 'node:assert/strict';
import test from 'node:test';
import { createClearanceTrackingService } from './clearance-tracking-service.js';

const vehicleId = '22c69ab2-04e1-4c16-98d7-d3d9da0aa95d';
const userId = 'd72c6830-1c06-4cc2-9f39-e40f6c1b7211';
const ids = [
  '088cf61c-35a7-4203-bcb2-d90cad4ce192',
  '64550e80-c897-42d0-a079-4766b9fbc99a',
];

test('offline tracking save remains local and never calls Supabase', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: false },
  });
  try {
    const state = {
      records: [{ id: vehicleId, plate_number: '12345', container_number: 'ABCD1234567', _pending_sync: false }],
      clearanceTrackingCases: [],
      user: { id: userId },
      supabaseClient: { from() { throw new Error('Offline save must not call Supabase'); } },
    };
    let saved = 0;
    let idIndex = 0;
    const service = createClearanceTrackingService({
      state,
      saveLocal: () => { saved += 1; },
      createId: () => ids[idIndex++],
      now: () => '2026-11-04T09:00:00.000Z',
      canManage: () => true,
    });

    const result = await service.saveCase(vehicleId, {
      status: 'waiting_documents',
      missing_documents: 'Invoice',
      next_action: 'Request the document',
    });

    assert.equal(result.ok, true);
    assert.equal(result.pending, true);
    assert.equal(state.clearanceTrackingCases.length, 1);
    assert.equal(state.clearanceTrackingCases[0].vehicle_id, vehicleId);
    assert.equal(state.clearanceTrackingCases[0].tracking_code, ids[1]);
    assert.equal(state.clearanceTrackingCases[0].missing_documents, 'Invoice');
    assert.equal(state.clearanceTrackingCases[0]._pending_sync, true);
    assert.ok(saved >= 1);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else delete globalThis.navigator;
  }
});
