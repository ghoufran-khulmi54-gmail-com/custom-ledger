import assert from 'node:assert/strict';
import test from 'node:test';
import { getMobileTabForRoute } from './mobile-navigation.js';

test('tracking route has its own mobile navigation destination', () => {
  assert.equal(
    getMobileTabForRoute('https://desk.example/index.html?view=tracking'),
    'tracking',
  );
});
