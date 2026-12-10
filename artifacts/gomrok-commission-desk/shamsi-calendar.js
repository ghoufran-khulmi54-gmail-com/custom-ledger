// Hijri Shamsi calendar dialog.
// - Read-only mode: header/login entry button; never touches records, storage, auth or forms.
// - Picker mode: openShamsiPicker(); only the confirm button invokes onConfirm.
import {
  SHAMSI_MONTHS, SHAMSI_WEEKDAYS, getTodayISO, getShamsiParts, shamsiToISO,
  getMonthDays, shiftShamsiMonth, formatShamsiDate, formatGregorianDate,
  toEnglishDigits, addISODays, MIN_SHAMSI_YEAR, MAX_SHAMSI_YEAR,
} from "./shamsi-calendar-domain.js";

const MIN_YEAR = MIN_SHAMSI_YEAR;
const MAX_YEAR = MAX_SHAMSI_YEAR;
let uid = 0;

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k === "className") node.className = v;
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
}

function button(attrs, children) {
  return el("button", { type: "button", ...attrs }, children);
}

export function calendarIcon() { return icon(ICON_CAL); }

function icon(path) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "18"); svg.setAttribute("height", "18");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor"); svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round");
  p.setAttribute("stroke-width", "2"); p.setAttribute("d", path);
  svg.append(p);
  return svg;
}

const ICON_CAL = "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z";
const ICON_NEXT = "M15 19l-7-7 7-7"; // RTL: next month points left
const ICON_PREV = "M9 5l7 7-7 7";

function safeParts(iso) {
  try {
    const p = getShamsiParts(iso);
    return p && p.year >= MIN_YEAR && p.year <= MAX_YEAR ? p : null;
  } catch { return null; }
}

/** Build one calendar dialog. picker=false → read-only; picker=true → confirm/cancel. */
function createCalendarDialog({ picker = false, now = () => new Date() } = {}) {
  const id = `shamsiCal${++uid}`;
  const tid = picker ? "shamsi-picker" : "shamsi";
  let todayISO = getTodayISO(now());
  let selectedISO = todayISO;
  let view = { ...getShamsiParts(todayISO) };
  let returnFocus = null;
  let onConfirm = null;
  let minISO = null;
  let maxISO = null;
  let onAfterClose = null;

  const inRange = (iso) => !!safeParts(iso) && (!minISO || iso >= minISO) && (!maxISO || iso <= maxISO);

  const title = el("h2", { className: "modal-title", id: `${id}Title`, text: picker ? "انتخاب تاریخ شمسی" : "تقویم هجری شمسی" });
  const closeBtn = button({ className: "modal-close", "aria-label": picker ? "انصراف و بستن" : "بستن تقویم", "data-testid": `button-close-${tid}` }, [icon("M6 18L18 6M6 6l12 12")]);
  const todayLine = el("p", { className: "shamsi-today", "data-testid": `text-${tid}-today` });

  const prevBtn = button({ className: "btn btn-secondary btn-icon", "aria-label": "ماه قبل", "data-testid": `button-${tid}-prev-month` }, [icon(ICON_PREV)]);
  const nextBtn = button({ className: "btn btn-secondary btn-icon", "aria-label": "ماه بعد", "data-testid": `button-${tid}-next-month` }, [icon(ICON_NEXT)]);
  const monthSelect = el("select", { className: "form-select", id: `${id}Month`, "data-testid": `select-${tid}-month` },
    SHAMSI_MONTHS.map((m, i) => el("option", { value: i + 1, text: m })));
  const yearInput = el("input", {
    className: "form-input", id: `${id}Year`, type: "number", inputmode: "numeric", lang: "en",
    min: MIN_YEAR, max: MAX_YEAR, step: 1, "data-testid": `input-${tid}-year`,
  });
  const jump = el("div", { className: "shamsi-jump" }, [
    el("label", { className: "form-group" }, [el("span", { className: "form-label", text: "ماه" }), monthSelect]),
    el("label", { className: "form-group" }, [el("span", { className: "form-label", text: "سال" }), yearInput]),
  ]);
  const nav = el("div", { className: "shamsi-nav" }, [prevBtn, jump, nextBtn]);

  const caption = el("p", { className: "shamsi-caption", id: `${id}Caption`, "aria-live": "polite" });
  const head = el("div", { className: "shamsi-weekdays", "aria-hidden": "true" },
    SHAMSI_WEEKDAYS.map((w) => el("span", { title: w, text: w.replace(/شنبه$/, "").trim() || w })));
  const grid = el("div", { className: "shamsi-grid", role: "grid", "aria-labelledby": `${id}Caption` });

  const selLine = el("div", { className: "shamsi-selected", "aria-live": "polite", "data-testid": `text-${tid}-selected` });
  const note = el("p", {
    className: "form-hint",
    text: picker
      ? "تاریخ فقط با دکمه «تأیید تاریخ» در خانه فرم گذاشته می‌شود؛ انصراف یا Escape خانه را تغییر نمی‌دهد."
      : "این تقویم فقط برای دیدن تاریخ است؛ انتخاب یک روز تاریخ هیچ ثبت یا حسابی را تغییر نمی‌دهد.",
  });

  const todayBtn = button({ className: "btn btn-secondary", "data-testid": `button-${tid}-today` }, "برو به امروز");
  const cancelBtn = button({ className: "btn btn-secondary", "data-testid": `button-${tid}-cancel` }, picker ? "انصراف" : "بستن");
  const confirmBtn = picker ? button({ className: "btn btn-primary", "data-testid": `button-${tid}-confirm` }, "تأیید تاریخ") : null;
  if (!picker) todayBtn.className = "btn btn-primary";

  const content = el("div", {
    className: "modal-content shamsi-dialog", role: "dialog", "aria-modal": "true",
    "aria-labelledby": `${id}Title`, tabindex: "-1",
  }, [
    el("div", { className: "modal-header" }, [title, closeBtn]),
    el("div", { className: "modal-body" }, [todayLine, nav, caption, head, grid, selLine, note]),
    el("div", { className: "modal-footer" }, [cancelBtn, todayBtn, confirmBtn]),
  ]);
  const overlay = el("div", { className: "modal-overlay shamsi-overlay", id, "aria-hidden": "true" }, [content]);
  overlay.inert = true;
  document.body.append(overlay);

  const isOpen = () => overlay.classList.contains("open");

  function refreshToday() {
    const fresh = getTodayISO(now());
    if (fresh === todayISO) return false;
    const follow = !picker && selectedISO === todayISO;
    todayISO = fresh;
    if (follow) { selectedISO = fresh; view = { ...getShamsiParts(fresh) }; }
    return true;
  }

  function render(focusSelected = false) {
    todayLine.textContent = `امروز در کابل: ${formatShamsiDate(todayISO, { includeWeekday: true })}`;
    monthSelect.value = String(view.month);
    yearInput.value = String(view.year);
    caption.textContent = `${SHAMSI_MONTHS[view.month - 1]} ${toEnglishDigits(view.year)}`;
    prevBtn.disabled = view.year <= MIN_YEAR && view.month === 1;
    nextBtn.disabled = view.year >= MAX_YEAR && view.month === 12;

    const { offset, days } = getMonthDays(view.year, view.month);
    const selInView = days.some((d) => d.iso === selectedISO);
    const tabISO = selInView ? selectedISO : (days.find((d) => d.iso === todayISO) || days[0]).iso;
    grid.replaceChildren();
    let row = el("div", { role: "row", className: "shamsi-row" });
    for (let i = 0; i < offset; i++) row.append(el("span", { role: "gridcell", className: "shamsi-blank", "aria-hidden": "true" }));
    days.forEach((d, idx) => {
      const isToday = d.iso === todayISO;
      const isSel = d.iso === selectedISO;
      const out = picker && !inRange(d.iso);
      const b = button({
        className: "shamsi-day", "data-iso": d.iso, tabindex: d.iso === tabISO ? "0" : "-1",
        "aria-label": `${formatShamsiDate(d.iso, { includeWeekday: true })}${isToday ? "، امروز" : ""}${out ? "، خارج از بازه مجاز" : ""}`,
        "aria-current": isToday ? "date" : null,
        "aria-disabled": out ? "true" : null,
        "data-testid": `button-${tid}-day-${d.day}`,
      }, toEnglishDigits(d.day));
      if (isToday) b.classList.add("is-today");
      if (isSel) b.classList.add("is-selected");
      row.append(el("span", { role: "gridcell", "aria-selected": isSel ? "true" : "false" }, [b]));
      if ((offset + idx + 1) % 7 === 0 && idx < days.length - 1) {
        grid.append(row);
        row = el("div", { role: "row", className: "shamsi-row" });
      }
    });
    grid.append(row);

    selLine.replaceChildren(
      el("span", { className: "form-label", text: "روز انتخاب‌شده" }),
      el("strong", { text: formatShamsiDate(selectedISO, { includeWeekday: true }) }),
      el("span", { className: "shamsi-greg", dir: "auto", text: `میلادی: ${formatGregorianDate(selectedISO)}` }),
    );
    const t = getShamsiParts(todayISO);
    todayBtn.disabled = selectedISO === todayISO && view.year === t.year && view.month === t.month;
    if (confirmBtn) confirmBtn.disabled = !inRange(selectedISO);
    if (focusSelected) grid.querySelector(`[data-iso="${selectedISO}"]`)?.focus();
  }

  function select(iso, focus = false) {
    const p = safeParts(iso);
    if (!p) return;
    selectedISO = iso;
    view = { year: p.year, month: p.month };
    render(focus);
  }

  function goMonth(delta) {
    const next = shiftShamsiMonth(view.year, view.month, delta);
    if (next.year < MIN_YEAR || next.year > MAX_YEAR) return;
    view = next;
    render();
  }

  function open(opts = {}) {
    if (isOpen()) return;
    refreshToday();
    returnFocus = opts.returnFocus || (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    onConfirm = typeof opts.onConfirm === "function" ? opts.onConfirm : null;
    onAfterClose = typeof opts.onClose === "function" ? opts.onClose : null;
    minISO = opts.minISO || null;
    maxISO = opts.maxISO || null;
    if (picker && opts.label) title.textContent = `انتخاب ${opts.label}`;
    else if (picker) title.textContent = "انتخاب تاریخ شمسی";
    const start = opts.initialISO && safeParts(opts.initialISO) ? opts.initialISO : todayISO;
    selectedISO = start;
    view = { year: getShamsiParts(start).year, month: getShamsiParts(start).month };
    render();
    overlay.inert = false;
    overlay.removeAttribute("aria-hidden");
    overlay.classList.add("open");
    document.addEventListener("keydown", onDocKey, true);
    requestAnimationFrame(() => grid.querySelector(`[data-iso="${selectedISO}"]`)?.focus());
  }

  function close() {
    if (!isOpen()) return;
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
    overlay.inert = true;
    document.removeEventListener("keydown", onDocKey, true);
    const target = returnFocus && returnFocus.isConnected ? returnFocus : null;
    returnFocus = null;
    onConfirm = null;
    const after = onAfterClose; onAfterClose = null;
    target?.focus();
    after?.();
  }

  function confirm() {
    if (!picker || !inRange(selectedISO)) return;
    const cb = onConfirm;
    const iso = selectedISO;
    close();
    cb?.(iso);
  }

  function onDocKey(e) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === "Tab") {
      const f = [...content.querySelectorAll("button:not([disabled]), select, input, [tabindex='0']")]
        .filter((n) => n.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  grid.addEventListener("click", (e) => {
    const b = e.target.closest(".shamsi-day");
    if (b) select(b.dataset.iso, true);
  });
  grid.addEventListener("dblclick", (e) => {
    const b = e.target.closest(".shamsi-day");
    if (b && picker) confirm();
  });
  grid.addEventListener("keydown", (e) => {
    const b = e.target.closest(".shamsi-day");
    if (!b) return;
    const cur = b.dataset.iso;
    // RTL grid: ArrowLeft moves forward in time.
    const map = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 7, ArrowUp: -7 };
    let target = null;
    if (e.key in map) {
      e.preventDefault();
      try { target = addISODays(cur, map[e.key]); } catch { target = null; }
    } else if (e.key === "Home") {
      e.preventDefault();
      target = addISODays(cur, -getShamsiParts(cur).day + 1);
    } else if (e.key === "End") {
      e.preventDefault();
      const p = getShamsiParts(cur);
      const days = getMonthDays(p.year, p.month).days;
      target = days[days.length - 1].iso;
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      const p = getShamsiParts(cur);
      const n = shiftShamsiMonth(p.year, p.month, e.key === "PageDown" ? 1 : -1);
      if (n.year < MIN_YEAR || n.year > MAX_YEAR) return;
      const len = getMonthDays(n.year, n.month).days.length;
      target = shamsiToISO(n.year, n.month, Math.min(p.day, len));
    } else if (e.key === "Enter" && picker && e.ctrlKey) {
      e.preventDefault(); confirm(); return;
    }
    if (target) select(target, true);
  });

  closeBtn.addEventListener("click", close);
  cancelBtn.addEventListener("click", close);
  confirmBtn?.addEventListener("click", confirm);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  prevBtn.addEventListener("click", () => goMonth(-1));
  nextBtn.addEventListener("click", () => goMonth(1));
  todayBtn.addEventListener("click", () => { refreshToday(); select(todayISO, true); });
  monthSelect.addEventListener("change", () => {
    view = { year: view.year, month: Number(monthSelect.value) };
    render();
  });
  yearInput.addEventListener("change", () => {
    const y = Math.trunc(Number(yearInput.value));
    if (Number.isFinite(y)) view = { year: Math.min(MAX_YEAR, Math.max(MIN_YEAR, y)), month: view.month };
    render();
  });
  yearInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); yearInput.dispatchEvent(new Event("change")); }
  });

  return {
    open, close, isOpen, refreshToday, overlay,
    getState: () => ({ todayISO, selectedISO, view: { ...view }, open: isOpen(), picker }),
    getToday: () => todayISO,
    destroy() { close(); overlay.remove(); },
  };
}

/* ---------------- Picker mode (shared single dialog) ---------------- */
let sharedPicker = null;

/**
 * Open the shared picker. Only the confirm action calls onConfirm(iso).
 * Cancel, close, overlay click and Escape never call it.
 * @param {{initialISO?:string, onConfirm:(iso:string)=>void, returnFocus?:HTMLElement,
 *          label?:string, minISO?:string, maxISO?:string, onClose?:()=>void}} opts
 */
export function openShamsiPicker(opts = {}) {
  if (!sharedPicker) sharedPicker = createCalendarDialog({ picker: true });
  sharedPicker.open(opts);
  return sharedPicker;
}

export function getShamsiPicker() { return sharedPicker; }

/* ---------------- Read-only header/login entry ---------------- */

/**
 * Mount a read-only calendar entry button into `mount`.
 * Returns { open, close, destroy, getState } for safe DOM testing.
 */
export function mountShamsiCalendar(mount, { now = () => new Date() } = {}) {
  if (!mount) return null;
  const dialog = createCalendarDialog({ picker: false, now });
  const entryLabel = el("span", { className: "shamsi-entry-text" });
  const entry = button({
    className: "btn btn-secondary shamsi-entry",
    "aria-haspopup": "dialog", "aria-controls": dialog.overlay.id, "aria-expanded": "false",
    "data-testid": "button-open-shamsi-calendar",
  }, [icon(ICON_CAL), entryLabel]);
  mount.append(entry);

  function renderEntry() {
    const t = dialog.getToday();
    entryLabel.textContent = formatShamsiDate(t);
    entry.setAttribute("aria-label", `تقویم شمسی، امروز ${formatShamsiDate(t, { includeWeekday: true })}`);
  }

  const open = () => {
    entry.setAttribute("aria-expanded", "true");
    dialog.open({ returnFocus: entry, onClose: () => entry.setAttribute("aria-expanded", "false") });
    renderEntry();
  };
  entry.addEventListener("click", open);

  // Keep Kabul "today" fresh across midnight and background resume.
  const tick = () => { if (dialog.refreshToday()) { renderEntry(); if (dialog.isOpen()) { dialog.close(); open(); } } };
  const timer = setInterval(tick, 60_000);
  const onVis = () => { if (document.visibilityState === "visible") tick(); };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("focus", tick);
  window.addEventListener("pageshow", tick);
  renderEntry();

  return {
    open, close: dialog.close, getState: dialog.getState,
    destroy() {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", tick);
      window.removeEventListener("pageshow", tick);
      dialog.destroy(); entry.remove();
    },
  };
}

/** Auto-mount into every [data-shamsi-calendar] element. */
export function initShamsiCalendars(root = document) {
  return [...root.querySelectorAll("[data-shamsi-calendar]")]
    .filter((m) => !m.dataset.shamsiMounted)
    .map((m) => { m.dataset.shamsiMounted = "true"; return mountShamsiCalendar(m); });
}

if (typeof document !== "undefined" && !globalThis.__SHAMSI_CALENDAR_NO_AUTO__) {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => initShamsiCalendars(), { once: true });
  else initShamsiCalendars();
}
