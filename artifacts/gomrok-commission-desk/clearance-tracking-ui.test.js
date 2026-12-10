import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const indexHtml = await readFile(new URL('./index.html', import.meta.url), 'utf8');
const publicHtml = await readFile(new URL('./track.html', import.meta.url), 'utf8');
const publicClient = await readFile(new URL('./public-tracking.js', import.meta.url), 'utf8');
const internalView = await readFile(new URL('./clearance-tracking-view.js', import.meta.url), 'utf8');

test('tracking is reachable from desktop and mobile navigation', () => {
  assert.match(indexHtml, /view=tracking/);
  assert.match(indexHtml, /data-mobile-tab="tracking"/);
  assert.match(indexHtml, /id="clearanceTrackingRoot"/);
});

test('public tracking page is unlisted and calls only the safe RPC', () => {
  assert.match(publicHtml, /noindex,nofollow/);
  assert.match(publicClient, /rpc\('get_public_clearance_tracking'/);
  assert.doesNotMatch(publicClient, /customer_phone|customer_name|service_fee|staff_expense|notes/i);
});

test('action alerts use current internal cases and stay off the public tracking page', () => {
  assert.match(internalView, /collectClearanceAttention\(allCases\)/);
  assert.match(internalView, /data-attention-count/);
  assert.match(internalView, /data-attention-case/);
  assert.match(internalView, /item\.next_action/);
  assert.doesNotMatch(publicHtml, /clearance-attention/);
  assert.doesNotMatch(publicClient, /clearance-attention|assigned_to|delay_reason/i);
});
