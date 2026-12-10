import { calculateRemittanceReceiptLimit, calculateVehicleSettlementRows } from './vehicle-settlement-domain.js';
import { fetchAllRows, mergeSyncedRows, uploadQueuedRow } from './sync-utils.js';
import { describeSyncFailure } from './sync-diagnostic-domain.js';
import { parseReportDate } from './partner-domain.js';

export function createSettlementService(deps) {
  const {
    state, createLocalId, isUuid, formatNumber, formatReportDate, escapeHtml: escape,
    saveLocalRemittanceReceipts: save, ensurePermission, recordAudit, renderAll, syncWithSupabase,
    setAppView, showToast,
  } = deps;
  const $ = (id) => document.getElementById(id);
  let lastSyncIssue = '';

  function getRows() {
    return calculateVehicleSettlementRows({
      records: state.records,
      remittances: state.remittances,
      receipts: state.remittanceReceipts,
      sarafTransactions: state.sarafTransactions,
      customerInvoices: state.customerInvoices,
      dailyTransactions: state.dailyTransactions,
    });
  }

  function getRemittanceGross(remittanceId) {
    return state.records
      .filter((record) => String(record.remittance_id || '') === String(remittanceId))
      .reduce((sum, record) => sum + (Number(record.remittance) || 0), 0);
  }

  function renderRemittanceOptions(selectedId = '') {
    const select = $('settlementReceiptRemittance');
    if (!select) return;
    select.innerHTML = '<option value="">حواله را انتخاب کنید</option>' + state.remittances
      .slice()
      .sort((a, b) => String(b.remittance_date || '').localeCompare(String(a.remittance_date || '')))
      .map((remittance) => `<option value="${escape(remittance.id)}">${escape(remittance.remittance_number || '—')}</option>`)
      .join('');
    if (state.remittances.some((item) => String(item.id) === String(selectedId))) {
      select.value = selectedId;
    }
  }

  function receiptLimitHint() {
    const remittanceId = $('settlementReceiptRemittance')?.value;
    const hint = $('settlementReceiptLimitHint');
    const amount = $('settlementReceiptAmount');
    if (!hint || !amount) return;
    const existingId = $('settlementReceiptId').value;
    const limit = remittanceId
      ? calculateRemittanceReceiptLimit(
        remittanceId,
        getRemittanceGross(remittanceId),
        state.sarafTransactions,
        state.remittanceReceipts,
        existingId,
      )
      : 0;
    amount.max = String(limit);
    hint.textContent = remittanceId
      ? `حداکثر قابل ثبت پس از کسر صراف و دریافت‌های قبلی: ${formatNumber(limit)} افغانی.`
      : 'حواله را انتخاب کنید تا ماندهٔ مجاز دریافت نمایش داده شود.';
  }

  function statusLabel(status) {
    return ({
      not_recorded: 'دریافت ثبت نشده',
      open: 'باقی‌مانده دارد',
      partial: 'تسویهٔ بخشی',
      settled: 'تسویه‌شده',
      not_applicable: 'بدون حواله',
      none: 'فاکتور ثبت نشده',
    })[status] || status;
  }

  function render() {
    if (!$('vehicleSettlementsBody')) return;
    const rows = getRows();
    const unknownRemittances = new Set(rows
      .filter((row) => row.remittanceStatus === 'not_recorded')
      .map((row) => row.remittanceId)).size;
    const recordedOutstanding = rows
      .filter((row) => ['open', 'partial'].includes(row.remittanceStatus))
      .reduce((sum, row) => sum + row.outstanding, 0);
    const customerOutstanding = rows.reduce((sum, row) => sum + row.customerOutstanding, 0);
    $('settlementUnknownCount').textContent = formatNumber(unknownRemittances);
    $('settlementRemittanceOutstanding').textContent = formatNumber(recordedOutstanding);
    $('settlementCustomerOutstanding').textContent = formatNumber(customerOutstanding);
    $('settlementVehicleCount').textContent = formatNumber(rows.length);
    $('vehicleSettlementsBody').innerHTML = rows.map((row) => {
      const remittanceCell = row.remittanceId
        ? `${escape(row.remittanceNumber || '—')}<small class="form-hint">جمع: ${formatNumber(row.remittanceGross)}</small>`
        : '—';
      const received = row.remittanceStatus === 'not_recorded'
        ? '<span class="settlement-unknown">ثبت نشده</span>'
        : formatNumber(row.received);
      const remaining = row.remittanceStatus === 'not_recorded'
        ? '<span class="settlement-unknown">پس از ثبت دریافت مشخص می‌شود</span>'
        : formatNumber(row.outstanding);
      const action = row.remittanceId
        ? `<button class="action-btn" type="button" data-settlement-action="receive" data-remittance-id="${escape(row.remittanceId)}">ثبت دریافت</button>`
        : '—';
      return `<tr>
        <td><strong>${escape(row.plateNumber || '—')}</strong><small class="form-hint">${escape(row.customerName || '—')}</small></td>
        <td>${remittanceCell}</td>
        <td class="number-col">${formatNumber(row.sarafDeduction)}</td>
        <td class="number-col">${received}</td>
        <td class="number-col">${remaining}</td>
        <td><span class="settlement-status" data-status="${escape(row.remittanceStatus)}">${statusLabel(row.remittanceStatus)}</span></td>
        <td class="number-col">${formatNumber(row.customerInvoiced)}</td>
        <td class="number-col">${formatNumber(row.customerPaid)}</td>
        <td class="number-col">${formatNumber(row.customerOutstanding)}</td>
        <td><span class="settlement-status" data-status="${escape(row.customerStatus)}">${statusLabel(row.customerStatus)}</span></td>
        <td class="action-cell">${action}<button class="action-btn" type="button" data-settlement-action="customer">حساب مشتری</button></td>
      </tr>`;
    }).join('');
    $('vehicleSettlementsMobile').innerHTML = rows.map((row) => {
      const received = row.remittanceStatus === 'not_recorded' ? 'ثبت نشده' : formatNumber(row.received);
      const outstanding = row.remittanceStatus === 'not_recorded'
        ? 'پس از ثبت دریافت مشخص می‌شود' : formatNumber(row.outstanding);
      const remittanceActions = row.remittanceId
        ? `<button class="action-btn" type="button" data-permission="settle" data-settlement-action="receive" data-remittance-id="${escape(row.remittanceId)}">ثبت دریافت حواله</button>`
        : '';
      return `<article class="settlement-mobile-card">
        <header><strong>${escape(row.plateNumber || '—')}</strong><span>${escape(row.customerName || '—')}</span></header>
        <section aria-label="حساب حواله و صراف">
          <h4>حساب حواله و صراف</h4>
          <dl>
            <div><dt>شماره حواله</dt><dd>${escape(row.remittanceNumber || 'بدون حواله')}</dd></div>
            <div><dt>مجموع حواله</dt><dd>${formatNumber(row.remittanceGross)}</dd></div>
            <div><dt>کسر صراف</dt><dd>${formatNumber(row.sarafDeduction)}</dd></div>
            <div><dt>دریافت واقعی</dt><dd>${received}</dd></div>
            <div><dt>باقی‌مانده حواله</dt><dd>${outstanding}</dd></div>
            <div><dt>وضعیت</dt><dd><span class="settlement-status" data-status="${escape(row.remittanceStatus)}">${statusLabel(row.remittanceStatus)}</span></dd></div>
          </dl>
          ${remittanceActions}
        </section>
        <section aria-label="حساب مشتری">
          <h4>حساب مشتری جداگانه</h4>
          <dl>
            <div><dt>فاکتورها</dt><dd>${formatNumber(row.customerInvoiced)}</dd></div>
            <div><dt>پرداخت مشتری</dt><dd>${formatNumber(row.customerPaid)}</dd></div>
            <div><dt>مانده مشتری</dt><dd>${formatNumber(row.customerOutstanding)}</dd></div>
            <div><dt>وضعیت</dt><dd><span class="settlement-status" data-status="${escape(row.customerStatus)}">${statusLabel(row.customerStatus)}</span></dd></div>
          </dl>
          <button class="action-btn" type="button" data-settlement-action="customer">حساب مشتری</button>
        </section>
      </article>`;
    }).join('');
    $('vehicleSettlementsEmpty').hidden = rows.length > 0;

    renderRemittanceOptions($('settlementReceiptRemittance').value);
    const receipts = state.remittanceReceipts.slice()
      .sort((a, b) => String(b.transaction_date || '').localeCompare(String(a.transaction_date || '')));
    $('settlementReceiptsBody').innerHTML = receipts.map((receipt) => {
      const remittance = state.remittances.find((row) => String(row.id) === String(receipt.remittance_id));
      return `<tr>
        <td>${escape(formatReportDate(receipt.transaction_date))}</td>
        <td>${escape(remittance?.remittance_number || 'حوالهٔ حذف‌شده')}</td>
        <td class="number-col">${formatNumber(receipt.amount)}</td>
        <td>${escape(receipt.description || '—')}</td>
        <td>${receipt._pending_sync ? 'محلی؛ منتظر ارسال' : 'همگام‌شده'}</td>
        <td class="action-cell">
          <button type="button" class="action-btn" data-permission="write" data-receipt-action="edit" data-id="${escape(receipt.id)}">ویرایش</button>
          <button type="button" class="action-btn delete" data-permission="delete" data-receipt-action="delete" data-id="${escape(receipt.id)}">حذف</button>
        </td>
      </tr>`;
    }).join('');
    $('settlementReceiptsEmpty').hidden = receipts.length > 0;
    receiptLimitHint();
    if (lastSyncIssue) $('settlementSyncNotice').textContent = lastSyncIssue;
    $('settlementSyncNotice').hidden = !lastSyncIssue;
    deps.applyPermissions?.();
  }

  function resetForm() {
    $('settlementReceiptForm').reset();
    $('settlementReceiptId').value = '';
    $('settlementReceiptDate').value = deps.getTodayInputDate();
    $('settlementReceiptRemittance').disabled = false;
    $('settlementReceiptSave').textContent = 'ثبت دریافت حواله';
    $('settlementReceiptCancel').hidden = true;
    renderRemittanceOptions();
    receiptLimitHint();
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!ensurePermission('settle')) return;
    const id = $('settlementReceiptId').value;
    const existing = id && state.remittanceReceipts.find((row) => String(row.id) === String(id));
    if (id && !existing) {
      showToast('ثبت دریافت برای ویرایش پیدا نشد؛ صفحه را تازه کنید.', 'error');
      resetForm();
      return;
    }
    const remittanceId = $('settlementReceiptRemittance').value;
    const remittance = state.remittances.find((row) => String(row.id) === String(remittanceId));
    const amount = Number($('settlementReceiptAmount').value);
    const date = $('settlementReceiptDate').value;
    const description = $('settlementReceiptDescription').value.trim();
    const limit = calculateRemittanceReceiptLimit(
      remittanceId,
      getRemittanceGross(remittanceId),
      state.sarafTransactions,
      state.remittanceReceipts,
      id,
    );
    if (!remittance || !parseReportDate(date) || !Number.isFinite(amount) || amount <= 0 ||
        amount > 999999999999.99 || amount > limit + 0.005) {
      showToast(`حواله و تاریخ را بررسی کنید؛ دریافت باید مثبت و حداکثر ${formatNumber(limit)} باشد.`, 'error');
      return;
    }
    const now = new Date().toISOString();
    const row = {
      ...(existing || {}),
      id: existing?.id || createLocalId(),
      remittance_id: remittance.id,
      amount: Number(amount.toFixed(2)),
      transaction_date: date,
      description,
      created_at: existing?.created_at || now,
      updated_at: now,
      _pending_sync: true,
    };
    const previousReceipts = state.remittanceReceipts;
    state.remittanceReceipts = existing
      ? state.remittanceReceipts.map((item) => item.id === existing.id ? row : item)
      : [row, ...state.remittanceReceipts];
    try {
      save();
    } catch (error) {
      state.remittanceReceipts = previousReceipts;
      showToast('ذخیرهٔ محلی دریافت ناموفق شد؛ فضا را بررسی کنید و دوباره تلاش کنید.', 'error');
      return;
    }
    recordAudit(existing ? 'UPDATE' : 'INSERT', 'remittance_receipts', row, existing || null);
    resetForm();
    renderAll();
    showToast('دریافت در همین دستگاه ذخیره شد؛ همگام‌سازی پس از اتصال انجام می‌شود.', 'success');
    syncWithSupabase();
  }

  function handleAction(event) {
    const receiveButton = event.target.closest('[data-settlement-action]');
    if (receiveButton) {
      if (receiveButton.dataset.settlementAction === 'customer') {
        setAppView('customers');
        return;
      }
      if (!ensurePermission('settle')) return;
      resetForm();
      renderRemittanceOptions(receiveButton.dataset.remittanceId);
      $('settlementReceiptRemittance').value = receiveButton.dataset.remittanceId;
      receiptLimitHint();
      $('settlementReceiptForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('settlementReceiptAmount').focus();
      return;
    }
    const button = event.target.closest('[data-receipt-action]');
    if (!button) return;
    const row = state.remittanceReceipts.find((item) => String(item.id) === String(button.dataset.id));
    if (!row) return;
    if (button.dataset.receiptAction === 'edit') {
      if (!ensurePermission('settle')) return;
      renderRemittanceOptions(row.remittance_id);
      $('settlementReceiptId').value = row.id;
      $('settlementReceiptRemittance').value = row.remittance_id;
      $('settlementReceiptRemittance').disabled = true;
      $('settlementReceiptAmount').value = row.amount;
      $('settlementReceiptDate').value = row.transaction_date;
      $('settlementReceiptDescription').value = row.description || '';
      $('settlementReceiptSave').textContent = 'ذخیره ویرایش';
      $('settlementReceiptCancel').hidden = false;
      receiptLimitHint();
      $('settlementReceiptForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (button.dataset.receiptAction !== 'delete' || !ensurePermission('delete')) return;
    if (!confirm('این دریافت از تاریخچه حواله حذف شود؟ ماندهٔ حواله دوباره محاسبه می‌شود.')) return;
    const previousReceipts = state.remittanceReceipts;
    const previousDeletes = state.pendingRemittanceReceiptDeletes;
    state.remittanceReceipts = state.remittanceReceipts.filter((item) => String(item.id) !== String(row.id));
    if (isUuid(row.id)) {
      state.pendingRemittanceReceiptDeletes = [...new Set([...state.pendingRemittanceReceiptDeletes, row.id])];
    }
    try {
      save();
    } catch (error) {
      state.remittanceReceipts = previousReceipts;
      state.pendingRemittanceReceiptDeletes = previousDeletes;
      showToast('حذف در دستگاه ذخیره نشد؛ ثبت قبلی حفظ شد.', 'error');
      return;
    }
    recordAudit('DELETE', 'remittance_receipts', row);
    renderAll();
    syncWithSupabase();
  }

  async function syncRemittanceReceipts() {
    if (!state.supabaseClient || !state.user) return false;
    try {
      for (const id of state.pendingRemittanceReceiptDeletes.slice()) {
        const { error } = await state.supabaseClient.from('remittance_receipts').delete().eq('id', id);
        if (error) throw error;
        state.pendingRemittanceReceiptDeletes = state.pendingRemittanceReceiptDeletes.filter((item) => item !== id);
        save();
      }
      const remote = await fetchAllRows(state.supabaseClient, 'remittance_receipts');
      state.remittanceReceipts = mergeSyncedRows(
        remote.map((row) => ({ ...row, amount: Number(row.amount) || 0 })),
        state.remittanceReceipts,
        state.pendingRemittanceReceiptDeletes,
      );
      save();
      for (const row of state.remittanceReceipts.slice()) {
        if (!row._pending_sync || row._sync_conflict) continue;
        const parent = state.remittances.find((item) => String(item.id) === String(row.remittance_id));
        if (!parent || !isUuid(parent.id) || parent._pending_sync || parent._sync_conflict) continue;
        row.updated_at ||= new Date().toISOString();
        const payload = {
          remittance_id: row.remittance_id,
          amount: Number(row.amount) || 0,
          transaction_date: row.transaction_date,
          description: row.description || '',
          updated_at: row.updated_at,
        };
        if (isUuid(row.id)) payload.id = row.id;
        const { error } = await uploadQueuedRow(
          state.supabaseClient,
          'remittance_receipts',
          payload,
          row,
          { normalize: (saved) => ({ amount: Number(saved.amount) || 0 }), persist: save },
        );
        if (error) throw error;
        save();
      }
      lastSyncIssue = '';
      return !state.remittanceReceipts.some((row) => row._pending_sync || row._sync_conflict);
    } catch (error) {
      const message = String(error?.message || '');
      const missingTable = /remittance_receipts/i.test(message) &&
        /(relation|table|schema cache|could not find|does not exist)/i.test(message);
      lastSyncIssue = missingTable
        ? 'تاریخچهٔ دریافت فقط در همین دستگاه ذخیره است؛ migration دریافت حواله هنوز در Supabase اجرا نشده.'
        : describeSyncFailure(error).replace(
          'ثبت‌های محلی محفوظ‌اند',
          'ثبت دریافت در این دستگاه محفوظ است',
        );
      console.error('Remittance receipt sync failed', error);
      return false;
    }
  }

  function getSyncIssue() {
    return lastSyncIssue;
  }

  function saveConflictData() {
    save();
    render();
  }

  function getExcelRows() {
    return getRows().map((row) => ({
      'شماره موتر': row.plateNumber,
      'نام مشتری': row.customerName,
      'شماره حواله': row.remittanceNumber,
      'مجموع حواله': row.remittanceGross,
      'کسر صراف': row.sarafDeduction,
      'دریافت ثبت‌شده از صراف': row.received,
      'مانده حواله': row.remittanceStatus === 'not_recorded' ? 'ثبت دریافت نشده' : row.outstanding,
      'فاکتور مشتری': row.customerInvoiced,
      'پرداخت مشتری': row.customerPaid,
      'مانده مشتری': row.customerOutstanding,
    }));
  }

  $('settlementReceiptForm')?.addEventListener('submit', handleSubmit);
  $('settlementReceiptCancel')?.addEventListener('click', resetForm);
  $('settlementReceiptRemittance')?.addEventListener('change', receiptLimitHint);
  $('vehicleSettlementsBody')?.addEventListener('click', handleAction);
  $('vehicleSettlementsMobile')?.addEventListener('click', handleAction);
  $('settlementReceiptsBody')?.addEventListener('click', handleAction);
  $('btnExportVehicleSettlements')?.addEventListener('click', () => {
    if (!window.XLSX) return showToast('ابزار ساخت فایل اکسل در دسترس نیست.', 'error');
    const worksheet = window.XLSX.utils.json_to_sheet(getExcelRows());
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, worksheet, 'تسویه موترها');
    window.XLSX.writeFile(workbook, 'gomrok-vehicle-settlements.xlsx');
  });
  $('btnPrintVehicleSettlements')?.addEventListener('click', () => {
    document.body.classList.add('print-vehicle-settlements');
    window.print();
    window.setTimeout(() => document.body.classList.remove('print-vehicle-settlements'), 1000);
  });
  window.addEventListener('afterprint', () => document.body.classList.remove('print-vehicle-settlements'));

  return {
    render,
    syncRemittanceReceipts,
    getSyncIssue,
    saveConflictData,
    getExcelRows,
    resetForm,
  };
}
