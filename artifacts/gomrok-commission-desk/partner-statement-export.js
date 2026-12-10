function escapeCsvCell(value) {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[\t\r ]*[=+\-@]/.test(value)) {
    text = `'${text}`;
  }
  return `"${text.replaceAll('"', '""')}"`;
}

export function serializePartnerStatementCsv({
  title,
  start = '',
  end = '',
  headers = [],
  rows = [],
  summaryRows = [],
}) {
  const csvRows = [
    [title],
    ['از تاریخ', start || 'تمام تاریخ‌ها'],
    ['تا تاریخ', end || 'تمام تاریخ‌ها'],
    [],
    headers,
    ...rows,
    [],
    ...summaryRows,
  ];
  return `\uFEFF${csvRows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}`;
}
