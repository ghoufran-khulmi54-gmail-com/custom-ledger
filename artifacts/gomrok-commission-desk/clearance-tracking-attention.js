import { storedDateToISO } from './shamsi-calendar-domain.js';

function getAfghanistanTodayISO(now = new Date()) {
  const parts = new Map(new Intl.DateTimeFormat('en', {
    calendar: 'gregory',
    timeZone: 'Asia/Kabul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`;
}

export function collectClearanceAttention(cases, todayISO = getAfghanistanTodayISO()) {
  if (!Array.isArray(cases)) return [];

  return cases.flatMap((item) => {
    if (!item || item.archived || item.status === 'cleared') return [];

    const documents = String(item.missing_documents || '').trim();
    const nextAction = String(item.next_action || '').trim();
    const targetDateISO = storedDateToISO(item.target_date || '');
    const reasons = [];

    if (documents || item.status === 'waiting_documents') {
      reasons.push({
        kind: 'documents',
        detail: documents || 'نام سند ناقص در پرونده ثبت نشده است.',
      });
    }
    if (!nextAction) {
      reasons.push({
        kind: 'next-action',
        detail: 'اقدام بعدی ثبت نشده است.',
      });
    }
    if (targetDateISO && targetDateISO < todayISO) {
      reasons.push({
        kind: 'overdue',
        detail: 'مهلت هدف گذشته است.',
      });
    }

    return reasons.length
      ? [{ item, documents, nextAction, reasons, targetDateISO }]
      : [];
  });
}
