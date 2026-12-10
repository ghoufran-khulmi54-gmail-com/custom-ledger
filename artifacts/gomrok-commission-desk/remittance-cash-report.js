import { calculateRemittanceCashPeriodReports } from './remittance-cash-domain.js';
import { getCurrentPeriods } from './partner-domain.js';

const EXCEL_COLUMNS = {
  period: 'بازه',
  remittance: 'شماره حواله',
  received: 'دریافت حواله در دوره',
  receiptStatus: 'وضعیت ثبت دریافت',
  saraf: 'کسر واقعی صراف در دوره',
  border: 'مصرف سرحدی پرداخت‌شده از حواله در دوره',
  partnerDraw: 'برداشت شخصی شریک از حواله در دوره',
  currentBalance: 'ماندهٔ فعلی قابل‌خرج حواله',
};

export function createRemittanceCashPeriodExcelRows({
  periods = getCurrentPeriods(),
  selectedPeriod,
  remittances = [],
  records = [],
  dailyTransactions = [],
  sarafTransactions = [],
  remittanceReceipts = [],
  formatPeriodLabel = (period) => period.label || '',
} = {}) {
  const reports = calculateRemittanceCashPeriodReports({
    periods,
    remittances,
    records,
    dailyTransactions,
    sarafTransactions,
    remittanceReceipts,
  });
  if (selectedPeriod && !reports.some(({ period }) => samePeriod(period, selectedPeriod))) {
    reports.push(...calculateRemittanceCashPeriodReports({
      period: selectedPeriod,
      remittances,
      records,
      dailyTransactions,
      sarafTransactions,
      remittanceReceipts,
    }));
  }
  return remittanceCashPeriodExcelRows(reports, formatPeriodLabel);
}

export function remittanceCashPeriodExcelRows(reports, formatPeriodLabel = (period) => period.label || '') {
  return reports.flatMap(({ period, rows, totals }) => {
    const periodLabel = formatPeriodLabel(period);
    const detailRows = rows.map((row) => ({
      [EXCEL_COLUMNS.period]: periodLabel,
      [EXCEL_COLUMNS.remittance]: row.remittanceNumber || '',
      [EXCEL_COLUMNS.received]: row.received,
      [EXCEL_COLUMNS.receiptStatus]: row.receiptStatus === 'recorded' ? 'ثبت شده' : 'ثبت نشده؛ نیازمند بررسی',
      [EXCEL_COLUMNS.saraf]: row.sarafDeduction,
      [EXCEL_COLUMNS.border]: row.borderConsumption,
      [EXCEL_COLUMNS.partnerDraw]: row.partnerDraws,
      [EXCEL_COLUMNS.currentBalance]: row.currentAvailableCash == null ? 'دریافت ثبت نشده' : row.currentAvailableCash,
    }));
    detailRows.push({
      [EXCEL_COLUMNS.period]: periodLabel,
      [EXCEL_COLUMNS.remittance]: 'جمع دوره',
      [EXCEL_COLUMNS.received]: totals.received,
      [EXCEL_COLUMNS.receiptStatus]: '',
      [EXCEL_COLUMNS.saraf]: totals.sarafDeduction,
      [EXCEL_COLUMNS.border]: totals.borderConsumption,
      [EXCEL_COLUMNS.partnerDraw]: totals.partnerDraws,
      [EXCEL_COLUMNS.currentBalance]: '',
    });
    return detailRows;
  });
}

export function renderRemittanceCashPeriodReportRows(
  reports,
  { formatNumber, escapeHtml, formatPeriodLabel },
) {
  return reports.map(({ period, rows, totals }) => {
    const periodLabel = formatPeriodLabel(period);
      const detailRows = rows.length
      ? rows.map((row) => `<tr>
          <td>${escapeHtml(row.remittanceNumber || '—')}</td>
          <td class="number-col">${formatNumber(row.received)}</td>
          <td>${row.receiptStatus === 'recorded' ? 'ثبت شده' : '<span class="settlement-unknown">ثبت نشده؛ دریافت واقعی را بررسی کنید</span>'}</td>
          <td class="number-col">${formatNumber(row.sarafDeduction)}</td>
          <td class="number-col">${formatNumber(row.borderConsumption)}</td>
          <td class="number-col">${formatNumber(row.partnerDraws)}</td>
          <td class="number-col">${row.currentAvailableCash == null ? 'نامعلوم' : formatNumber(row.currentAvailableCash)}</td>
        </tr>`).join('')
      : '<tr><td colspan="7">در این بازه حواله یا پرداخت مرتبط ثبت نشده است.</td></tr>';
    return `<tr class="period-group-row"><th colspan="7">${escapeHtml(periodLabel)}</th></tr>
      ${detailRows}
      <tr class="period-total-row">
        <th>جمع دوره</th>
        <td class="number-col">${formatNumber(totals.received)}</td>
        <td>—</td>
        <td class="number-col">${formatNumber(totals.sarafDeduction)}</td>
        <td class="number-col">${formatNumber(totals.borderConsumption)}</td>
        <td class="number-col">${formatNumber(totals.partnerDraws)}</td>
        <td class="number-col">—</td>
      </tr>`;
  }).join('');
}

function samePeriod(left, right) {
  return left.start?.getTime?.() === right.start?.getTime?.() &&
    left.end?.getTime?.() === right.end?.getTime?.();
}
