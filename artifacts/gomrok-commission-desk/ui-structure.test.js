import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
const settlements = readFileSync(new URL('./settlement-service.js', import.meta.url), 'utf8');

test('application views are sibling main elements, never nested inside a hidden view', () => {
  const views = [];
  let open = null;
  for (const tag of html.matchAll(/<\/?main\b[^>]*>/gi)) {
    if (tag[0].startsWith('</')) {
      assert.ok(open, 'closing main must have an open view');
      open = null;
    } else {
      assert.equal(open, null, 'a hidden parent view would also hide this view');
      open = tag[0].match(/\bid="([^"]+)"/)?.[1];
      assert.ok(open, 'each app view has an ID');
      views.push(open);
    }
  }
  assert.equal(open, null);
  assert.deepEqual(views.sort(), [
    'borderView', 'customersView', 'dailyView', 'dashboardView', 'ghofranView', 'guideView',
    'historyView', 'partnersView', 'sarafView', 'settlementsView',
    'trackingView', 'trainingView',
  ]);
  // The remittance manager is a sibling section rather than another main.
  assert.match(html, /<\/main>\s*<section id="remittancesView"/);
});

test('vehicle settlement keeps remittance and customer accounts separate with a mobile card view', async () => {
  assert.match(html, /id="settlementsView"/);
  assert.match(html, /id="vehicleSettlementsBody"/);
  assert.match(html, /id="vehicleSettlementsMobile" class="settlement-mobile-list"/);
  assert.match(settlements, /حساب مشتری جداگانه/);
  const css = await import('node:fs/promises').then(({ readFile }) =>
    readFile(new URL('./app.css', import.meta.url), 'utf8'));
  assert.match(css, /@media \(max-width:\s*680px\)[\s\S]*?settlement-mobile-list\s*\{\s*display:\s*grid/);
});

test('history has six matching data headers and its operation type is not a removable print action', () => {
  const header = html.match(/<table class="records-table history-table"[^>]*>[\s\S]*?<thead>([\s\S]*?)<\/thead>/)?.[1];
  assert.ok(header);
  assert.equal([...header.matchAll(/<th(?:\s|>)/g)].length, 6);
  assert.match(header, /<th>نوع عملیات<\/th>/);
  assert.match(header, /<th>منبع<\/th>/);
  assert.doesNotMatch(header, /action-cell/);
});

test('header and settings sync controls have unique shared handlers', () => {
  assert.match(html, /id="btnSyncNow"[^>]*data-sync-now/);
  assert.match(html, /id="btnSyncNowSettings"[^>]*data-sync-now/);
  assert.equal((html.match(/data-sync-now/g) || []).length, 2);
  assert.match(app, /querySelectorAll\('\[data-sync-now\]'\)/);
});

test('remittance cash reports provide saved named date range controls', () => {
  assert.match(html, /id="remittanceCashSavedPeriodSelect"/);
  assert.match(html, /id="remittanceCashSavedPeriodName"/);
  assert.match(html, /id="btnSaveRemittanceCashPeriod"/);
  assert.match(html, /id="btnRenameRemittanceCashPeriod"/);
  assert.match(html, /id="btnDeleteRemittanceCashPeriod"/);
  assert.match(app, /loadLocalRemittanceCashSavedPeriods\(\)/);
  assert.match(app, /handleRemittanceCashSavedPeriodSelect/);
  assert.match(app, /persistLocalData\(\{[\s\S]*?REMITTANCE_CASH_SAVED_PERIODS/);
});

test('every native financial date input explicitly keeps ISO storage behind the Shamsi field', () => {
  const dateInputs = [...html.matchAll(/<input\b[^>]*\btype="date"[^>]*>/g)].map(([input]) => input);
  assert.ok(dateInputs.length > 0, 'financial date fields remain native date inputs internally');
  assert.ok(dateInputs.every((input) => /\bdata-shamsi-field="iso"/.test(input)),
    'each date input must opt into the Shamsi UI while preserving its ISO value');
});

test('main render refreshes vehicle selectors after local or server data loads', () => {
  assert.match(app, /function render\(\)[\s\S]*?renderRemittanceOptions\(\);/);
  assert.match(app, /function render\(\)[\s\S]*?renderDailyLedger\(\);/);
  assert.match(app, /for \(const id of \['dailyTransactionVehicleId', 'borderExpenseVehicleId'\]\)/);
});

test('Ghofran shows a combined AFN summary while keeping personal and partner ledgers separate', () => {
  const partnerView = html.split('<main id="partnersView"')[1]?.split('</main>')[0] || '';
  const ghofranView = html.split('<main id="ghofranView"')[1]?.split('</main>')[0] || '';
  assert.match(partnerView, /id="partnerAccountShareBalances"/);
  assert.doesNotMatch(partnerView, /id="partnerTransactionForm"|id="partnerAccountBalance"/);
  assert.match(ghofranView, /id="partnerTransactionForm"/);
  assert.match(ghofranView, /id="partnerAccountBalance"/);
  assert.match(ghofranView, /id="partnerCombinedAfnBalance"/);
  assert.match(ghofranView, /id="partnerCombinedPersonalAfnBalance"/);
  assert.match(ghofranView, /id="partnerCombinedCompanyShareBalance"/);
  assert.match(html, /data-app-view="ghofran"/);
  assert.match(app, /function renderPartnerAccountShareBalances\(\)[\s\S]*?data-settle-partner/);
  assert.match(app, /function renderGhofranAccount\(\)[\s\S]*?getPartnerSettlementBalance\(PERSONAL_PARTNER_ID\)/);
  assert.match(app, /personalAfnBalance \+ companyShareBalance/);
  assert.match(app, /currency: document\.getElementById\('partnerTransactionCurrency'\)\.value/);
  assert.match(app, /function openPartnerSettlement\(partnerId\)[\s\S]*?dailyTransactionType'\)\.value = 'partner_settlement'/);
});

test('accounting training is a separate view with flashcard review and offline quiz controls', () => {
  const trainingView = html.split('<main id="trainingView"')[1]?.split('</main>')[0] || '';
  assert.match(trainingView, /id="trainingTopicFilter"/);
  assert.match(trainingView, /id="trainingQuizTopicFilter"/);
  assert.match(trainingView, /id="btnFlipTrainingCard"/);
  assert.match(trainingView, /data-training-grade="5"/);
  assert.match(trainingView, /id="trainingQuizChoices"/);
  assert.match(trainingView, /به اینترنت یا سرویس بیرونی نیاز ندارند/);
  assert.match(app, /createTrainingService/);
  assert.match(app, /activeAppView === 'training'\)[\s\S]*?trainingService\.render\(\)/);
});
