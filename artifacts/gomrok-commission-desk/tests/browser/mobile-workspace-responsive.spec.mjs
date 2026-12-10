import { expect, test } from '@playwright/test';

const user = {
  id: 'mobile-workspace-responsive-user',
  email: 'mobile-workspace@example.invalid',
  app_metadata: { provider: 'email', providers: ['email'], authorized: true, role: 'admin' },
  user_metadata: {},
  aud: 'authenticated',
  role: 'authenticated',
};

const requestedViews = [
  ['dashboard', '#dashboardView'],
  ['remittances', '#remittancesView'],
  ['daily', '#dailyView'],
  ['border', '#borderView'],
  ['saraf', '#sarafView'],
  ['ghofran', '#ghofranView'],
  ['partners', '#partnersView'],
  ['settlements', '#settlementsView'],
  ['tracking', '#trackingView'],
];

async function installIsolatedAppFixture(page) {
  const databaseMutations = [];
  await page.route('https://ltmqpvkhmwsjlblzwciw.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/user') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      if (!['GET', 'HEAD', 'OPTIONS'].includes(route.request().method())) {
        databaseMutations.push(`${route.request().method()} ${url.pathname}`);
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
    return route.abort();
  });
  await page.addInitScript((fixtureUser) => {
    const fixtureKey = 'gomrok-mobile-navigation-fixture';
    if (sessionStorage.getItem(fixtureKey)) return;
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem('sb-ltmqpvkhmwsjlblzwciw-auth-token', JSON.stringify({
      access_token: 'mobile-workspace-fixture-token',
      refresh_token: 'mobile-workspace-fixture-refresh',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: expiresAt,
      user: fixtureUser,
    }));
    for (const key of [
      'gomrok_records', 'gomrok_remittances', 'gomrok_daily_transactions',
      'gomrok_saraf_transactions', 'gomrok_partner_transactions',
      'gomrok_remittance_receipts', 'gomrok_audit_events',
    ]) localStorage.setItem(key, '[]');
    sessionStorage.setItem(fixtureKey, 'ready');
  }, user);
  return databaseMutations;
}

test('signed-in workspace navigation and financial surfaces fit narrow phones', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installIsolatedAppFixture(page);

  for (const width of [320, 402]) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto('/');
    await expect(page.locator('#dashboardView')).toBeVisible();
    await expect(page.locator('table[data-mobile-cards]').first()).toHaveClass(/mobile-card-table/);

    await page.locator('#recordsTableBody').evaluate((tbody) => {
      tbody.innerHTML = `<tr>${Array.from({ length: 11 }, (_, index) =>
        `<td>${index === 0 ? 'TEST-PLATE' : '123'}</td>`).join('')}</tr>`;
    });
    const vehicleCard = page.locator('#recordsTableBody tr');
    await expect(vehicleCard.locator('td').first()).toHaveAttribute('data-mobile-label', 'شماره موتر (پلاک)');
    await expect(vehicleCard).toHaveAttribute('role', 'row');
    const mobileCardLayout = await page.evaluate(() => ({
      rowDisplay: getComputedStyle(document.querySelector('#recordsTableBody tr')).display,
      columns: getComputedStyle(document.querySelector('#recordsTableBody tr')).gridTemplateColumns,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }));
    expect(mobileCardLayout.rowDisplay).toBe('grid');
    expect(mobileCardLayout.overflow).toBe(false);
    expect(mobileCardLayout.columns.trim().split(/\s+/)).toHaveLength(width <= 360 ? 1 : 2);

    const shell = await page.evaluate(() => ({
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      bottomNav: getComputedStyle(document.querySelector('.mobile-navigation')).display !== 'none',
      navTargetHeight: Math.min(...[...document.querySelectorAll('.mobile-navigation a, .mobile-navigation button')]
        .map((node) => node.getBoundingClientRect().height)),
    }));
    expect(shell.horizontalOverflow).toBe(false);
    expect(shell.bottomNav).toBe(true);
    expect(shell.navTargetHeight).toBeGreaterThanOrEqual(44);

    await page.locator('[data-dashboard-action="new-vehicle"]').click();
    await expect(page.locator('#recordModal')).toBeVisible();
    await page.locator('#btnCancelRecord').click();
    await page.locator('#partnerReportPeriod').selectOption('week');
    await expect(page.locator('#partnerKpiPeriodLabel')).not.toBeEmpty();
    await page.locator('#partnerReportPeriod').selectOption('month');

  }

  await page.setViewportSize({ width: 402, height: 740 });
  for (const [view, selector] of requestedViews.slice(1)) {
    const moduleLink = page.locator(`.workspace-navigation a[href*="view=${view}"], .workspace-navigation a[href$="${view}.html"]`).first();
    await expect(moduleLink).toBeVisible();
    const href = await moduleLink.getAttribute('href');
    expect(href.includes(`view=${view}`) || href.endsWith(`${view}.html`)).toBe(true);
    await page.goto(`/index.html?view=${view}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator(selector)).toBeVisible({ timeout: 15000 });

    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      navPosition: getComputedStyle(document.querySelector('.workspace-navigation')).position,
      tableCount: document.querySelectorAll('.app-container > :not([hidden]) .table-container').length,
    }));
    expect(layout.overflow).toBe(false);
    expect(layout.navPosition).toBe('sticky');
    if (view !== 'tracking') expect(layout.tableCount).toBeGreaterThan(0);

    if (view === 'remittances') {
      await page.locator('#btnNewRemittance').click();
      await expect(page.locator('#remittanceModal')).toBeVisible();
      await page.locator('#btnCancelRemittance').click();
    } else if (view === 'daily') {
      await expect(page.locator('#dailyTransactionForm')).toBeVisible();
      await expect(page.locator('#dailyPeriodReportsBody').locator('xpath=..')).toBeVisible();
      await expect(page.locator('#remittanceCashPeriodReportsBody').locator('xpath=..')).toBeVisible();
      await page.locator('[data-mobile-tab="reports"]').click();
      await page.locator('#remittanceCashPeriodReports').scrollIntoViewIfNeeded();
      await expect(page.locator('#remittanceCashPeriodReports')).toBeInViewport();
    } else if (view === 'border') {
      await expect(page.locator('#borderExpensesBody').locator('xpath=..')).toBeVisible();
      await expect(page.locator('#borderExpenseCurrencyFilter')).toBeVisible();
    } else if (view === 'saraf') {
      await expect(page.locator('#sarafTransactionForm')).toBeVisible();
      await expect(page.locator('#sarafTransactionsBody').locator('xpath=..')).toBeVisible();
    } else if (view === 'ghofran') {
      await expect(page.locator('#partnerTransactionForm')).toBeVisible();
      await expect(page.locator('#partnerTransactionsBody').locator('xpath=..')).toBeVisible();
    } else if (view === 'partners') {
      await expect(page.locator('#partnerSettlementHistoryBody').locator('xpath=..')).toBeVisible();
      await expect(page.locator('#partnerAccountShareBalances')).toBeVisible();
    }
  }
  expect(errors).toEqual([]);
});

test('mobile navigation clicks open their matching routes without touching live data', async ({ page }) => {
  test.setTimeout(90_000);
  const databaseMutations = await installIsolatedAppFixture(page);
  await page.setViewportSize({ width: 402, height: 740 });
  await page.goto('/index.html');
  await expect(page.locator('#dashboardView')).toBeVisible();
  const mobileNavigation = page.getByRole('navigation', { name: 'ناوبری موبایل' });
  for (const [tab, name] of [
    ['dashboard', 'داشبورد'],
    ['vehicles', 'موترها'],
    ['tracking', 'پیگیری'],
    ['finance', 'مالی'],
    ['reports', 'گزارش‌ها'],
    ['settings', 'بازکردن تنظیمات و همگام‌سازی'],
  ]) {
    await expect(mobileNavigation.locator(`[data-mobile-tab="${tab}"]`))
      .toHaveAccessibleName(name);
  }
  await expect(mobileNavigation.locator('[data-mobile-tab="settings"]'))
    .toHaveRole('button');
  await expect(mobileNavigation.locator('[data-mobile-tab="dashboard"]'))
    .toHaveAttribute('aria-current', 'page');

  const workspaceRoutes = [
    { href: './remittances.html', view: 'remittances', selector: '#remittancesView' },
    { href: './saraf.html', view: 'saraf', selector: '#sarafView' },
    { href: './partners.html', view: 'partners', selector: '#partnersView' },
  ];
  for (const { href, view, selector } of workspaceRoutes) {
    const link = page.locator(`.workspace-navigation a[href="${href}"]`);
    await expect(link).toBeVisible();
    await link.scrollIntoViewIfNeeded();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`[?&]view=${view}(?:&|$)`));
    await expect(page.locator(selector)).toBeVisible();
    await expect(page.locator('.mobile-navigation [data-mobile-tab="finance"]'))
      .toHaveAttribute('aria-current', 'page');
  }

  const mobileRoutes = [
    { tab: 'dashboard', view: 'dashboard', selector: '#dashboardView', url: /\/index\.html(?:#|$)/ },
    { tab: 'vehicles', view: 'dashboard', selector: '#dashboardView', url: /\/index\.html#searchInput$/ },
    { tab: 'tracking', view: 'tracking', selector: '#trackingView', url: /[?&]view=tracking(?:&|$)/ },
    { tab: 'finance', view: 'daily', selector: '#dailyView', url: /[?&]view=daily(?:&|$)/ },
    { tab: 'reports', view: 'daily', selector: '#dailyView', url: /[?&]view=daily#remittanceCashPeriodReports$/ },
  ];
  for (const { tab, selector, url } of mobileRoutes) {
    const link = page.locator(`.mobile-navigation [data-mobile-tab="${tab}"]`);
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(url);
    await expect(page.locator(selector)).toBeVisible();
    await expect(link).toHaveAttribute('aria-current', 'page');
    if (tab === 'reports') {
      await expect(page.locator('#remittanceCashPeriodReports')).toBeInViewport();
    }
  }

  const settingsTab = page.locator('.mobile-navigation [data-mobile-tab="settings"]');
  await settingsTab.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#settingsModal')).toHaveClass(/open/);
  await expect(settingsTab).toHaveAttribute('aria-expanded', 'true');
  await expect(settingsTab).not.toHaveAttribute('aria-pressed');
  await expect(page.locator('#btnOpenSettings')).toHaveAttribute('aria-expanded', 'true');
  const settingsDialog = page.locator('#settingsModal [role="dialog"]');
  await expect(settingsDialog).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#btnCloseSettingsModal')).toBeFocused();
  const lastFocusableId = await settingsDialog.evaluate((dialog) => {
    const selector = [
      'a[href]',
      'button:not([disabled])',
      'input:not([disabled]):not([type="hidden"])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',');
    return [...dialog.querySelectorAll(selector)]
      .filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true' && element.getClientRects().length)
      .at(-1)?.id;
  });
  expect(lastFocusableId).toBeTruthy();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator(`#${lastFocusableId}`)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#btnCloseSettingsModal')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#settingsModal')).not.toHaveClass(/open/);
  await expect(settingsTab).toBeFocused();
  await expect(settingsTab).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#btnOpenSettings')).toHaveAttribute('aria-expanded', 'false');

  await settingsTab.click();
  await expect(page.locator('#settingsModal')).toHaveClass(/open/);
  await expect(settingsTab).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#btnCloseSettingsModal').click();
  await expect(page.locator('#settingsModal')).not.toHaveClass(/open/);
  await expect(settingsTab).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#btnOpenSettings')).toHaveAttribute('aria-expanded', 'false');
  await expect(settingsTab).toBeFocused();
  expect(databaseMutations).toEqual([]);
});
