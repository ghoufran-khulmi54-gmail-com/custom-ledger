export function describePendingParent(rows, parentId, {
  entityLabel,
  displayField,
  displayLabel,
}) {
  const id = String(parentId ?? '');
  const parent = (rows || []).find((row) => String(row?.id ?? '') === id);
  const displayValue = String(parent?.[displayField] ?? '').trim();
  const reference = displayValue
    ? `${displayLabel} ${displayValue}`
    : `${entityLabel} …${id.slice(-6) || 'نامشخص'}`;
  const status = !parent
    ? 'در این دستگاه پیدا نشد'
    : parent._sync_conflict
      ? 'تعارض دارد'
      : parent._pending_sync !== false
        ? 'منتظر ارسال است'
        : 'شناسهٔ سروری معتبر نیست';

  return `${reference} — ${status}`;
}

export function describeSyncFailure(error) {
  const code = String(error?.code || error?.status || '')
    .trim()
    .replace(/[^a-z0-9_-]/gi, '')
    .slice(0, 24);
  const detail = String(error?.message || '')
    .replace(/https?:\/\/\S+/gi, 'نشانی سرویس')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, 'حساب کاربر')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [پنهان]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  const codeText = code ? ` (کد ${code})` : '';
  const detailText = detail ? `؛ علت: ${detail}` : '';

  return `ثبت‌های محلی محفوظ‌اند؛ همگام‌سازی ناکام شد${codeText}${detailText}`;
}

export function hasRemittanceReceipts(remittanceId, receipts) {
  const id = String(remittanceId ?? '');
  return id !== '' && (receipts || []).some((receipt) =>
    String(receipt?.remittance_id ?? '') === id);
}
