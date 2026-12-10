import { supabase } from './supabase-client.js';

const root = document.getElementById('trackingResult');
const statusLabels = {
  waiting_documents: 'در انتظار اسناد',
  in_progress: 'در حال پیگیری',
  at_customs: 'در گمرک',
  action_required: 'نیازمند اقدام',
  cleared: 'ترخیص‌شده',
};
const digitMap = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9', '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };
const toEnglishDigits = (value) => String(value ?? '').replace(/[۰-۹٠-٩]/g, (digit) => digitMap[digit]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function addText(parent, tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = toEnglishDigits(value);
  parent.append(element);
  return element;
}

function showMessage(title, detail, kind = 'info') {
  root.replaceChildren();
  root.className = `public-tracking-card public-tracking-${kind}`;
  root.setAttribute('aria-busy', 'false');
  addText(root, 'h2', 'public-tracking-message-title', title);
  if (detail) addText(root, 'p', 'public-tracking-message-detail', detail);
}

function renderCase(row) {
  root.replaceChildren();
  root.className = 'public-tracking-card';
  root.setAttribute('aria-busy', 'false');

  const status = statusLabels[row.status];
  if (!status) {
    showMessage('وضعیت پرونده در دسترس نیست', 'اطلاعات وضعیت برای این پرونده کامل نیست.');
    return;
  }

  const header = document.createElement('div');
  header.className = 'public-tracking-case-heading';
  addText(header, 'p', 'public-tracking-label', 'شماره موتر');
  addText(header, 'h2', 'public-tracking-plate', row.vehicle_plate || 'ثبت نشده');
  root.append(header);
  if (row.container_number) {
    const container = document.createElement('div');
    container.className = 'public-tracking-meta';
    addText(container, 'span', 'public-tracking-label', 'کانتینر');
    addText(container, 'strong', '', row.container_number);
    root.append(container);
  }

  const statusCard = document.createElement('div');
  statusCard.className = `public-tracking-status status-${row.status}`;
  addText(statusCard, 'span', 'public-tracking-label', 'وضعیت فعلی');
  addText(statusCard, 'strong', '', status);
  root.append(statusCard);

  if (row.missing_documents) {
    const documents = document.createElement('section');
    documents.className = 'public-tracking-section';
    addText(documents, 'h3', '', 'اسناد باقی‌مانده');
    addText(documents, 'p', '', row.missing_documents);
    root.append(documents);
  }
  if (row.next_action) {
    const action = document.createElement('section');
    action.className = 'public-tracking-section';
    addText(action, 'h3', '', 'اقدام بعدی');
    addText(action, 'p', '', row.next_action);
    root.append(action);
  }
  if (row.last_updated_at) {
    const date = new Date(row.last_updated_at);
    const label = Number.isNaN(date.valueOf())
      ? row.last_updated_at
      : new Intl.DateTimeFormat('fa-AF', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
    addText(root, 'p', 'public-tracking-updated', `آخرین به‌روزرسانی: ${label}`);
  }
}

async function loadTracking() {
  const code = new URLSearchParams(window.location.search).get('code') || '';
  if (!UUID_PATTERN.test(code)) {
    showMessage('پیوند پیگیری معتبر نیست', 'از فرستنده بخواهید پیوند تازه‌ای برایتان بفرستد.', 'error');
    return;
  }
  if (!navigator.onLine) {
    showMessage('اتصال اینترنت موجود نیست', 'برای دیدن وضعیت تازه، اینترنت را وصل و صفحه را دوباره باز کنید.');
    return;
  }
  if (!supabase) {
    showMessage('اتصال سرور آماده نیست', 'مدیر برنامه باید تنظیمات اتصال Supabase را بررسی کند.', 'error');
    return;
  }
  try {
    const { data, error } = await supabase.rpc('get_public_clearance_tracking', { p_tracking_code: code });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      showMessage('پرونده پیدا نشد', 'پیوند ممکن است غیرفعال شده باشد یا شمارهٔ آن اشتباه باشد.', 'error');
      return;
    }
    renderCase(row);
  } catch {
    showMessage('وضعیت پرونده دریافت نشد', 'اتصال را بررسی کنید و کمی بعد دوباره تلاش نمایید.', 'error');
  }
}

loadTracking();
