const SYNC_COLLECTIONS = [
  { key: 'records', label: 'موتر' },
  { key: 'remittances', label: 'حواله' },
  { key: 'customerInvoices', label: 'فاکتور مشتری' },
  { key: 'dailyTransactions', label: 'دفتر روزانه' },
  { key: 'remittanceReceipts', label: 'دریافت حواله' },
  { key: 'partnerTransactions', label: 'دفتر شریک' },
  { key: 'sarafTransactions', label: 'دفتر صراف' },
  { key: 'clearanceTrackingCases', label: 'پروندهٔ ترخیص' },
];

const FIELD_LABELS = {
  plate_number: 'شماره موتر',
  driver_name: 'نام راننده',
  driver_phone: 'شماره تماس راننده',
  customer_name: 'نام مشتری',
  container_number: 'شماره کانتینر',
  remittance_number: 'شماره حواله',
  remittance_date: 'تاریخ حواله',
  total_amount: 'مجموع حواله',
  invoice_number: 'شماره فاکتور',
  invoice_date: 'تاریخ فاکتور',
  due_date: 'سررسید',
  transaction_type: 'نوع ثبت',
  category: 'بخش',
  payment_source: 'منبع پرداخت',
  amount: 'مبلغ',
  currency: 'ارز',
  transaction_date: 'تاریخ ثبت',
  remittance_id: 'حوالهٔ پیوندشده',
  description: 'شرح',
  notes: 'یادداشت',
  truck_commission: 'کمیسیون موتر',
  license_fee: 'فیس جواز',
  driver_balance: 'پول راننده',
  loading_cost: 'مصرف بارگیری',
  border_expense: 'مصرف سرحدی',
  staff_expense: 'مصرف کارمند',
  unloading_expense: 'مصرف تخلیه',
  paid_to: 'پرداخت به',
  paid_date: 'تاریخ پرداخت',
  decision: 'وضعیت',
  status: 'وضعیت پیگیری',
  delay_reason: 'دلیل تأخیر',
  missing_documents: 'اسناد ناقص',
  next_action: 'اقدام بعدی',
  assigned_to: 'مسئول پیگیری',
  target_date: 'تاریخ هدف',
  vehicle_plate: 'شماره موتر',
  pre_entry_date: 'تاریخ پیش‌ورود',
  gate_entry_date: 'تاریخ ورود سرحد',
  inspection_date: 'تاریخ بررسی',
  loading_date: 'تاریخ بارگیری',
  exit_date: 'تاریخ خروج',
};

const HIDDEN_FIELDS = new Set([
  'id', 'created_at', 'updated_at', 'sync_revision',
  '_sync_base_revision', '_sync_conflict', '_pending_sync',
]);
const SARAF_COMPARISON_FIELDS = ['amount', 'currency', 'transaction_date', 'transaction_type', 'description'];

export function collectSyncConflicts(state) {
  return SYNC_COLLECTIONS.flatMap(({ key, label }) =>
    (state[key] || [])
      .filter((row) => row._sync_conflict)
      .map((row) => ({ collection: key, label, row })));
}

export function createSyncConflictUI({ getConflicts, onResolve, formatValue, showToast }) {
  let button;
  let overlay;
  let body;
  let closeButton;
  let previousFocus;
  let mounted = false;

  function mount() {
    if (mounted || !document.body) return;
    const badge = document.getElementById('syncBadge');
    if (!badge) return;

    button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary btn-sm';
    button.hidden = true;
    button.addEventListener('click', open);
    badge.after(button);

    overlay = document.createElement('div');
    overlay.className = 'modal-overlay sync-conflict-overlay';
    overlay.setAttribute('data-sync-conflict-overlay', '');
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close();
    });

    const dialog = document.createElement('section');
    dialog.className = 'modal-content modal-content-narrow sync-conflict-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'syncConflictTitle');
    dialog.tabIndex = -1;

    const header = document.createElement('div');
    header.className = 'modal-header';
    const title = document.createElement('h2');
    title.className = 'modal-title';
    title.id = 'syncConflictTitle';
    title.textContent = 'تعارض همگام‌سازی';
    closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'modal-close';
    closeButton.setAttribute('aria-label', 'بستن');
    closeButton.textContent = '×';
    closeButton.addEventListener('click', close);
    header.append(title, closeButton);

    body = document.createElement('div');
    body.className = 'modal-body sync-conflict-body';
    dialog.append(header, body);
    overlay.append(dialog);
    document.body.append(overlay);
    mounted = true;
  }

  function open() {
    mount();
    if (!mounted) return;
    previousFocus = document.activeElement;
    overlay.classList.add('open');
    render();
    closeButton.focus();
    document.addEventListener('keydown', onKeyDown);
  }

  function close() {
    if (!mounted) return;
    overlay.classList.remove('open');
    document.removeEventListener('keydown', onKeyDown);
    if (previousFocus?.isConnected && !previousFocus.hidden) previousFocus.focus();
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') close();
    if (event.key === 'Tab') {
      const focusable = [...overlay.querySelectorAll('button:not([disabled])')];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  function refresh() {
    mount();
    if (!mounted) return;
    const conflicts = getConflicts();
    button.hidden = conflicts.length === 0;
    button.textContent = `حل تعارض‌ها (${conflicts.length})`;
    button.setAttribute('aria-label', `حل ${conflicts.length} تعارض همگام‌سازی`);
    if (overlay.classList.contains('open')) {
      if (conflicts.length) render();
      else close();
    }
  }

  function render() {
    const conflicts = getConflicts();
    body.replaceChildren();
    if (!conflicts.length) {
      const empty = document.createElement('p');
      empty.className = 'empty-state-desc';
      empty.textContent = 'تعارضی باقی نمانده است.';
      body.append(empty);
      return;
    }

    const intro = document.createElement('p');
    intro.textContent = 'نسخه‌ها را جداگانه بررسی کنید؛ سیستم اطلاعات آن‌ها را با هم ترکیب نمی‌کند.';
    body.append(intro);
    const deviceGuidance = document.createElement('p');
    deviceGuidance.className = 'settings-note sync-conflict-device-guidance';
    deviceGuidance.textContent =
      'هیچ نسخه‌ای خودکار انتخاب نمی‌شود. تعارض دفتر صراف را فقط یک‌بار در یک دستگاه حل کنید، همگام‌سازی را تأیید کنید و بعد دستگاه دوم را تازه کنید؛ روی هر دو دستگاه پشت‌سرهم نسخه انتخاب نکنید.';
    if (conflicts.some(({ collection }) => collection === 'sarafTransactions')) {
      body.append(deviceGuidance);
    }

    for (const conflict of conflicts) {
      const section = document.createElement('section');
      section.className = 'settings-note';
      const heading = document.createElement('h3');
      heading.className = 'form-section-title';
      heading.textContent = `${conflict.label} — ${getRowTitle(conflict.row)}`;
      section.append(heading);

      const remote = conflict.row._sync_conflict.remoteRow;
      const comparison = document.createElement('div');
      comparison.className = 'table-container';
      const table = document.createElement('table');
      table.className = 'records-table';
      table.setAttribute('aria-label', `مقایسهٔ نسخهٔ این دستگاه و سرور برای ${conflict.label}`);
      const head = document.createElement('thead');
      const headerRow = document.createElement('tr');
      for (const label of ['مورد', 'نسخهٔ این دستگاه', 'نسخهٔ سرور']) {
        const cell = document.createElement('th');
        cell.textContent = label;
        headerRow.append(cell);
      }
      head.append(headerRow);
      const rows = document.createElement('tbody');

      if (!remote) {
        const deleted = document.createElement('tr');
        const description = document.createElement('td');
        description.colSpan = 3;
        description.textContent = 'نسخهٔ سرور حذف شده است؛ پروندهٔ این دستگاه محفوظ است و می‌توانید آن را دوباره بسازید.';
        deleted.append(description);
        rows.append(deleted);
        const localFields = Object.keys(conflict.row)
          .filter((key) => !HIDDEN_FIELDS.has(key))
          .slice(0, 12);
        for (const key of localFields) {
          const tr = document.createElement('tr');
          for (const value of [
            FIELD_LABELS[key] || key,
            displayValue(key, conflict.row[key], formatValue),
            'در سرور موجود نیست',
          ]) {
            const cell = document.createElement('td');
            cell.textContent = value;
            tr.append(cell);
          }
          rows.append(tr);
        }
      } else {
        const changedFields = [...new Set([
          ...Object.keys(conflict.row),
          ...Object.keys(remote),
        ])].filter((key) =>
          !HIDDEN_FIELDS.has(key) &&
          conflict.row[key] !== remote[key] &&
          (typeof conflict.row[key] !== 'object' || JSON.stringify(conflict.row[key]) !== JSON.stringify(remote[key])));

        const displayFields = conflict.collection === 'sarafTransactions'
          ? [
            ...SARAF_COMPARISON_FIELDS.filter((key) =>
              Object.prototype.hasOwnProperty.call(conflict.row, key) ||
              Object.prototype.hasOwnProperty.call(remote, key)),
            ...changedFields.filter((key) => !SARAF_COMPARISON_FIELDS.includes(key)),
          ].slice(0, 12)
          : changedFields.slice(0, 12);
        for (const key of displayFields) {
          const tr = document.createElement('tr');
          const isDifferent = changedFields.includes(key);
          if (conflict.collection === 'sarafTransactions') {
            tr.className = isDifferent ? 'sync-conflict-changed-row' : 'sync-conflict-reference-row';
          }
          for (const value of [
            FIELD_LABELS[key] || key,
            displayValue(key, conflict.row[key], formatValue, conflict.collection),
            displayValue(key, remote[key], formatValue, conflict.collection),
          ]) {
            const cell = document.createElement('td');
            cell.textContent = value;
            tr.append(cell);
          }
          rows.append(tr);
        }
        if (!changedFields.length) {
          const unchanged = document.createElement('tr');
          const description = document.createElement('td');
          description.colSpan = 3;
          description.textContent = 'نسخه‌ها در اطلاعات اصلی یکسان به نظر می‌رسند، اما شمارهٔ نسخهٔ سرور تغییر کرده است. یکی را انتخاب کنید.';
          unchanged.append(description);
          rows.append(unchanged);
        }
      }
      table.append(head, rows);
      comparison.append(table);
      section.append(comparison);

      const actions = document.createElement('div');
      actions.className = 'modal-footer';
      const serverButton = document.createElement('button');
      serverButton.type = 'button';
      serverButton.className = 'btn btn-secondary';
      serverButton.textContent = remote ? 'استفاده از نسخهٔ سرور' : 'پذیرفتن حذف سرور';
      serverButton.disabled = navigator.onLine === false;
      serverButton.title = serverButton.disabled ? 'برای بررسی نسخهٔ تازهٔ سرور، اینترنت را وصل کنید.' : '';
      serverButton.addEventListener('click', () => resolve(conflict, 'server'));

      const localButton = document.createElement('button');
      localButton.type = 'button';
      localButton.className = 'btn btn-primary';
      localButton.textContent = remote ? 'نگهداشتن نسخهٔ این دستگاه' : 'بازگرداندن ثبت این دستگاه';
      localButton.addEventListener('click', () => resolve(conflict, 'local'));
      actions.append(serverButton, localButton);
      section.append(actions);
      body.append(section);
    }
  }

  async function resolve(conflict, choice) {
    const buttons = [...body.querySelectorAll('button')];
    buttons.forEach((item) => { item.disabled = true; });
    try {
      const result = await onResolve(conflict, choice);
      if (result?.message || result?.error) {
        showToast(result.message || result.error, result.ok ? 'success' : 'error');
      }
      refresh();
    } catch (error) {
      console.error('Sync conflict resolution failed', error);
      showToast('حل تعارض انجام نشد؛ وضعیت ذخیره را بررسی کنید و صفحه را نبندید. پشتیبان بگیرید و دوباره تلاش کنید.', 'error');
      refresh();
    }
  }

  return { refresh, open, close };
}

function getRowTitle(row) {
  return row.plate_number || row.remittance_number || row.invoice_number ||
    row.container_number || row.description || row.transaction_date || String(row.id);
}

function displayValue(key, value, formatValue, collection) {
  if (value === null || value === undefined || value === '') return '—';
  if (collection === 'sarafTransactions' && key === 'transaction_type') {
    return value === 'advance' ? 'پیش‌پرداخت یا قرض صراف'
      : value === 'repayment' ? 'تسویه از حواله' : String(value);
  }
  if (collection === 'sarafTransactions' && key === 'currency') {
    return value === 'AFN' ? 'افغانی (AFN)' : value === 'USD' ? 'دالر (USD)' : String(value);
  }
  if (formatValue) return String(formatValue(key, value));
  if (typeof value === 'number') return value.toLocaleString('en-US');
  return String(value);
}
