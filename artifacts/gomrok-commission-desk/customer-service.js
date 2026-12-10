import {
  calculateCustomerAccountSummary,
  calculateInvoicePaymentSummary,
} from './customer-domain.js';
import { parseReportDate } from './partner-domain.js';
import { fetchAllRows, mergeSyncedRows, uploadQueuedRow } from './sync-utils.js';

export function createCustomerService(deps) {
  const {
    state, createLocalId, isUuid, getTodayInputDate, formatNumber, formatReportDate,
    escapeHtml: escape, saveLocalCustomerData: save, render: renderAll,
    showToast, syncWithSupabase, ensurePermission, recordAudit, setAppView,
    resetDailyTransactionForm, updateDailyTransactionForm,
  } = deps;
  const $ = (id) => document.getElementById(id);
  const vehicle = (id) => state.records.find((row) => String(row.id) === String(id));
  const invoice = (id) => state.customerInvoices.find((row) => String(row.id) === String(id));

  function renderCustomerVehicleOptions() {
    const selected = $('customerVehicleId').value;
    $('customerVehicleId').innerHTML = '<option value="">بدون ارتباط با موتر</option>' +
      state.records.map((row) => `<option value="${escape(row.id)}">${escape(row.plate_number)} — ${escape(row.customer_name)}</option>`).join('');
    if (vehicle(selected)) $('customerVehicleId').value = selected;
  }

  function renderDailyInvoiceOptions() {
    const selected = $('dailyCustomerInvoiceId').value;
    const editing = $('dailyTransactionId').value;
    $('dailyCustomerInvoiceId').innerHTML = '<option value="">فاکتور را انتخاب کنید</option>' +
      state.customerInvoices.map((row) => {
        const summary = calculateInvoicePaymentSummary(row, state.dailyTransactions, editing);
        if (summary.outstanding <= 0 && String(row.id) !== String(selected)) return '';
        return `<option value="${escape(row.id)}">${escape(row.invoice_number)} — ${escape(row.customer_name)} (${formatNumber(summary.outstanding)})</option>`;
      }).join('');
    if (invoice(selected)) $('dailyCustomerInvoiceId').value = selected;
    updateDailyInvoiceHint();
  }

  function updateDailyInvoiceHint() {
    const active = $('dailyTransactionType').value === 'customer_payment';
    $('dailyTransactionInvoiceGroup').hidden = !active;
    $('dailyCustomerInvoiceId').required = active;
    $('dailyInvoiceHint').hidden = !active;
    if (!active) {
      $('dailyTransactionAmount').removeAttribute('max');
      return;
    }
    const selected = invoice($('dailyCustomerInvoiceId').value);
    const summary = selected && calculateInvoicePaymentSummary(selected, state.dailyTransactions, $('dailyTransactionId').value);
    $('dailyInvoiceHint').textContent = summary
      ? `ماندهٔ قابل دریافت: ${formatNumber(summary.outstanding)}. این دریافت یک بار در درآمد روزانه ثبت می‌شود.`
      : 'ابتدا فاکتور مستقل مشتری را ثبت یا انتخاب کنید.';
    if (summary) $('dailyTransactionAmount').max = String(Math.max(0, summary.outstanding));
    else $('dailyTransactionAmount').removeAttribute('max');
  }

  function renderCustomerAccounts() {
    renderCustomerVehicleOptions();
    renderDailyInvoiceOptions();
    const search = $('customerSearchInput').value.trim().toLocaleLowerCase();
    const rows = state.customerInvoices.filter((row) =>
      [row.customer_name, row.invoice_number, vehicle(row.vehicle_id)?.plate_number, row.description]
        .join(' ').toLocaleLowerCase().includes(search));
    const summary = calculateCustomerAccountSummary(rows, state.dailyTransactions);
    $('customerKpiInvoiced').textContent = formatNumber(summary.invoiced);
    $('customerKpiPaid').textContent = formatNumber(summary.paid);
    $('customerKpiOutstanding').textContent = formatNumber(summary.outstanding);
    $('customerBalancesBody').innerHTML = summary.customers.map((row) => `<tr>
      <td>${escape(row.customerName)}</td><td>${formatNumber(row.invoiceCount)}</td>
      <td class="number-col">${formatNumber(row.invoiced)}</td><td class="number-col">${formatNumber(row.paid)}</td>
      <td class="number-col">${formatNumber(row.outstanding)}</td></tr>`).join('');
    $('customerVehicleBalancesBody').innerHTML = summary.vehicles.map((row) => `<tr>
      <td>${escape(vehicle(row.vehicleId)?.plate_number || 'موتر حذف‌شده')}</td>
      <td>${escape(row.customerName)}</td><td class="number-col">${formatNumber(row.invoiced)}</td>
      <td class="number-col">${formatNumber(row.paid)}</td><td class="number-col">${formatNumber(row.outstanding)}</td></tr>`).join('');
    $('customerInvoicesBody').innerHTML = summary.invoices
      .sort((a, b) => String(b.invoice.invoice_date).localeCompare(String(a.invoice.invoice_date)))
      .map(({ invoice: row, paid, outstanding }) => `<tr>
        <td>${escape(row.invoice_number)}</td><td>${escape(row.customer_name)}</td>
        <td>${escape(vehicle(row.vehicle_id)?.plate_number || '—')}</td>
        <td>${escape(formatReportDate(row.invoice_date))}</td><td>${escape(formatReportDate(row.due_date))}</td>
        <td class="number-col">${formatNumber(row.amount)}</td><td class="number-col">${formatNumber(paid)}</td>
        <td class="number-col">${formatNumber(outstanding)}</td><td class="row-actions action-cell">
          <button type="button" class="action-btn" data-customer-action="edit" data-id="${escape(row.id)}">ویرایش</button>
          ${outstanding > 0 ? `<button type="button" class="action-btn" data-customer-action="receive" data-id="${escape(row.id)}">دریافت</button>` : '<span class="settled-label">تسویه‌شده</span>'}
          <button type="button" class="action-btn delete" data-permission="delete" data-customer-action="delete" data-id="${escape(row.id)}">حذف</button>
        </td></tr>`).join('');
    $('customerBalancesEmpty').hidden = summary.customers.length > 0;
    $('customerVehicleBalancesEmpty').hidden = summary.vehicles.length > 0;
    $('customerInvoicesEmpty').hidden = summary.invoices.length > 0;
    if (!$('customerInvoiceDate').value) $('customerInvoiceDate').value = getTodayInputDate();
    deps.applyPermissions?.();
  }

  function handleCustomerVehicleChange() {
    const selected = vehicle($('customerVehicleId').value);
    if (selected && !$('customerInvoiceName').value.trim()) $('customerInvoiceName').value = selected.customer_name;
  }

  function handleCustomerInvoiceSubmit(event) {
    event.preventDefault();
    if (!ensurePermission('write')) return;
    const id = $('customerInvoiceId').value;
    const existing = invoice(id);
    if (id && !existing) return showToast('فاکتور ویرایش‌شده دیگر موجود نیست.', 'error');
    const amount = Number($('customerInvoiceAmount').value);
    const name = $('customerInvoiceName').value.trim();
    const number = $('customerInvoiceNumber').value.trim();
    const date = $('customerInvoiceDate').value;
    const due = $('customerInvoiceDueDate').value;
    const vehicleId = $('customerVehicleId').value || null;
    if (!name || !number || !Number.isFinite(amount) || amount <= 0 || amount > 999999999999.99 ||
        !parseReportDate(date) || (due && (!parseReportDate(due) || due < date)) || (vehicleId && !vehicle(vehicleId))) {
      return showToast('نام، شماره، مبلغ مثبت و تاریخ معتبر وارد کنید؛ سررسید نباید قبل از تاریخ فاکتور باشد.', 'error');
    }
    if (state.customerInvoices.some((row) => row.id !== id && row.invoice_number.trim().toLocaleLowerCase() === number.toLocaleLowerCase())) {
      return showToast('شمارهٔ فاکتور تکراری است.', 'error');
    }
    const paid = existing ? calculateInvoicePaymentSummary(existing, state.dailyTransactions).paid : 0;
    if (amount + 0.005 < paid) return showToast('مبلغ فاکتور نمی‌تواند کمتر از پرداخت‌های ثبت‌شده باشد.', 'error');
    const now = new Date().toISOString();
    const row = { ...(existing || {}), id: existing?.id || createLocalId(), customer_name: name,
      invoice_number: number, amount: Number(amount.toFixed(2)), invoice_date: date, due_date: due || null,
      vehicle_id: vehicleId, description: $('customerInvoiceDescription').value.trim(),
      created_at: existing?.created_at || now, updated_at: now, _pending_sync: true };
    if (existing) state.customerInvoices = state.customerInvoices.map((item) => item.id === row.id ? row : item);
    else state.customerInvoices.unshift(row);
    recordAudit(existing ? 'UPDATE' : 'INSERT', 'customer_invoices', row, existing);
    save();
    resetCustomerInvoiceForm();
    renderAll();
    showToast('فاکتور در حافظهٔ محلی ذخیره شد.', 'success');
    syncWithSupabase();
  }

  function handleCustomerInvoiceAction(event) {
    const button = event.target.closest('[data-customer-action]');
    const row = button && invoice(button.dataset.id);
    if (!row) return;
    const action = button.dataset.customerAction;
    if (action === 'edit') {
      if (!ensurePermission('write')) return;
      renderCustomerVehicleOptions();
      for (const [id, value] of Object.entries({
        customerInvoiceId: row.id, customerInvoiceName: row.customer_name, customerInvoiceNumber: row.invoice_number,
        customerVehicleId: row.vehicle_id, customerInvoiceDate: row.invoice_date, customerInvoiceDueDate: row.due_date,
        customerInvoiceAmount: row.amount, customerInvoiceDescription: row.description,
      })) $(id).value = value ?? '';
      $('btnSaveCustomerInvoice').textContent = 'ذخیره ویرایش';
      $('btnCancelCustomerEdit').hidden = false;
      $('customerInvoiceForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (action === 'receive') {
      if (!ensurePermission('write')) return;
      resetDailyTransactionForm();
      $('dailyTransactionType').value = 'customer_payment';
      updateDailyTransactionForm();
      $('dailyCustomerInvoiceId').value = row.id;
      updateDailyInvoiceHint();
      setAppView('daily');
      $('dailyTransactionAmount').focus();
    } else if (action === 'delete') {
      if (!ensurePermission('delete')) return;
      if (calculateInvoicePaymentSummary(row, state.dailyTransactions).paid > 0) {
        return showToast('فاکتور دارای پرداخت حذف نمی‌شود؛ ابتدا پرداخت‌ها را بررسی کنید.', 'error');
      }
      if (!confirm(`فاکتور ${row.invoice_number} بدون پرداخت حذف شود؟`)) return;
      state.customerInvoices = state.customerInvoices.filter((item) => item.id !== row.id);
      if (isUuid(row.id)) state.pendingCustomerInvoiceDeletes = [...new Set([...state.pendingCustomerInvoiceDeletes, row.id])];
      recordAudit('DELETE', 'customer_invoices', row);
      if ($('customerInvoiceId').value === row.id) resetCustomerInvoiceForm();
      save();
      renderAll();
      syncWithSupabase();
    }
  }

  function resetCustomerInvoiceForm() {
    $('customerInvoiceForm').reset();
    $('customerInvoiceId').value = '';
    $('customerInvoiceDate').value = getTodayInputDate();
    $('btnSaveCustomerInvoice').textContent = 'ثبت فاکتور';
    $('btnCancelCustomerEdit').hidden = true;
  }

  function getCustomerInvoiceExcelData() {
    return calculateCustomerAccountSummary(state.customerInvoices, state.dailyTransactions).invoices.map(({ invoice: row, paid, outstanding }) => ({
      'شناسه فاکتور': row.id, 'شماره فاکتور': row.invoice_number, 'نام مشتری': row.customer_name,
      'شناسه موتر': row.vehicle_id || '', 'شماره موتر': vehicle(row.vehicle_id)?.plate_number || '',
      'تاریخ فاکتور': row.invoice_date, 'سررسید': row.due_date || '', 'مبلغ فاکتور': Number(row.amount),
      'پرداخت‌شده': paid, 'مانده': outstanding, 'شرح': row.description || '',
    }));
  }

  async function syncInvoices() {
    for (const id of state.pendingCustomerInvoiceDeletes.slice()) {
      const { error } = await state.supabaseClient.from('customer_invoices').delete().eq('id', id);
      if (error) throw error;
      state.pendingCustomerInvoiceDeletes = state.pendingCustomerInvoiceDeletes.filter((item) => item !== id);
      save();
    }
    const data = await fetchAllRows(state.supabaseClient, 'customer_invoices');
    const local = state.customerInvoices.slice();
    state.customerInvoices = mergeSyncedRows(data.map((row) => ({ ...row, amount: Number(row.amount) })), local, state.pendingCustomerInvoiceDeletes);
    save();
    for (const row of state.customerInvoices.filter((item) => item._pending_sync && !item._sync_conflict)) {
      const parent = row.vehicle_id && vehicle(row.vehicle_id);
      if (row.vehicle_id &&
          (!parent || !isUuid(parent.id) || parent._pending_sync || parent._sync_conflict)) continue;
      row.updated_at ||= new Date().toISOString();
      const payload = { id: row.id, invoice_number: row.invoice_number, customer_name: row.customer_name,
        amount: Number(row.amount), invoice_date: row.invoice_date, due_date: row.due_date || null,
        vehicle_id: row.vehicle_id || null, description: row.description || '', updated_at: row.updated_at };
      const { error: writeError } = await uploadQueuedRow(
        state.supabaseClient,
        'customer_invoices',
        payload,
        row,
        {
          normalize: (saved) => ({ amount: Number(saved.amount) || 0 }),
          persist: save,
        },
      );
      if (writeError) throw writeError;
      save();
    }
    return !state.customerInvoices.some((row) => row._pending_sync || row._sync_conflict);
  }

  return { renderCustomerAccounts, renderCustomerVehicleOptions, renderDailyInvoiceOptions, updateDailyInvoiceHint,
    handleCustomerVehicleChange, handleCustomerInvoiceSubmit, handleCustomerInvoiceAction, resetCustomerInvoiceForm,
    getCustomerInvoiceExcelData, syncInvoices };
}
