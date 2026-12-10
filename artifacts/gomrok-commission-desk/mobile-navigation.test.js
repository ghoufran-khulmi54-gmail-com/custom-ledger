import test from 'node:test';
import assert from 'node:assert/strict';
import { getMobileTabForRoute } from './mobile-navigation.js';

const route = (path) => getMobileTabForRoute(new URL(path, 'https://gomrok.example').href);

test('mobile navigation highlights the parent finance tab for financial ledgers', () => {
  for (const view of ['daily', 'border', 'customers', 'ghofran', 'partners', 'remittances', 'saraf', 'training']) {
    assert.equal(route(`/index.html?view=${view}`), 'finance', view);
  }
});

test('mobile navigation maps direct ledger pages to finance', () => {
  assert.equal(route('/partners.html'), 'finance');
  assert.equal(route('/index.html?view=ghofran'), 'finance');
  assert.equal(route('/remittances.html'), 'finance');
  assert.equal(route('/saraf.html'), 'finance');
});

test('vehicle settlement route keeps the finance tab selected', () => {
  assert.equal(getMobileTabForRoute('https://gomrok.local/index.html?view=settlements'), 'finance');
});

test('mobile navigation keeps vehicle and report deep links selected', () => {
  assert.equal(route('/index.html#searchInput'), 'vehicles');
  assert.equal(route('/index.html?view=daily#remittanceCashPeriodReports'), 'reports');
  assert.equal(route('/index.html?view=history'), 'reports');
});

test('mobile navigation maps the help guide to settings', () => {
  assert.equal(route('/index.html?view=guide'), 'settings');
});
