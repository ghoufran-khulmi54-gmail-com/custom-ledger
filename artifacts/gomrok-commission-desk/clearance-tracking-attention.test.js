import assert from 'node:assert/strict';
import test from 'node:test';
import { collectClearanceAttention } from './clearance-tracking-attention.js';
import { storedDateToISO } from './shamsi-calendar-domain.js';

test('attention identifies missing documents, missing next actions, and overdue Shamsi targets', () => {
  const todayISO = storedDateToISO('1405/08/15');
  const rows = [
    {
      id: 'documents-and-overdue',
      status: 'waiting_documents',
      missing_documents: 'کاپی جواز',
      next_action: 'درخواست سند از مشتری',
      target_date: '۱۴۰۵/۰۸/۱۴',
    },
    {
      id: 'missing-next-action',
      status: 'action_required',
      missing_documents: '',
      next_action: '   ',
      target_date: '1405/08/16',
    },
    {
      id: 'waiting-documents-without-list',
      status: 'waiting_documents',
      missing_documents: '',
      next_action: 'فهرست اسناد را بگیرید',
      target_date: '',
    },
    {
      id: 'complete',
      status: 'in_progress',
      missing_documents: '',
      next_action: 'پیگیری از گمرک',
      target_date: '1405/08/16',
    },
    {
      id: 'cleared',
      status: 'cleared',
      missing_documents: 'ثبت تاریخی، نه هشدار فعال',
      next_action: '',
      target_date: '1405/08/14',
    },
    {
      id: 'archived',
      status: 'action_required',
      archived: true,
      missing_documents: 'ثبت بایگانی‌شده',
      next_action: '',
      target_date: '1405/08/14',
    },
  ];
  const original = structuredClone(rows);

  const attention = collectClearanceAttention(rows, todayISO);

  assert.deepEqual(attention.map(({ item }) => item.id), [
    'documents-and-overdue',
    'missing-next-action',
    'waiting-documents-without-list',
  ]);
  assert.deepEqual(attention[0].reasons.map(({ kind }) => kind), ['documents', 'overdue']);
  assert.equal(attention[0].documents, 'کاپی جواز');
  assert.deepEqual(attention[1].reasons.map(({ kind }) => kind), ['next-action']);
  assert.deepEqual(attention[2].reasons.map(({ kind }) => kind), ['documents']);
  assert.match(attention[2].reasons[0].detail, /نام سند ناقص/);
  assert.deepEqual(rows, original, 'building warnings must not modify saved cases');
});

test('attention returns no alerts for an empty list or non-array input', () => {
  assert.deepEqual(collectClearanceAttention([], '2026-11-06'), []);
  assert.deepEqual(collectClearanceAttention(null, '2026-11-06'), []);
});
