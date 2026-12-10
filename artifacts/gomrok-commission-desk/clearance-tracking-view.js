import { parseShamsiInput } from './shamsi-calendar-domain.js';
import { collectClearanceAttention } from './clearance-tracking-attention.js';

const STATUS_LABELS = {
  waiting_documents: 'در انتظار اسناد',
  in_progress: 'در حال پیگیری',
  at_customs: 'در گمرک',
  action_required: 'نیازمند اقدام',
  cleared: 'ترخیص‌شده',
};
const STATUS_ORDER = ['waiting_documents', 'in_progress', 'at_customs', 'action_required', 'cleared'];

export function createClearanceTrackingView({
  root, getVehicles, getCases, saveCase, enablePublicTracking, getPublicUrl,
  toEnglishDigits = (value) => String(value ?? ''), escapeHtml,
  onSync = async () => {}, canManage = () => false, getSyncStatus = () => '',
  resolveConflict = async () => ({ ok: false }), getActivity = async () => ({ ok: false, rows: [] }),
}) {
  if (!root) throw new TypeError('ریشهٔ نمایش لازم است');
  let searchText = '';
  let statusFilter = '';
  let onlyNeedsAction = false;
  let dialogVehicleId = '';
  let busy = false;
  let notice = '';
  let noticeType = 'info';
  let dialogReturnFocus = null;
  const activityByCase = new Map();
  const openActivity = new Set();

  const fallbackEscape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
  const safe = (value) => escapeHtml ? escapeHtml(String(value ?? '')) : fallbackEscape(value);
  const english = (value) => toEnglishDigits(String(value ?? ''));
  const show = (value) => safe(english(value));
  const safeUrl = (value) => {
    try {
      const url = new URL(value, window.location.href);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
    } catch { return ''; }
  };
  const vehicles = () => Array.isArray(getVehicles?.()) ? getVehicles() : [];
  const cases = () => Array.isArray(getCases?.()) ? getCases() : [];
  const findVehicle = (id) => vehicles().find((vehicle) => String(vehicle.id) === String(id));
  const caseByVehicle = (id) => cases().find((item) => String(item.vehicle_id) === String(id));
  const plateText = (vehicle) => vehicle?.plate_number || vehicle?.container_number || 'موتر بدون شماره';

  function setNotice(message, type = 'info') {
    notice = message;
    noticeType = type;
    const element = root.querySelector('[data-clearance-notice]');
    if (element) {
      element.textContent = message;
      element.className = `clearance-notice clearance-notice-${type}`;
      element.hidden = !message;
    }
  }

  function syncSummary() {
    const items = cases();
    if (!navigator.onLine) return 'اتصال اینترنت در دسترس نیست؛ وضعیت همگام‌سازی پس از وصل‌شدن بررسی می‌شود.';
    const lastError = getSyncStatus?.();
    if (lastError) return lastError;
    if (items.some((item) => item._sync_conflict)) return 'تعارض همگام‌سازی در برخی پرونده‌ها وجود دارد؛ پیش از ادامه بررسی کنید.';
    if (items.some((item) => item._pending_sync)) return 'برخی تغییرها در انتظار همگام‌سازی هستند.';
    return 'اتصال برقرار است؛ پرونده‌ها با وضعیت موجود نمایش داده می‌شوند.';
  }

  function render() {
    const allVehicles = vehicles();
    const allCases = cases();
    const searchQuery = searchText.toLocaleLowerCase();
    const matchesFilters = (item, searchable) =>
      (!statusFilter || item.status === statusFilter) &&
      (!searchQuery || searchable.includes(searchQuery));
    const attentionCases = collectClearanceAttention(allCases).map((attention) => {
      const vehicle = findVehicle(attention.item.vehicle_id);
      return {
        ...attention,
        vehicle,
        searchable: [
          attention.item.tracking_code, attention.item.status, attention.item.delay_reason,
          attention.item.missing_documents, attention.item.next_action, attention.item.assigned_to,
          attention.item.target_date, attention.item.vehicle_plate, attention.item.container_number,
          vehicle?.plate_number, vehicle?.container_number, vehicle?.customer_name,
        ].join(' ').toLocaleLowerCase(),
      };
    }).filter(({ item, searchable }) => matchesFilters(item, searchable));
    const attentionIds = new Set(attentionCases.map(({ item }) => String(item.id)));
    const caseRows = allCases.map((item) => {
      const vehicle = findVehicle(item.vehicle_id);
      const searchable = [
        item.tracking_code, item.status, item.delay_reason, item.missing_documents,
        item.next_action, item.assigned_to, item.target_date, item.vehicle_plate,
        item.container_number, vehicle?.plate_number, vehicle?.container_number, vehicle?.customer_name,
      ].join(' ').toLocaleLowerCase();
      return { item, vehicle, searchable };
    }).filter(({ item, searchable }) =>
      matchesFilters(item, searchable) &&
      (!onlyNeedsAction || attentionIds.has(String(item.id)))
    );

    root.innerHTML = `
      <section class="clearance-tracking" dir="rtl" aria-labelledby="clearanceTitle">
        <header class="partner-account-header clearance-header">
          <div>
            <h2 class="section-heading" id="clearanceTitle">پیگیری ترخیص گمرکی</h2>
            <p class="section-subtitle">وضعیت موترها، اسناد باقی‌مانده، دلیل تأخیر و اقدام بعدی را دنبال کنید.</p>
          </div>
          ${canManage() ? `<button type="button" class="btn btn-primary" data-action="create" ${busy ? 'disabled' : ''}>ثبت پروندهٔ ترخیص</button>` : ''}
        </header>
        <div class="clearance-sync-line" role="status" aria-live="polite">
          <span class="sync-badge ${navigator.onLine ? 'online' : 'offline'}">${navigator.onLine ? 'آنلاین' : 'آفلاین'}</span>
          <span data-clearance-sync>${safe(syncSummary())}</span>
          <button type="button" class="btn btn-secondary btn-sm" data-action="sync" ${busy ? 'disabled' : ''}>همگام‌سازی</button>
        </div>
        <p class="clearance-notice clearance-notice-${safe(noticeType)}" data-clearance-notice role="status" aria-live="polite" ${notice ? '' : 'hidden'}>${safe(notice)}</p>
        ${renderAttentionPanel(attentionCases)}
        <section class="main-workspace" aria-label="پرونده‌های ترخیص">
          <div class="table-toolbar clearance-toolbar">
            <label class="search-box clearance-search">
              <input type="search" data-search aria-label="جست‌وجوی پرونده" value="${safe(searchText)}" placeholder="جست‌وجو بر اساس شماره، مشتری یا اقدام بعدی" autocomplete="off">
            </label>
            <label class="form-group clearance-filter">
              <span class="form-label">وضعیت پرونده</span>
              <select class="form-select" data-filter>
                <option value="">همهٔ وضعیت‌ها</option>
                ${STATUS_ORDER.map((status) => `<option value="${status}" ${statusFilter === status ? 'selected' : ''}>${STATUS_LABELS[status]}</option>`).join('')}
              </select>
            </label>
          <label class="clearance-action-filter">
            <input type="checkbox" data-attention-filter ${onlyNeedsAction ? 'checked' : ''} aria-label="فقط پرونده‌های نیازمند اقدام">
            <span>نیازمند اقدام</span>
            <strong data-action-filter-count>${show(attentionCases.length)}</strong>
          </label>
          </div>
          ${!allVehicles.length ? `
            <div class="empty-state clearance-empty">
              <h3 class="empty-state-title">موتر ثبت‌شده موجود نیست</h3>
              <p class="empty-state-desc">برای ثبت پروندهٔ ترخیص، نخست باید موتر در فهرست موترها موجود باشد.</p>
            </div>
          ` : !allCases.length ? `
            <div class="empty-state clearance-empty">
              <h3 class="empty-state-title">هنوز پروندهٔ ترخیص ثبت نشده است</h3>
              <p class="empty-state-desc">برای پیگیری یک موتر، پروندهٔ آن را ثبت کنید. اطلاعاتی که ثبت نشده باشد نمایش داده نمی‌شود.</p>
              ${canManage() ? `<button type="button" class="btn btn-primary" data-action="create" ${busy ? 'disabled' : ''}>ثبت نخستین پرونده</button>` : ''}
            </div>
          ` : caseRows.length ? `
            <div class="clearance-cards">
              ${caseRows.map(({ item, vehicle }) => renderCase(item, vehicle)).join('')}
            </div>
          ` : `
            <div class="empty-state clearance-empty">
              <h3 class="empty-state-title">پرونده‌ای پیدا نشد</h3>
              <p class="empty-state-desc">عبارت جست‌وجو یا فیلتر وضعیت را تغییر دهید.</p>
            </div>
          `}
        </section>
        <div data-clearance-dialog></div>
      </section>`;
    bindEvents();
    if (dialogVehicleId) renderDialog();
  }

  function renderAttentionPanel(attentionCases) {
    const documentsCount = attentionCases.filter(({ reasons }) => reasons.some(({ kind }) => kind === 'documents')).length;
    const nextActionCount = attentionCases.filter(({ reasons }) => reasons.some(({ kind }) => kind === 'next-action')).length;
    const overdueCount = attentionCases.filter(({ reasons }) => reasons.some(({ kind }) => kind === 'overdue')).length;
    return `<section class="clearance-attention" aria-labelledby="clearanceAttentionTitle">
      <header class="clearance-attention-header">
        <div>
          <h3 id="clearanceAttentionTitle">پرونده‌های نیازمند توجه</h3>
          <p>هشدارها از وضعیت، اسناد، اقدام و تاریخ هدف ثبت‌شده در همین پرونده‌ها ساخته می‌شوند.</p>
        </div>
        <strong class="clearance-attention-count" data-attention-count>${show(attentionCases.length)} پرونده</strong>
      </header>
      ${attentionCases.length ? `
        <div class="clearance-attention-summary" aria-label="خلاصه هشدارها">
          <span>${show(documentsCount)} پرونده با سند ناقص یا نامشخص</span>
          <span>${show(nextActionCount)} پرونده بدون اقدام بعدی</span>
          <span>${show(overdueCount)} پرونده با مهلت گذشته</span>
        </div>
        <ul class="clearance-attention-list">
          ${attentionCases.map(({ item, vehicle, documents, nextAction, reasons, targetDateISO }) => {
            const plate = vehicle ? plateText(vehicle) : item.vehicle_plate || 'موتر بدون شماره';
            const status = STATUS_LABELS[item.status] || 'وضعیت ثبت‌نشده';
            const documentsReason = reasons.find(({ kind }) => kind === 'documents');
            const overdue = reasons.some(({ kind }) => kind === 'overdue');
            return `<li class="clearance-attention-item" data-attention-case="${safe(item.id)}">
              <header>
                <h4>${show(plate)}</h4>
                <span class="stage-tag stage-customs">${safe(status)}</span>
              </header>
              <ul class="clearance-attention-reasons">
                ${reasons.map(({ kind }) => `<li class="clearance-attention-reason clearance-attention-${safe(kind)}">
                  <strong>${kind === 'documents' ? 'اسناد نیازمند پیگیری' : kind === 'next-action' ? 'اقدام بعدی ثبت نشده' : 'مهلت گذشته'}</strong>
                </li>`).join('')}
              </ul>
              <p class="clearance-attention-next"><strong>اقدام بعدی:</strong> ${nextAction ? show(nextAction) : 'هنوز ثبت نشده است'}</p>
              ${documentsReason ? `<p class="clearance-attention-documents"><strong>اسناد باقی‌مانده:</strong> ${documents ? show(documents) : show(documentsReason.detail)}</p>` : ''}
              ${overdue && targetDateISO ? `<p class="clearance-attention-deadline"><strong>تاریخ هدف گذشته:</strong> <bdi dir="ltr" lang="en">${show(item.target_date)}</bdi></p>` : ''}
            </li>`;
          }).join('')}
        </ul>
      ` : '<p class="clearance-attention-empty">در پرونده‌های فعلی، سند ناقص، اقدام ثبت‌نشده یا مهلت گذشته‌ای پیدا نشد.</p>'}
    </section>`;
  }

  function renderCase(item, vehicle) {
    const status = STATUS_LABELS[item.status];
    const plate = vehicle ? plateText(vehicle) : item.vehicle_plate || 'موتر بدون شماره';
    const container = vehicle?.container_number || item.container_number;
    const flags = [
      item.archived ? '<span class="stage-tag clearance-conflict">بایگانی‌شده</span>' : '',
      item._pending_sync ? '<span class="stage-tag offline">در انتظار همگام‌سازی</span>' : '',
      item._sync_conflict ? '<span class="stage-tag clearance-conflict">تعارض همگام‌سازی</span>' : '',
    ].filter(Boolean).join('');
    const publicUrl = item.tracking_code ? safeUrl(getPublicUrl(item.tracking_code)) : '';
    return `<article class="clearance-case">
      <div class="clearance-case-heading">
        <div>
          <h3>${show(plate)}</h3>
          <p class="clearance-vehicle-meta">${show(vehicle?.customer_name || '')}${container ? ` · ${show(container)}` : ''}</p>
        </div>
        <div class="clearance-case-tags">
          ${status ? `<span class="stage-tag stage-customs">${safe(status)}</span>` : '<span class="clearance-status-empty">برای این پرونده وضعیت ترخیص ثبت نشده است.</span>'}
          ${flags}
        </div>
      </div>
      <dl class="clearance-details">
        <div><dt>دلیل تأخیر</dt><dd>${item.delay_reason ? show(item.delay_reason) : 'ثبت نشده'}</dd></div>
        <div><dt>اسناد باقی‌مانده</dt><dd>${item.missing_documents ? show(item.missing_documents) : 'ثبت نشده'}</dd></div>
        <div><dt>اقدام بعدی</dt><dd>${item.next_action ? show(item.next_action) : 'ثبت نشده'}</dd></div>
        <div><dt>مسئول پیگیری</dt><dd>${item.assigned_to ? show(item.assigned_to) : 'تعیین نشده'}</dd></div>
        <div><dt>تاریخ هدف شمسی</dt><dd dir="ltr" lang="en">${item.target_date ? safe(english(item.target_date)) : 'تعیین نشده'}</dd></div>
        ${item.tracking_code ? `<div><dt>شمارهٔ پیگیری</dt><dd dir="ltr" lang="en">${safe(english(item.tracking_code))}</dd></div>` : ''}
      </dl>
      ${publicUrl && !item.archived ? `<div class="clearance-public-link"><span>پیوند پیگیری عمومی فعال است</span><div class="clearance-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-action="copy-link" data-url="${safe(publicUrl)}">کاپی پیوند</button>
        <a class="btn btn-secondary btn-sm" href="${safe(publicUrl)}" target="_blank" rel="noopener noreferrer">بازکردن پیوند</a>
      </div></div>` : ''}
      <footer class="clearance-case-footer">
        <span class="clearance-updated">${item.updated_at ? `آخرین تغییر: ${safe(english(item.updated_at))}` : 'زمان تغییر موجود نیست'}</span>
        <div class="clearance-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-action="activity" data-case-id="${safe(item.id)}">
            ${openActivity.has(String(item.id)) ? 'بستن سابقه' : 'سابقهٔ تغییرات'}
          </button>
          ${canManage() ? `<button type="button" class="btn btn-secondary btn-sm" data-action="edit" data-vehicle-id="${safe(item.vehicle_id)}" ${busy ? 'disabled' : ''}>ویرایش پرونده</button>` : ''}
          ${canManage() && !item.tracking_code ? `<button type="button" class="btn btn-secondary btn-sm" data-action="enable-public" data-vehicle-id="${safe(item.vehicle_id)}" ${busy ? 'disabled' : ''}>فعال‌کردن پیگیری عمومی</button>` : ''}
        </div>
      </footer>
      ${item._sync_conflict ? `<div class="clearance-conflict-actions" role="group" aria-label="حل تعارض پرونده">
        <p>${item._sync_conflict.remoteRow
          ? 'نسخهٔ این دستگاه و سرور متفاوت‌اند؛ هر دو محفوظ‌اند. انتخاب کنید کدام نسخه بماند.'
          : 'پرونده در سرور حذف شده است؛ اطلاعات این دستگاه محفوظ است و می‌توانید آن را دوباره بسازید.'}</p>
        ${renderConflictComparison(item)}
        <button type="button" class="btn btn-secondary btn-sm" data-action="resolve-server" data-case-id="${safe(item.id)}" ${busy || !item._sync_conflict.remoteRow ? 'disabled' : ''}>استفاده از نسخهٔ سرور</button>
        <button type="button" class="btn btn-primary btn-sm" data-action="resolve-local" data-case-id="${safe(item.id)}" ${busy ? 'disabled' : ''}>${item._sync_conflict.remoteRow ? 'نگه‌داشتن نسخهٔ این دستگاه' : 'بازگرداندن ثبت این دستگاه'}</button>
      </div>` : ''}
      ${openActivity.has(String(item.id)) ? renderActivity(item.id) : ''}
    </article>`;
  }

  function renderConflictComparison(item) {
    const remote = item._sync_conflict?.remoteRow || {};
    const normalized = (value) => String(value ?? '').trim();
    const isArchived = (value) =>
      value === true || value === 1 || String(value ?? '').toLowerCase() === 'true';
    const archiveStatus = (value) => isArchived(value) ? 'بایگانی‌شده' : 'فعال';
    const publicLinkStatus = (row) => isArchived(row.archived)
      ? 'بایگانی‌شده؛ پیوند عمومی غیرفعال'
      : normalized(row.tracking_code)
        ? 'فعال؛ پیوند عمومی قابل استفاده'
        : 'بدون کد؛ پیوند عمومی غیرفعال';
    const fields = [
      ['پلاک', item.vehicle_plate, remote.vehicle_plate],
      ['شماره کانتینر', item.container_number, remote.container_number],
      ['وضعیت', STATUS_LABELS[item.status] || item.status, STATUS_LABELS[remote.status] || remote.status],
      ['دلیل تأخیر', item.delay_reason, remote.delay_reason],
      ['اسناد باقی‌مانده', item.missing_documents, remote.missing_documents],
      ['اقدام بعدی', item.next_action, remote.next_action],
      ['مسئول پیگیری', item.assigned_to, remote.assigned_to],
      ['تاریخ هدف', item.target_date ? english(item.target_date) : '', remote.target_date ? english(remote.target_date) : ''],
      ['کد پیگیری عمومی', item.tracking_code, remote.tracking_code],
      ['وضعیت بایگانی', archiveStatus(item.archived), archiveStatus(remote.archived)],
      ['اثر بر پیوند عمومی', publicLinkStatus(item), publicLinkStatus(remote)],
    ];
    const display = (value) => normalized(value) ? show(normalized(value)) : '<span class="clearance-conflict-empty">ثبت نشده</span>';
    return `<section class="clearance-conflict-comparison" aria-label="مقایسهٔ نسخه‌های پرونده">
      <h4>مقایسهٔ نسخه‌ها</h4>
      ${item._sync_conflict.remoteRow ? `
        <p class="clearance-conflict-help">برچسب «تغییر کرده» تفاوت دو نسخه را نشان می‌دهد؛ «اثر بر پیوند عمومی» می‌گوید مشتری پس از انتخاب هر نسخه به پیوند دسترسی دارد یا نه.</p>
        <div class="clearance-conflict-table-wrap">
          <table class="clearance-conflict-table" aria-label="مقایسهٔ نسخهٔ این دستگاه و سرور">
            <thead><tr><th scope="col">جزئیات</th><th scope="col">این دستگاه</th><th scope="col">سرور</th></tr></thead>
            <tbody>${fields.map(([label, localValue, remoteValue]) => {
              const changed = normalized(localValue) !== normalized(remoteValue);
              return `
              <tr${changed ? ' class="clearance-conflict-changed"' : ''}>
                <th scope="row">${safe(label)}${changed ? '<span class="clearance-conflict-change-label">تغییر کرده</span>' : ''}</th>
                <td${changed ? ' class="clearance-conflict-changed-value"' : ''}>${display(localValue)}</td>
                <td${changed ? ' class="clearance-conflict-changed-value"' : ''}>${display(remoteValue)}</td>
              </tr>
            `;
            }).join('')}</tbody>
          </table>
        </div>
      ` : '<p class="clearance-conflict-remote-missing">نسخهٔ سرور حذف شده است؛ فقط اطلاعات این دستگاه برای مقایسه موجود است.</p>'}
    </section>`;
  }

  function renderActivity(caseId) {
    const result = activityByCase.get(String(caseId));
    if (!result) return '<div class="clearance-activity" role="status">در حال دریافت تاریخچه…</div>';
    if (result.error) return `<div class="clearance-activity clearance-activity-error" role="status">${safe(result.error)}</div>`;
    if (!result.rows?.length) return '<div class="clearance-activity">برای این پرونده هنوز سابقه‌ای ثبت نشده است.</div>';
    const actionLabels = { created: 'پرونده ثبت شد', status_changed: 'وضعیت تغییر کرد', details_updated: 'جزئیات ویرایش شد' };
    const fieldLabels = {
      status: 'وضعیت', delay_reason: 'دلیل تأخیر', missing_documents: 'اسناد ناقص',
      next_action: 'اقدام بعدی', assigned_to: 'مسئول پیگیری', target_date: 'تاریخ هدف',
      vehicle_plate: 'پلاک', container_number: 'شماره کانتینر',
    };
    return `<ol class="clearance-activity" aria-label="سابقهٔ تغییرات">
      ${result.rows.map((row) => {
        const statusChange = row.status_before || row.status_after
          ? `${STATUS_LABELS[row.status_before] || ''}${row.status_before && row.status_after ? ' ← ' : ''}${STATUS_LABELS[row.status_after] || ''}`
          : '';
        const fields = (row.changed_fields || []).map((key) => fieldLabels[key] || key).join('، ');
        return `<li>
          <strong>${safe(actionLabels[row.action] || 'تغییر ثبت شد')}</strong>
          ${statusChange ? `<span>${safe(statusChange)}</span>` : ''}
          ${fields ? `<span>${safe(fields)}</span>` : ''}
          <time dir="ltr" lang="en">${safe(english(row.occurred_at || ''))}</time>
        </li>`;
      }).join('')}
    </ol>`;
  }

  function renderDialog() {
    const host = root.querySelector('[data-clearance-dialog]');
    if (!host) return;
    const existing = caseByVehicle(dialogVehicleId);
    const selectedVehicle = findVehicle(dialogVehicleId);
    if (!selectedVehicle) { dialogVehicleId = ''; host.replaceChildren(); return; }
    host.innerHTML = `<div class="modal-overlay open clearance-overlay" data-overlay>
      <section class="modal-content modal-content-narrow clearance-dialog" role="dialog" aria-modal="true" aria-labelledby="clearanceDialogTitle" tabindex="-1">
        <div class="modal-header">
          <h2 class="modal-title" id="clearanceDialogTitle">${existing ? 'ویرایش پروندهٔ ترخیص' : 'ثبت پروندهٔ ترخیص'}</h2>
          <button type="button" class="modal-close" data-action="close" aria-label="بستن">×</button>
        </div>
        <form data-case-form>
          <div class="modal-body">
            <p class="clearance-selected-vehicle"><strong>موتر:</strong> ${show(plateText(selectedVehicle))}${selectedVehicle.customer_name ? ` · ${show(selectedVehicle.customer_name)}` : ''}</p>
            <div class="form-grid">
              <label class="form-group col-span-2"><span class="form-label">وضعیت ترخیص</span>
                <select class="form-select" name="status" required>
                  <option value="">وضعیت را انتخاب کنید</option>
                  ${STATUS_ORDER.map((status) => `<option value="${status}" ${existing?.status === status ? 'selected' : ''}>${STATUS_LABELS[status]}</option>`).join('')}
                </select>
              </label>
              <label class="form-group col-span-2"><span class="form-label">دلیل تأخیر</span>
                <textarea class="form-textarea" name="delay_reason" rows="2">${safe(existing?.delay_reason || '')}</textarea>
              </label>
              <label class="form-group col-span-2"><span class="form-label">اسناد باقی‌مانده</span>
                <textarea class="form-textarea" name="missing_documents" rows="3" placeholder="نام اسناد را به شکل متن ساده بنویسید">${safe(existing?.missing_documents || '')}</textarea>
              </label>
              <label class="form-group col-span-2"><span class="form-label">اقدام بعدی</span>
                <textarea class="form-textarea" name="next_action" rows="2">${safe(existing?.next_action || '')}</textarea>
              </label>
              <label class="form-group"><span class="form-label">مسئول پیگیری</span>
                <input class="form-input" name="assigned_to" type="text" value="${safe(existing?.assigned_to || '')}">
              </label>
              <label class="form-group"><span class="form-label">تاریخ هدف شمسی</span>
                <input class="form-input clearance-date-input" name="target_date" type="text" dir="ltr" lang="en" inputmode="numeric" placeholder="1404/01/15" value="${safe(english(existing?.target_date || ''))}" aria-describedby="clearanceDateHint">
                <small class="form-hint" id="clearanceDateHint">شکل تاریخ: سال/ماه/روز؛ رقم انگلیسی نیز پذیرفته می‌شود.</small>
              </label>
            </div>
            <p class="clearance-form-error" data-form-error role="alert" hidden></p>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-secondary" data-action="close">انصراف</button>
            <button type="submit" class="btn btn-primary" ${busy ? 'disabled' : ''}>${busy ? 'در حال ثبت…' : 'ذخیره پرونده'}</button>
          </div>
        </form>
      </section>
    </div>`;
    host.querySelector('.clearance-dialog')?.focus();
  }

  function bindEvents() {
    root.querySelector('[data-search]')?.addEventListener('input', (event) => {
      searchText = event.target.value.trim();
      const position = event.target.selectionStart;
      render();
      const input = root.querySelector('[data-search]');
      input?.focus();
      input?.setSelectionRange(position, position);
    });
    root.querySelector('[data-filter]')?.addEventListener('change', (event) => {
      statusFilter = event.target.value;
      render();
    });
    root.querySelector('[data-attention-filter]')?.addEventListener('change', (event) => {
      onlyNeedsAction = event.target.checked;
      render();
      root.querySelector('[data-attention-filter]')?.focus();
    });
    root.querySelector('[data-case-form]')?.addEventListener('submit', submitCase);
    root.querySelectorAll('[data-action]').forEach((button) => button.addEventListener('click', handleAction));
    root.querySelector('[data-overlay]')?.addEventListener('click', (event) => {
      if (event.target === event.currentTarget) closeDialog();
    });
  }

  async function submitCase(event) {
    event.preventDefault();
    if (busy || !canManage()) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const status = String(data.get('status') || '');
    const dateRaw = english(String(data.get('target_date') || '').trim()).replace(/[-.]/g, '/');
    const date = dateRaw ? dateRaw.replace(/\s/g, '') : '';
    const error = root.querySelector('[data-form-error]');
    if (!STATUS_ORDER.includes(status)) {
      error.textContent = 'یک وضعیت معتبر انتخاب کنید.';
      error.hidden = false;
      form.elements.status.focus();
      return;
    }
    if (date && (!/^\d{4}\/\d{2}\/\d{2}$/.test(date) || !parseShamsiInput(date))) {
      error.textContent = 'تاریخ شمسی را به شکل سال/ماه/روز وارد کنید.';
      error.hidden = false;
      form.elements.target_date.focus();
      return;
    }
    busy = true;
    renderDialog();
    const fields = {
      status,
      delay_reason: String(data.get('delay_reason') || '').trim(),
      missing_documents: String(data.get('missing_documents') || '').trim(),
      next_action: String(data.get('next_action') || '').trim(),
      assigned_to: String(data.get('assigned_to') || '').trim(),
      target_date: date,
    };
    try {
      const result = await saveCase(dialogVehicleId, fields);
      if (!result?.ok) throw new Error(result?.error || 'ذخیرهٔ پرونده انجام نشد.');
      dialogVehicleId = '';
      notice = result.pending
        ? 'پرونده روی این دستگاه ذخیره شد و منتظر همگام‌سازی با سرور است.'
        : 'پرونده با موفقیت ذخیره شد.';
      noticeType = result.pending ? 'info' : 'success';
    } catch (err) {
      busy = false;
      const fieldError = root.querySelector('[data-form-error]');
      if (fieldError) {
        fieldError.textContent = err?.message || 'ذخیرهٔ پرونده انجام نشد. دوباره تلاش کنید.';
        fieldError.hidden = false;
      }
      const submit = root.querySelector('[data-case-form] button[type="submit"]');
      if (submit) {
        submit.disabled = false;
        submit.textContent = 'ذخیره پرونده';
      }
      return;
    }
    busy = false;
    const returnFocus = dialogReturnFocus;
    dialogReturnFocus = null;
    render();
    setNotice(notice, noticeType);
    if (returnFocus?.isConnected) returnFocus.focus();
  }

  async function handleAction(event) {
    const action = event.currentTarget.dataset.action;
    if (action === 'create') {
      if (!canManage()) return;
      dialogReturnFocus = event.currentTarget;
      const available = vehicles().filter((vehicle) => !caseByVehicle(vehicle.id));
      if (!available.length) {
        setNotice('همهٔ موترهای موجود پرونده دارند؛ برای تغییر اطلاعات پروندهٔ همان موتر را ویرایش کنید.', 'info');
        return;
      }
      if (available.length === 1) {
        dialogVehicleId = String(available[0].id);
        renderDialog();
      } else {
        renderVehiclePicker(available);
      }
    } else if (action === 'edit') {
      dialogReturnFocus = event.currentTarget;
      dialogVehicleId = String(event.currentTarget.dataset.vehicleId || '');
      renderDialog();
    } else if (action === 'close') {
      closeDialog();
    } else if (action === 'sync') {
      if (busy) return;
      busy = true;
      render();
      try {
        const result = await onSync();
        if (result === false || result?.ok === false) {
          setNotice(result?.error || 'همگام‌سازی انجام نشد؛ پرونده‌های محلی محفوظ‌اند.', 'error');
        }
        else setNotice('همگام‌سازی پرونده‌ها انجام شد.', 'success');
      } catch {
        setNotice('همگام‌سازی انجام نشد. اتصال را بررسی کرده و دوباره تلاش کنید.', 'error');
      } finally {
        busy = false;
        render();
        if (notice) setNotice(notice, noticeType);
      }
    } else if (action === 'enable-public') {
      if (!canManage() || busy) return;
      const vehicleId = String(event.currentTarget.dataset.vehicleId);
      busy = true;
      render();
      try {
        const result = await enablePublicTracking(vehicleId);
        if (!result?.ok) throw new Error(result?.error || 'پیگیری عمومی فعال نشد.');
        setNotice('پیگیری عمومی فعال شد.', 'success');
      } catch (error) {
        setNotice(error?.message || 'پیگیری عمومی فعال نشد.', 'error');
      } finally {
        busy = false;
        render();
        if (notice) setNotice(notice, noticeType);
      }
    } else if (action === 'copy-link') {
      const url = event.currentTarget.dataset.url;
      try {
        await navigator.clipboard.writeText(url);
        setNotice('پیوند پیگیری کاپی شد.', 'success');
      } catch {
        setNotice('کاپی خودکار در این دستگاه ممکن نیست؛ پیوند را باز کنید و از نوار نشانی کاپی نمایید.', 'error');
      }
    } else if (action === 'choose-vehicle') {
      dialogVehicleId = String(event.currentTarget.dataset.vehicleId || '');
      renderDialog();
    } else if (action === 'activity') {
      const caseId = String(event.currentTarget.dataset.caseId || '');
      if (openActivity.has(caseId)) {
        openActivity.delete(caseId);
      } else {
        openActivity.add(caseId);
        if (!activityByCase.has(caseId)) {
          activityByCase.set(caseId, null);
          render();
          try {
            const result = await getActivity(caseId);
            activityByCase.set(caseId, result?.ok
              ? { rows: result.rows || [] }
              : { error: result?.error || 'تاریخچه دریافت نشد.' });
          } catch {
            activityByCase.set(caseId, { error: 'تاریخچه دریافت نشد؛ اتصال را بررسی کنید.' });
          }
        }
      }
      render();
    } else if (action === 'resolve-server' || action === 'resolve-local') {
      if (busy) return;
      busy = true;
      render();
      try {
        const result = await resolveConflict(
          String(event.currentTarget.dataset.caseId || ''),
          action === 'resolve-server' ? 'server' : 'local',
        );
        if (!result?.ok) throw new Error(result?.error || 'تعارض حل نشد؛ هر دو نسخه محفوظ‌اند.');
        setNotice('تعارض پرونده حل شد.', 'success');
      } catch (error) {
        setNotice(error?.message || 'تعارض حل نشد؛ هر دو نسخه محفوظ‌اند.', 'error');
      } finally {
        busy = false;
        render();
        if (notice) setNotice(notice, noticeType);
      }
    }
  }

  function renderVehiclePicker(available) {
    const host = root.querySelector('[data-clearance-dialog]');
    host.innerHTML = `<div class="modal-overlay open clearance-overlay" data-overlay>
      <section class="modal-content modal-content-narrow clearance-dialog" role="dialog" aria-modal="true" aria-labelledby="clearancePickerTitle" tabindex="-1">
        <div class="modal-header"><h2 class="modal-title" id="clearancePickerTitle">انتخاب موتر</h2>
          <button type="button" class="modal-close" data-action="close" aria-label="بستن">×</button></div>
        <div class="modal-body"><p>موتر مورد نظر را برای ثبت پرونده انتخاب کنید.</p>
          <div class="clearance-vehicle-options">${available.map((vehicle) => `<button type="button" class="btn btn-secondary" data-action="choose-vehicle" data-vehicle-id="${safe(vehicle.id)}">
            <strong>${show(plateText(vehicle))}</strong>${vehicle.customer_name ? `<span>${show(vehicle.customer_name)}</span>` : ''}
          </button>`).join('')}</div>
        </div>
        <div class="modal-footer"><button type="button" class="btn btn-secondary" data-action="close">انصراف</button></div>
      </section>
    </div>`;
    bindEvents();
    host.querySelector('.clearance-dialog')?.focus();
  }

  function closeDialog() {
    dialogVehicleId = '';
    const host = root.querySelector('[data-clearance-dialog]');
    if (host) host.replaceChildren();
    if (dialogReturnFocus?.isConnected) dialogReturnFocus.focus();
    dialogReturnFocus = null;
  }

  const updateOnlineStatus = () => {
    const line = root.querySelector('[data-clearance-sync]');
    const badge = root.querySelector('.clearance-sync-line .sync-badge');
    if (line) line.textContent = syncSummary();
    if (badge) {
      badge.className = `sync-badge ${navigator.onLine ? 'online' : 'offline'}`;
      badge.textContent = navigator.onLine ? 'آنلاین' : 'آفلاین';
    }
  };
  window.addEventListener('online', updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);
  root.addEventListener('keydown', (event) => {
    const dialog = root.querySelector('[data-overlay] .clearance-dialog');
    if (!dialog) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDialog();
    } else if (event.key === 'Tab') {
      const focusable = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]')]
        .filter((element) => !element.hidden);
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
      } else if (event.shiftKey && (document.activeElement === focusable[0] || document.activeElement === dialog)) {
        event.preventDefault();
        focusable.at(-1).focus();
      } else if (!event.shiftKey && (document.activeElement === focusable.at(-1) || document.activeElement === dialog)) {
        event.preventDefault();
        focusable[0].focus();
      }
    }
  });
  render();
  return {
    render,
    destroy() {
      window.removeEventListener('online', updateOnlineStatus);
      window.removeEventListener('offline', updateOnlineStatus);
      root.replaceChildren();
    },
  };
}
