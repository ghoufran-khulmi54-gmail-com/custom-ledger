import test from 'node:test';
import assert from 'node:assert/strict';
import {
  describePendingParent,
  describeSyncFailure,
  hasRemittanceReceipts,
} from './sync-diagnostic-domain.js';

test('describes a queued vehicle by plate without exposing its id', () => {
  assert.equal(
    describePendingParent(
      [{ id: 'local-vehicle-123456', plate_number: '12-345', _pending_sync: true }],
      'local-vehicle-123456',
      { entityLabel: 'موتر', displayField: 'plate_number', displayLabel: 'پلیت' },
    ),
    'پلیت 12-345 — منتظر ارسال است',
  );
});

test('distinguishes a missing or conflicted parent', () => {
  const options = { entityLabel: 'حواله', displayField: 'remittance_number', displayLabel: 'حواله' };
  assert.equal(
    describePendingParent([], 'unknown-123456', options),
    'حواله …123456 — در این دستگاه پیدا نشد',
  );
  assert.equal(
    describePendingParent(
      [{ id: 'remit-1', remittance_number: '1049', _pending_sync: true, _sync_conflict: {} }],
      'remit-1',
      options,
    ),
    'حواله 1049 — تعارض دارد',
  );
});

test('reports a local parent with no valid server state', () => {
  assert.equal(
    describePendingParent(
      [{ id: 'local-1', remittance_number: '1049', _pending_sync: false }],
      'local-1',
      { entityLabel: 'حواله', displayField: 'remittance_number', displayLabel: 'حواله' },
    ),
    'حواله 1049 — شناسهٔ سروری معتبر نیست',
  );
});

test('shows a short sanitized reason for a failed sync', () => {
  assert.equal(
    describeSyncFailure({
      code: '42501',
      message: 'permission denied for https://example.supabase.co, user test@example.com',
    }),
    'ثبت‌های محلی محفوظ‌اند؛ همگام‌سازی ناکام شد (کد 42501)؛ علت: permission denied for نشانی سرویس user حساب کاربر',
  );
});

test('still gives a useful sync failure message when the error has no details', () => {
  assert.equal(
    describeSyncFailure(new Error('')),
    'ثبت‌های محلی محفوظ‌اند؛ همگام‌سازی ناکام شد',
  );
});

test('keeps a remittance when any receipt still references it', () => {
  assert.equal(hasRemittanceReceipts('rem-1', [{ remittance_id: 'rem-1' }]), true);
  assert.equal(hasRemittanceReceipts('rem-1', [{ remittance_id: 'rem-2' }]), false);
  assert.equal(hasRemittanceReceipts('', [{ remittance_id: '' }]), false);
});
