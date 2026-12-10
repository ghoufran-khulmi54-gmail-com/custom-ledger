import { getUserRole, hasPermission } from './access-domain.js';
import { BACKUP_DELETE_QUEUES, BACKUP_FIELDS, createAccountingBackup, planBackupMerge } from './backup-domain.js';

const ENTITY_LABELS = {
  truck_commissions: 'موتر', records: 'موتر', remittances: 'حواله', partners: 'شریک',
  partner_transactions: 'حساب غفران', saraf_transactions: 'جان‌محمد صراف',
  daily_transactions: 'دفتر روزانه', customer_invoices: 'فاکتور مشتری',
  clearance_tracking_cases: 'پروندهٔ پیگیری ترخیص', clearanceTrackingCases: 'پروندهٔ پیگیری ترخیص',
  backup: 'پشتیبان', reports: 'گزارش', workbook: 'اکسل',
};
const ACTION_LABELS = {
  INSERT: 'ثبت', UPDATE: 'ویرایش', DELETE: 'حذف', EXPORT: 'خروجی',
  RESTORE: 'بازگردانی', PRINT: 'چاپ', IMPORT: 'ورود فایل', RESOLVE: 'انتخاب نسخه',
};
const STORAGE_AUDIT = 'gomrok_audit_events';
const entityCollection = {
  truck_commissions: 'records', remittances: 'remittances', partners: 'partners',
  partner_transactions: 'partnerTransactions', saraf_transactions: 'sarafTransactions',
  daily_transactions: 'dailyTransactions', customer_invoices: 'customerInvoices',
  clearance_tracking_cases: 'clearanceTrackingCases',
};

export function createAdminService(deps) {
  const { state, storageKeys, render, saveAllData, recomputeRecords, showToast, syncWithSupabase,
    escapeHtml: escape, ensurePermission } = deps;
  const $ = (id) => document.getElementById(id);
  let historyLimit = 500;
  let historyError = '';
  let remoteLoaded = false;
  let storageEstimateTimer = null;
  let storageEstimateInFlight = false;
  let storageEstimatePending = false;
  let storageWarningActive = false;
  let pendingRestore = null;
  const STORAGE_WARNING_THRESHOLD = 0.9;
  const STORAGE_WARNING_RESET_THRESHOLD = 0.85;

  function load() {
    try {
      const entries = JSON.parse(localStorage.getItem(STORAGE_AUDIT) || '[]');
      if (!Array.isArray(entries)) throw new Error('invalid history');
      // Whitelist fields: never copy sessions or credentials into history/backup.
      state.localAuditEvents = entries.map((row) => Object.fromEntries(
        BACKUP_FIELDS.localAuditEvents.split(' ').filter((key) => row[key] != null).map((key) => [key, row[key]])));
    } catch {
      state.localAuditEvents = [];
      showToast('تاریخچهٔ محلی قابل خواندن نیست؛ فایل فعلی حذف نشده است.', 'error');
    }
    state.remoteAuditEvents = [];
  }

  function createAuditEvent(action, entity, row = {}, previous = null) {
    const fields = (BACKUP_FIELDS[entityCollection[entity]]?.split(' ') || [])
      .filter((key) => entity !== 'clearance_tracking_cases' || key !== 'tracking_code');
    const comparable = (value) => value && typeof value === 'object'
      ? JSON.stringify(value) : String(value ?? '');
    const changed = fields.filter((key) => !['id', 'created_at', 'updated_at'].includes(key) &&
      (action !== 'UPDATE' || comparable(previous?.[key]) !== comparable(row[key])));
    const display = (value) => String(value && typeof value === 'object'
      ? JSON.stringify(value) : value ?? '—').slice(0, 80);
    const summary = action === 'RESOLVE'
      ? String(row.summary || row.id || '').slice(0, 500)
      : changed.slice(0, 8).map((key) => action === 'UPDATE'
        ? `${key}: ${display(previous?.[key])} ← ${display(row[key])}`
        : `${key}: ${display(row[key])}`).join('؛ ') || display(row.summary || row.id || '');
    const event = { id: crypto.randomUUID(), actor_id: state.user?.id || '', action, entity,
      record_id: String(row.id || ''), summary, occurred_at: new Date().toISOString() };
    return event;
  }

  function recordAudit(action, entity, row = {}, previous = null) {
    const event = createAuditEvent(action, entity, row, previous);
    const previousEvents = state.localAuditEvents || [];
    state.localAuditEvents = [...previousEvents, event];
    try {
      localStorage.setItem(STORAGE_AUDIT, JSON.stringify(state.localAuditEvents));
    } catch {
      state.localAuditEvents = previousEvents;
      showToast('ذخیرهٔ تاریخچهٔ محلی ناموفق بود؛ پیش از ادامه پشتیبان بگیرید و فضای دستگاه را خالی کنید.',
        'error', { label: 'دریافت پشتیبان', onClick: downloadBackupAfterStorageFailure });
    }
    renderHistory();
    return event;
  }

  function applyPermissions() {
    const role = getUserRole(state.user);
    const legacy = role === 'admin' && !state.user?.app_metadata?.role;
    if ($('roleStatusText')) $('roleStatusText').textContent = role === 'admin' ? 'مدیر' : role === 'staff' ? 'کارمند' : 'بدون دسترسی';
    if ($('rolePolicyHint')) $('rolePolicyHint').textContent = legacy
      ? 'حساب مجاز قدیمی فعلاً دسترسی مدیر دارد تا مالک قفل نشود. مالک باید نقش admin یا staff را در app_metadata و migration دسترسی را در Supabase تنظیم کند.'
      : 'کارمند ثبت و ویرایش عادی دارد؛ حذف، تسویه شریک، ورود اکسل و بازگردانی فقط برای مدیر است. اجرای migration دسترسی روی سرور ضروری است.';
    document.querySelectorAll('[data-permission]').forEach((element) => {
      const allowed = hasPermission(state.user, element.dataset.permission);
      element.disabled = !allowed;
      element.setAttribute('aria-disabled', String(!allowed));
      if (!allowed) element.title = 'این عملیات فقط برای مدیر مجاز است.';
    });
    const settlement = $('dailyTransactionType')?.querySelector('[value="partner_settlement"]');
    if (settlement) settlement.disabled = !hasPermission(state.user, 'settle');
  }

  function renderHistory() {
    if (!$('historyBody')) return;
    const search = $('historySearchInput').value.trim().toLocaleLowerCase();
    const rows = [
      ...(state.remoteAuditEvents || []).map((row) => ({
        id: row.id, actor_id: row.actor_id, action: row.action, entity: row.table_name,
        record_id: row.record_id, occurred_at: row.occurred_at,
        summary: summarizeServerChange(row), source: 'server',
      })),
      ...(state.localAuditEvents || []).map((row) => ({ ...row, source: 'local' })),
    ].filter((row) => [row.actor_id, ACTION_LABELS[row.action], ENTITY_LABELS[row.entity], row.record_id, row.summary]
      .join(' ').toLocaleLowerCase().includes(search))
      .sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at)));
    $('historyBody').innerHTML = rows.map((row) => `<tr>
      <td>${escape(new Date(row.occurred_at).toLocaleString('fa-AF'))}</td>
      <td title="${escape(row.actor_id || '')}">${escape(row.actor_id ? row.actor_id === state.user?.id ? 'شما' : row.actor_id.slice(0, 8) : '—')}</td>
      <td>${escape(ACTION_LABELS[row.action] || row.action)}</td>
      <td>${escape(ENTITY_LABELS[row.entity] || row.entity)} <small>${escape(row.record_id || '')}</small></td>
      <td class="history-summary">${escape(row.summary || '—')}</td>
      <td>${row.source === 'server' ? 'سرور؛ ثبت خودکار' : 'محلی؛ قابل تغییر در دستگاه'}</td></tr>`).join('');
    $('historyEmpty').hidden = rows.length > 0;
    $('historyStatus').textContent = historyError
      ? `تاریخچهٔ سرور در دسترس نیست: ${historyError}. رویدادهای محلی قابل مشاهده‌اند.`
      : `${remoteLoaded ? `تا ${historyLimit} رویداد اخیر سرور دریافت شد.` : 'تاریخچهٔ سرور هنوز دریافت نشده است.'} تاریخچهٔ محلی جای ثبت قابل اعتماد سرور را نمی‌گیرد.`;
    if ($('historyLoadMore')) $('historyLoadMore').hidden = (state.remoteAuditEvents || []).length < historyLimit;
  }

  function summarizeServerChange(row) {
    const normalize = (data) => {
      const result = { ...(data || {}) };
      if (row.table_name === 'truck_commissions') {
        for (const [key, column] of Object.entries({
          plate_number: 'plate', customer_name: 'customer', border_date: 'gate_entry_date',
          customs_entry_date: 'inspection_date', clearance_date: 'exit_date',
        })) if (result[column] !== undefined) result[key] = result[column];
      }
      return result;
    };
    const before = normalize(row.before_data);
    const after = normalize(row.after_data);
    const keys = (BACKUP_FIELDS[entityCollection[row.table_name]] || '').split(' ')
      .filter((key) => key && !['id', 'created_at', 'updated_at'].includes(key));
    const comparable = (value) => value && typeof value === 'object'
      ? JSON.stringify(value) : String(value ?? '');
    const display = (value) => String(value && typeof value === 'object'
      ? JSON.stringify(value) : value ?? '—').slice(0, 60);
    return keys.filter((key) => comparable(before[key]) !== comparable(after[key])).slice(0, 8)
      .map((key) => `${key}: ${display(before[key])} ← ${display(after[key])}`).join('؛ ');
  }

  async function syncHistory() {
    if (!state.user) return false;
    try {
      const { data, error } = await state.supabaseClient.from('audit_events').select('*')
        .order('occurred_at', { ascending: false }).range(0, historyLimit - 1);
      if (error) throw error;
      state.remoteAuditEvents = data || [];
      remoteLoaded = true;
      historyError = '';
      renderHistory();
      return true;
    } catch {
      historyError = 'اتصال یا migration تاریخچه را بررسی کنید';
      renderHistory();
      return false;
    }
  }

  function downloadBackup(prefix = 'gomrok-backup') {
    const json = JSON.stringify(createAccountingBackup(state), null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${prefix}-${new Date().toISOString().replaceAll(':', '-')}.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadBackupAfterStorageFailure() {
    if (!ensurePermission('backup')) return false;
    downloadBackup('gomrok-before-storage-retry');
    if ($('backupStatusText')) $('backupStatusText').textContent =
      'پشتیبان پیش از تلاش دوباره دانلود شد؛ آن را در محل امن نگه دارید.';
    $('settingsModal')?.classList.add('open');
    showToast('پشتیبان دانلود شد؛ اکنون فضای دستگاه را خالی کنید و ثبت را دوباره انجام دهید.', 'success');
    return true;
  }

  function openBackupFlow() {
    $('settingsModal')?.classList.add('open');
    $('backupStatusText').textContent = hasPermission(state.user, 'backup')
      ? 'برآورد فضای مرورگر به حد هشدار نزدیک شده است؛ اکنون فایل پشتیبان را دریافت کنید.'
      : 'فضای ذخیره‌سازی مرورگر رو به اتمام است؛ از مدیر بخواهید فایل پشتیبان دریافت کند.';
    if (hasPermission(state.user, 'backup')) $('btnBackupExport')?.focus();
    return true;
  }

  async function checkStorageEstimate() {
    const storage = globalThis.navigator?.storage;
    if (typeof storage?.estimate !== 'function') return;
    if (storageEstimateInFlight) {
      storageEstimatePending = true;
      return;
    }

    storageEstimateInFlight = true;
    try {
      const { usage, quota } = await storage.estimate();
      if (!Number.isFinite(usage) || !Number.isFinite(quota) || usage < 0 || quota <= 0) return;

      const ratio = usage / quota;
      if (ratio < STORAGE_WARNING_RESET_THRESHOLD) storageWarningActive = false;
      if (ratio < STORAGE_WARNING_THRESHOLD || storageWarningActive) return;

      storageWarningActive = true;
      const percent = Math.round(ratio * 100);
      showToast(
        `برآورد فضای ذخیره‌سازی مرورگر حدود ${percent}٪ است؛ این عدد تقریبی است و ظرفیت واقعی ممکن است متفاوت باشد. اکنون پشتیبان بگیرید.`,
        'info',
        { label: 'رفتن به پشتیبان', onClick: openBackupFlow },
      );
    } catch {
      // Storage estimates are advisory; unavailable estimates must not affect saving.
    } finally {
      storageEstimateInFlight = false;
      if (storageEstimatePending) {
        storageEstimatePending = false;
        scheduleStorageEstimateCheck();
      }
    }
  }

  function scheduleStorageEstimateCheck() {
    if (storageEstimateTimer !== null) clearTimeout(storageEstimateTimer);
    storageEstimateTimer = setTimeout(() => {
      storageEstimateTimer = null;
      void checkStorageEstimate();
    }, 1000);
  }

  function clearRestorePreview() {
    pendingRestore = null;
    const details = $('backupPreviewDetails');
    const actions = $('backupPreviewActions');
    if (details) details.hidden = true;
    if (actions) actions.hidden = true;
    updateRestoreRecoveryOption();
  }

  function pendingDeleteCount() {
    return BACKUP_DELETE_QUEUES.reduce((sum, key) => sum + new Set(state[key] || []).size, 0);
  }

  function restoreStateSnapshot() {
    const backup = createAccountingBackup(state);
    return JSON.stringify({
      data: backup.data,
      pendingDeletes: Object.fromEntries(BACKUP_DELETE_QUEUES.map((key) => [key, backup.pendingDeletes[key]])),
    });
  }

  function updateRestoreRecoveryOption() {
    const option = $('backupRestorePendingDeletes');
    const wrapper = $('backupRestoreRecoveryOption');
    if (!option) return;
    const count = pendingDeleteCount();
    if (wrapper) wrapper.hidden = count === 0;
    option.disabled = count === 0 || !hasPermission(state.user, 'restore');
  }

  function renderRestorePreview(preview, document, stateSnapshot, restorePendingDeletes = false) {
    const details = $('backupPreviewDetails');
    const list = $('backupPreviewPayouts');
    const actions = $('backupPreviewActions');
    if (!details || !list || !actions) return;
    pendingRestore = { document, preview, stateSnapshot, restorePendingDeletes };
    list.innerHTML = preview.payoutSplits.length
      ? preview.payoutSplits.map((payout) => {
        const title = payout.description || payout.transactionDate || 'پرداخت شریک';
        const allocations = payout.allocations.length
          ? payout.allocations
          : [{ vehicleLabel: 'موتر پیوند نشده', amount: payout.amount }];
        return `<article class="backup-payout-card">
          <header><strong>${escape(title)}</strong><span>${escape(payout.partnerName)}</span></header>
          <p class="backup-payout-total">مبلغ کل: <strong>${escape(Number(payout.amount).toLocaleString('fa-AF'))} افغانی</strong></p>
          <ul class="backup-payout-amounts">${allocations.map((allocation) =>
            `<li><span>${escape(allocation.vehicleLabel)}</span><span>${escape(Number(allocation.amount).toLocaleString('fa-AF'))} افغانی</span></li>`,
          ).join('')}</ul>
        </article>`;
      }).join('')
      : '<p class="backup-preview-empty">در میان رکوردهای تازه، پرداخت شریک وجود ندارد.</p>';
    details.hidden = false;
    actions.hidden = false;
    $('backupRestoreConfirm').hidden = preview.added === 0 && preview.cancelledDeleteCount === 0;
    $('backupRestoreConfirm').textContent = restorePendingDeletes
      ? 'تأیید بازگردانی و لغو صف‌های حذف'
      : 'تأیید و ادغام';
    if ($('backupRestorePendingDeletes')) $('backupRestorePendingDeletes').disabled = true;
  }

  async function restoreBackup(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    clearRestorePreview();
    if (!file || !ensurePermission('restore')) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('حداکثر حجم پشتیبان ۱۰ مگابایت است.');
      if (state.syncInFlight) await state.syncInFlight;
      const parsed = JSON.parse(await file.text());
      const restorePendingDeletes = Boolean($('backupRestorePendingDeletes')?.checked && pendingDeleteCount() > 0);
      const preview = planBackupMerge(state, parsed, { restorePendingDeletes });
      const labels = { records: 'موتر', remittances: 'حواله', partnerTransactions: 'حساب غفران',
        sarafTransactions: 'حساب صراف', dailyTransactions: 'دفتر روزانه', customerInvoices: 'فاکتور', localAuditEvents: 'تاریخچه' };
      const lines = Object.entries(preview.counts).filter(([, count]) => count.added || count.conflicts)
        .map(([key, count]) => `${labels[key] || key}: ${count.added} جدید، ${count.restored || 0} از صف حذف برگردانده، ${count.conflicts} متعارض`);
      const recoverySummary = restorePendingDeletes
        ? ` همهٔ درخواست‌های حذف معطل در بخش‌های این گوشی (${preview.cancelledDeleteCount} مورد) پس از تأیید لغو می‌شوند؛ هیچ ردیفی از سرور حذف نخواهد شد.`
        : '';
      $('backupStatusText').textContent =
        `پیش‌نمایش: ${preview.added} رکورد جدید؛ ${preview.restored} از حذف‌های معطل برگردانده می‌شود؛ ${preview.conflicts} تعارض، نسخهٔ فعلی حفظ می‌شود.${recoverySummary}`;
      renderRestorePreview(preview, parsed, restoreStateSnapshot(), restorePendingDeletes);
      if (!preview.added && !preview.cancelledDeleteCount) {
        $('backupStatusText').textContent += ' هیچ داده‌ای تغییر نکرده است.';
        return;
      }
      $('backupStatusText').textContent += ` بخش‌ها: ${lines.join('؛ ')}. جزئیات پرداخت‌ها را بررسی کنید؛ هنوز تغییری در داده‌ها انجام نشده است.`;
    } catch (error) {
      clearRestorePreview();
      const recoveryNotice = 'دادهٔ قبلی حفظ شده است؛ پیش از ادامه پشتیبان بگیرید.';
      const message = `بازگردانی انجام نشد: ${error.message} ${recoveryNotice}`;
      $('backupStatusText').textContent = message;
      showToast(message, 'error', { label: 'دریافت پشتیبان', onClick: downloadBackupAfterStorageFailure });
    }
  }

  async function confirmBackupRestore() {
    if (!pendingRestore || !ensurePermission('restore')) return;
    const candidate = pendingRestore;
    $('backupRestoreConfirm').disabled = true;
    try {
      if (state.syncInFlight) await state.syncInFlight;
      const stateSnapshot = restoreStateSnapshot();
      if (stateSnapshot !== candidate.stateSnapshot) {
        const refreshed = planBackupMerge(state, candidate.document, {
          restorePendingDeletes: candidate.restorePendingDeletes,
        });
        renderRestorePreview(refreshed, candidate.document, stateSnapshot, candidate.restorePendingDeletes);
        $('backupStatusText').textContent =
          'داده‌های فعلی هنگام بررسی تغییر کرد. پیش‌نمایش تازه را بررسی و دوباره تأیید کنید؛ هنوز تغییری انجام نشده است.';
        return;
      }
      const { preview } = candidate;
      downloadBackup('gomrok-before-restore');
      const keys = [...Object.values(storageKeys), STORAGE_AUDIT];
      const storedBefore = new Map(keys.map((key) => [key, localStorage.getItem(key)]));
      const mutableKeys = [...Object.keys(BACKUP_FIELDS),
        ...(candidate.restorePendingDeletes ? BACKUP_DELETE_QUEUES : [])];
      const memoryBefore = Object.fromEntries(mutableKeys.map((key) => [key, state[key]]));
      state.restoreInProgress = true;
      try {
        for (const key of Object.keys(BACKUP_FIELDS)) state[key] = preview.merged[key];
        if (candidate.restorePendingDeletes) {
          for (const key of BACKUP_DELETE_QUEUES) state[key] = preview.pendingDeletes[key];
        }
        recomputeRecords();
        saveAllData({ [STORAGE_AUDIT]: state.localAuditEvents });
      } catch (error) {
        Object.assign(state, memoryBefore);
        for (const [key, value] of storedBefore) {
          try {
            if (value == null) localStorage.removeItem(key);
            else localStorage.setItem(key, value);
          } catch (rollbackError) {
            error.storageRollbackError ||= rollbackError;
          }
        }
        throw error;
      } finally {
        state.restoreInProgress = false;
      }
      recordAudit('RESTORE', 'backup', {
        summary: `${preview.added} رکورد جدید؛ ${preview.restored} حذف معطل برگردانده شد؛ ${preview.cancelledDeleteCount} درخواست حذف لغو شد؛ ${preview.conflicts} تعارض حفظ شد`,
      });
      render();
      clearRestorePreview();
      $('backupRestorePendingDeletes').checked = false;
      $('backupStatusText').textContent = candidate.restorePendingDeletes
        ? 'پشتیبان در همین گوشی برگردانده شد و صف حذف گوشی لغو شد. همگام‌سازی شروع شد؛ اگر نسخهٔ سرور فرق داشته باشد، تعارض‌ها را جداگانه بررسی کنید.'
        : 'ادغام محلی تکمیل شد؛ وضعیت همگام‌سازی با سرور را جداگانه بررسی کنید.';
      showToast(candidate.restorePendingDeletes
        ? 'ثبت‌ها از پشتیبان برگشت؛ حذف‌های معطل این گوشی لغو شد.'
        : 'بازگردانی بدون حذف داده‌های فعلی انجام شد.', 'success');
      syncWithSupabase(true);
    } catch (error) {
      clearRestorePreview();
      const recoveryNotice = error.storageRollbackError
        ? 'بازگردانی خودکار کامل نشد؛ برنامه را نبندید و فوراً پشتیبان بگیرید.'
        : 'دادهٔ قبلی حفظ شده است؛ پیش از ادامه پشتیبان بگیرید.';
      const message = `بازگردانی انجام نشد: ${error.message} ${recoveryNotice}`;
      $('backupStatusText').textContent = message;
      showToast(message, 'error', { label: 'دریافت پشتیبان', onClick: downloadBackupAfterStorageFailure });
    } finally {
      if (pendingRestore) $('backupRestoreConfirm').disabled = false;
    }
  }

  function setup() {
    const relevantStorageKeys = new Set([...Object.values(storageKeys), STORAGE_AUDIT]);
    globalThis.window?.addEventListener?.('storage', (event) => {
      if (!globalThis.document?.hidden && (event.key === null || relevantStorageKeys.has(event.key))) {
        scheduleStorageEstimateCheck();
      }
    });
    globalThis.document?.addEventListener?.('visibilitychange', () => {
      if (!globalThis.document.hidden) scheduleStorageEstimateCheck();
    });
    $('historySearchInput')?.addEventListener('input', renderHistory);
    const more = document.createElement('button');
    more.id = 'historyLoadMore';
    more.className = 'btn btn-secondary btn-sm';
    more.textContent = 'دریافت رویدادهای قدیمی‌تر';
    more.hidden = true;
    more.addEventListener('click', () => { historyLimit += 500; syncHistory(); });
    $('historyStatus')?.after(more);
    $('btnPrintReport')?.addEventListener('click', () => {
      recordAudit('PRINT', 'reports', { summary: new URLSearchParams(location.search).get('view') || 'dashboard' });
      window.print();
    });
    $('btnBackupExport')?.setAttribute('data-permission', 'backup');
    $('btnBackupExport')?.addEventListener('click', () => {
      if (!ensurePermission('backup')) return;
      downloadBackup();
      recordAudit('EXPORT', 'backup', { summary: 'پشتیبان کامل داده‌های مالی؛ بدون اطلاعات ورود' });
      $('backupStatusText').textContent = 'فایل پشتیبان دانلود شد؛ آن را در محل امن نگه دارید.';
    });
    $('btnBackupRestore')?.addEventListener('click', () => {
      if (ensurePermission('restore')) { $('backupFileInput').value = ''; $('backupFileInput').click(); }
    });
    $('backupFileInput')?.addEventListener('change', restoreBackup);
    $('backupRestorePendingDeletes')?.addEventListener('change', () => {
      clearRestorePreview();
      if ($('backupRestorePendingDeletes').checked) {
        $('backupStatusText').textContent =
          'حالت بازیابی انتخاب شد: پس از پیش‌نمایش و تأیید، همهٔ درخواست‌های حذف معطل در همهٔ بخش‌های همین گوشی لغو می‌شوند؛ ثبت‌های پشتیبان دوباره افزوده می‌شوند.';
      }
    });
    $('backupRestoreConfirm')?.addEventListener('click', confirmBackupRestore);
    $('backupRestoreCancel')?.addEventListener('click', () => {
      clearRestorePreview();
      $('backupStatusText').textContent = 'بازگردانی لغو شد؛ هیچ داده‌ای تغییر نکرد.';
    });
    applyPermissions();
    updateRestoreRecoveryOption();
    renderHistory();
    scheduleStorageEstimateCheck();
  }

  return { load, setup, recordAudit, createAuditEvent, renderHistory, applyPermissions, syncHistory,
    downloadBackupAfterStorageFailure, checkStorageEstimate, scheduleStorageEstimateCheck };
}
