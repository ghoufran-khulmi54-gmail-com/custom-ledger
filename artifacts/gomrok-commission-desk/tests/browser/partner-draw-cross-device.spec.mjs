import { expect, test } from '@playwright/test';
import { calculatePartnerSettlementBalance } from '../../daily-ledger-domain.js';
import { DEFAULT_PARTNERS } from '../../partner-domain.js';
import { calculateRemittanceCashPosition } from '../../remittance-cash-domain.js';

const supabaseUser = {
  id: 'partner-draw-cross-device-fixture',
  email: 'partner-draw-fixture@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const partner = DEFAULT_PARTNERS[0];
const remittanceId = '40000000-0000-4000-8000-000000000031';
const drawId = '50000000-0000-4000-8000-000000000031';
const remittance = {
  id: remittanceId,
  remittance_number: 'DRAW-SYNC-FIXTURE',
  remittance_date: '2026-11-24',
  total_amount: 800,
  sync_revision: 1,
};
const receipt = {
  id: '60000000-0000-4000-8000-000000000031',
  remittance_id: remittanceId,
  amount: 500,
  transaction_date: '2026-11-24',
  sync_revision: 1,
};
const draw = {
  id: drawId,
  transaction_type: 'partner_draw',
  category: 'partner_draw',
  partner_id: partner.id,
  amount: 175,
  currency: 'AFN',
  transaction_date: '2026-11-24',
  description: 'isolated two-device draw fixture',
  payment_source: 'remittance_cash',
  funding_remittance_id: remittanceId,
  vehicle_id: null,
  vehicle_allocations: null,
  _pending_sync: true,
};

function createSharedServer() {
  const tables = new Map([
    ['partners', DEFAULT_PARTNERS.map(({ id, name, share_percent }) => ({ id, name, share_percent }))],
    ['remittances', [{ ...remittance }]],
    ['remittance_receipts', [{ ...receipt }]],
  ]);
  const writes = [];
  return { tables, writes };
}

async function installSupabaseMock(context, server) {
  await context.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, json: supabaseUser });
    }
    if (!url.pathname.startsWith('/rest/v1/')) return route.abort();

    const table = decodeURIComponent(url.pathname.slice('/rest/v1/'.length));
    const rows = server.tables.get(table) || [];
    const filters = [...url.searchParams.entries()]
      .filter(([key, value]) => value.startsWith('eq.'))
      .map(([key, value]) => [key, value.slice(3)]);
    const matches = (row) => filters.every(([key, value]) => String(row[key]) === value);
    const method = request.method();

    if (method === 'GET') {
      const selected = rows.filter(matches);
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'content-range': `0-${Math.max(0, selected.length - 1)}/${selected.length}` },
        body: JSON.stringify(selected),
      });
    }

    if (method === 'POST') {
      const payload = request.postDataJSON();
      const incoming = Array.isArray(payload) ? payload : [payload];
      const inserted = [];
      for (const item of incoming) {
        if (rows.some((row) => String(row.id) === String(item.id))) {
          return route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint' }),
          });
        }
        const saved = { ...item, sync_revision: 1 };
        rows.push(saved);
        inserted.push(saved);
        server.writes.push({ method, table, row: { ...saved } });
      }
      server.tables.set(table, rows);
      return respondWithRows(route, request, inserted);
    }

    if (method === 'PATCH') {
      const payload = request.postDataJSON();
      const updated = [];
      for (const row of rows.filter(matches)) {
        Object.assign(row, payload);
        updated.push({ ...row });
        server.writes.push({ method, table, row: { ...row } });
      }
      return respondWithRows(route, request, updated);
    }

    if (method === 'DELETE') {
      const removed = rows.filter(matches);
      server.tables.set(table, rows.filter((row) => !matches(row)));
      server.writes.push({ method, table, row: removed.map((row) => ({ ...row })) });
      return route.fulfill({ status: 204, body: '' });
    }

    return route.abort();
  });
}

function respondWithRows(route, request, rows) {
  const objectResponse = request.headers()['accept']?.includes('application/vnd.pgrst.object+json');
  return route.fulfill({
    status: 201,
    contentType: 'application/json',
    body: JSON.stringify(objectResponse ? rows[0] || null : rows),
  });
}

async function openDevice(browser, server, { width, height }, localRows) {
  const context = await browser.newContext({ viewport: { width, height } });
  await installSupabaseMock(context, server);
  await context.addInitScript(({ initialRows }) => {
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'isolated-partner-draw-fixture-token',
      refresh_token: 'isolated-partner-draw-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: {
        id: 'partner-draw-cross-device-fixture',
        email: 'partner-draw-fixture@example.invalid',
        app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
        user_metadata: {},
        aud: 'authenticated',
        role: 'authenticated',
      },
    }));
    localStorage.setItem('gomrok_records', '[]');
    localStorage.setItem('gomrok_remittances', JSON.stringify([{
      ...{
        id: '40000000-0000-4000-8000-000000000031',
        remittance_number: 'DRAW-SYNC-FIXTURE',
        remittance_date: '2026-11-24',
        total_amount: 800,
      },
      _pending_sync: false,
      _sync_base_revision: 1,
    }]));
    localStorage.setItem('gomrok_partner_transactions', '[]');
    localStorage.setItem('gomrok_saraf_transactions', '[]');
    localStorage.setItem('gomrok_daily_transactions', JSON.stringify(initialRows));
    localStorage.setItem('gomrok_customer_invoices', '[]');
    localStorage.setItem('gomrok_remittance_receipts', '[]');
    localStorage.setItem('gomrok_audit_events', '[]');
  }, { initialRows: localRows });
  const page = await context.newPage();
  await page.goto('/');
  return { context, page };
}

async function waitForSyncedDraw(page) {
  await expect.poll(async () => page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]');
    return rows.find((row) => row.id === '50000000-0000-4000-8000-000000000031')?._pending_sync;
  })).toBe(false);
}

test('a remittance-funded partner draw syncs once and matches on desktop and mobile', async ({ browser }) => {
  const server = createSharedServer();
  const first = await openDevice(browser, server, { width: 1440, height: 1000 }, [draw]);
  let second;

  try {
    await waitForSyncedDraw(first.page);
    second = await openDevice(browser, server, { width: 390, height: 844 }, []);
    await waitForSyncedDraw(second.page);

    const desktopRows = await first.page.evaluate(() =>
      JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'));
    const mobileRows = await second.page.evaluate(() =>
      JSON.parse(localStorage.getItem('gomrok_daily_transactions') || '[]'));
    const serverRows = server.tables.get('daily_transactions') || [];

    expect(serverRows).toHaveLength(1);
    expect(server.writes.filter((write) =>
      write.method === 'POST' && write.table === 'daily_transactions')).toHaveLength(1);
    for (const rows of [desktopRows, mobileRows, serverRows]) {
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: drawId,
        transaction_type: 'partner_draw',
        category: 'partner_draw',
        partner_id: partner.id,
        amount: 175,
        payment_source: 'remittance_cash',
        funding_remittance_id: remittanceId,
      });
    }

    const getBalances = (transactions) => ({
      remittance: calculateRemittanceCashPosition(
        remittanceId, 800, transactions, [], [receipt],
      ),
      partner: calculatePartnerSettlementBalance(
        1000, partner, transactions,
      ),
    });
    const desktopBalances = getBalances(desktopRows);
    const mobileBalances = getBalances(mobileRows);
    const serverBalances = getBalances(serverRows);
    expect(desktopBalances).toEqual(mobileBalances);
    expect(mobileBalances).toEqual(serverBalances);
    expect(desktopBalances.remittance.availableCash).toBe(325);
    expect(desktopBalances.remittance.fundedPartnerDrawsPaid).toBe(175);
    expect(desktopBalances.partner).toMatchObject({ earned: 520, drawn: 175, outstanding: 345 });

    await first.page.locator('[data-sync-now]').first().click();
    await expect(first.page.locator('#toastContainer'))
      .toContainText('همگام‌سازی با موفقیت انجام شد.', { timeout: 10_000 });
    expect(server.writes.filter((write) =>
      write.method === 'POST' && write.table === 'daily_transactions')).toHaveLength(1);
    expect(server.tables.get('daily_transactions')).toHaveLength(1);
  } finally {
    await first.context.close();
    if (second) await second.context.close();
  }
});
