// Shamsi date-field bridge. Keeps every original date element (ID, .value, events) as the
// canonical store, and shows a visible Shamsi YYYY/MM/DD text field + picker button instead.
//  - input[type=date]                → mode "iso":    original.value = YYYY-MM-DD (PostgreSQL)
//  - input[data-shamsi-field=jalali] → mode "jalali": original.value = ASCII YYYY/MM/DD Shamsi
// Never writes a value on mount or on programmatic assignment; only user edits/confirmations do.
// No storage, auth or network access.
import {
  getShamsiParts, formatShamsiInput, parseShamsiInput, storedDateToISO,
} from "./shamsi-calendar-domain.js";
import { openShamsiPicker, calendarIcon } from "./shamsi-calendar.js";

const VALUE_DESC = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const MIRRORED = ["disabled", "readonly", "required"];
const EXAMPLE = "1404/01/15";
const controllers = new Map();
let uid = 0;

const MSG = {
  invalid: `تاریخ شمسی معتبر نیست. شکل درست: ${EXAMPLE} (سال/ماه/روز)`,
  required: "وارد کردن این تاریخ لازم است.",
  min: (t) => `تاریخ نباید پیش از ${t} باشد.`,
  max: (t) => `تاریخ نباید پس از ${t} باشد.`,
};

/** Persian/Arabic digits → ASCII; common separators → "/"; 8 bare digits → YYYY/MM/DD. */
export function normalizeTypedShamsi(text) {
  let s = String(text ?? "")
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u200E\u200F\u202A-\u202E]/g, "")
    .trim()
    .replace(/\s*[-.\u066B\u060C\\]\s*|\s+/g, "/")
    .replace(/\s*\/\s*/g, "/");
  if (/^\d{8}$/.test(s)) s = `${s.slice(0, 4)}/${s.slice(4, 6)}/${s.slice(6)}`;
  return s;
}

function isoToJalaliCanonical(iso) {
  const p = getShamsiParts(iso);
  return `${p.year}/${String(p.month).padStart(2, "0")}/${String(p.day).padStart(2, "0")}`;
}

function validISO(v) {
  if (!ISO_RE.test(v || "")) return null;
  try { getShamsiParts(v); return v; } catch { return null; }
}

function storedToISO(mode, raw) {
  if (!raw) return null;
  if (mode === "iso") return validISO(raw) || (() => { try { return storedDateToISO(raw); } catch { return null; } })();
  try { return storedDateToISO(raw); } catch { return null; }
}

function labelTextFor(original) {
  const lbl = original.labels?.[0] || (original.id && document.querySelector(`label[for="${CSS.escape(original.id)}"]`));
  const t = lbl?.querySelector(".form-label")?.textContent || lbl?.textContent || "";
  return t.replace(/\s+/g, " ").trim();
}

/**
 * Enhance one original date element. Idempotent.
 * @returns controller { original, visible, button, mode, getISO, validate, syncFromOriginal }
 */
export function enhanceDateField(original) {
  if (!(original instanceof HTMLInputElement)) return null;
  if (controllers.has(original)) return controllers.get(original);

  const mode = original.dataset.shamsiField === "iso" || original.type === "date" ? "iso" : "jalali";
  const id = original.id || `shamsiField${++uid}`;
  const labelText = labelTextFor(original);
  const labels = original.id ? [...document.querySelectorAll(`label[for="${CSS.escape(original.id)}"]`)] : [];
  const minISO = mode === "iso" ? validISO(original.getAttribute("min")) : null;
  const maxISO = mode === "iso" ? validISO(original.getAttribute("max")) : null;
  const resetValue = original.getAttribute("value") || "";
  const initialRaw = VALUE_DESC.get.call(original);

  // Visible field.
  const visibleId = `${id}Shamsi`;
  const errId = `${id}ShamsiError`;
  const visible = document.createElement("input");
  visible.type = "text";
  visible.id = visibleId;
  visible.className = "form-input shamsi-field-input";
  visible.dir = "ltr";
  visible.lang = "en";
  visible.inputMode = "numeric";
  visible.autocomplete = "off";
  visible.placeholder = EXAMPLE;
  visible.setAttribute("aria-describedby", errId);
  visible.dataset.testid = `input-${id}-shamsi`;
  visible.setAttribute("data-testid", `input-${id}-shamsi`);
  if (labelText) visible.title = `${labelText} — شکل: ${EXAMPLE}`;

  const pick = document.createElement("button");
  pick.type = "button";
  pick.className = "btn btn-secondary btn-icon shamsi-field-pick";
  pick.setAttribute("aria-label", `انتخاب ${labelText || "تاریخ"} از تقویم شمسی`);
  pick.setAttribute("aria-haspopup", "dialog");
  pick.setAttribute("data-testid", `button-${id}-shamsi-picker`);
  pick.append(calendarIcon());

  const err = document.createElement("span");
  err.id = errId;
  err.className = "form-hint shamsi-field-error";
  err.setAttribute("aria-live", "polite");
  err.hidden = true;

  const row = document.createElement("span");
  row.className = "shamsi-field";
  row.append(visible, pick);

  original.insertAdjacentElement("afterend", row);
  row.insertAdjacentElement("afterend", err);

  // Original becomes a hidden canonical store; value is preserved by the type switch.
  original.type = "hidden";
  VALUE_DESC.set.call(original, initialRaw);
  original.dataset.shamsiEnhanced = mode;
  for (const l of labels) l.htmlFor = visibleId;

  let showErrors = false;

  function mirrorAttrs() {
    for (const a of MIRRORED) visible.toggleAttribute(a, original.hasAttribute(a));
    pick.disabled = original.disabled || original.readOnly;
    row.classList.toggle("is-disabled", original.disabled);
  }

  function setError(msg) {
    visible.setCustomValidity(msg || "");
    const show = !!msg && showErrors;
    visible.setAttribute("aria-invalid", show ? "true" : "false");
    err.textContent = show ? msg : "";
    err.hidden = !show;
  }

  /** Validate visible text without writing canonical. Returns ISO|""|null(invalid). */
  function evaluate() {
    const text = normalizeTypedShamsi(visible.value);
    if (!text) {
      setError(visible.required ? MSG.required : "");
      return visible.required ? null : "";
    }
    let iso = null;
    try { iso = parseShamsiInput(text); } catch { iso = null; }
    if (!iso) { setError(MSG.invalid); return null; }
    if (minISO && iso < minISO) { setError(MSG.min(formatShamsiInput(minISO))); return null; }
    if (maxISO && iso > maxISO) { setError(MSG.max(formatShamsiInput(maxISO))); return null; }
    setError("");
    return iso;
  }

  function writeCanonical(next, type) {
    const prev = VALUE_DESC.get.call(original);
    if (prev === next) return false;
    VALUE_DESC.set.call(original, next);
    original.dispatchEvent(new Event(type, { bubbles: true }));
    return true;
  }

  /** User edit → canonical. Invalid text clears canonical (never keeps a stale date). */
  function commitFromVisible(eventType) {
    const iso = evaluate();
    const next = iso ? (mode === "iso" ? iso : isoToJalaliCanonical(iso)) : "";
    const changed = writeCanonical(next, "input");
    if (eventType === "change" && changed !== null) {
      original.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return iso;
  }

  /** Programmatic/original value → visible text. Never writes canonical. */
  function syncFromOriginal() {
    const raw = VALUE_DESC.get.call(original);
    const iso = storedToISO(mode, raw);
    visible.value = iso ? formatShamsiInput(iso) : (raw || "");
    showErrors = false;
    if (raw && !iso) { setError(MSG.invalid); }
    else setError(visible.required && !raw ? MSG.required : "");
  }

  // Wrap only this element's own value setter.
  Object.defineProperty(original, "value", {
    configurable: true,
    enumerable: true,
    get() { return VALUE_DESC.get.call(this); },
    set(v) { VALUE_DESC.set.call(this, v == null ? "" : String(v)); syncFromOriginal(); },
  });

  visible.addEventListener("input", (e) => {
    e.stopPropagation();
    commitFromVisible("input");
  });
  visible.addEventListener("change", (e) => {
    e.stopPropagation();
    showErrors = true;
    const iso = commitFromVisible("change");
    if (iso) visible.value = formatShamsiInput(iso);
    evaluate();
  });
  visible.addEventListener("blur", () => {
    showErrors = true;
    const iso = evaluate();
    if (iso) visible.value = formatShamsiInput(iso);
  });
  visible.addEventListener("invalid", () => { showErrors = true; evaluate(); });
  visible.addEventListener("keydown", (e) => {
    if ((e.altKey && e.key === "ArrowDown") || e.key === "F4") { e.preventDefault(); openPicker(); }
  });

  function openPicker() {
    if (original.disabled || original.readOnly) return;
    const current = evaluate() || storedToISO(mode, VALUE_DESC.get.call(original)) || undefined;
    openShamsiPicker({
      initialISO: current,
      label: labelText || "تاریخ",
      minISO, maxISO,
      returnFocus: visible,
      onConfirm(iso) {
        visible.value = formatShamsiInput(iso);
        showErrors = true;
        commitFromVisible("change");
      },
    });
  }
  pick.addEventListener("click", openPicker);

  const form = original.form;
  if (form) {
    form.addEventListener("reset", () => {
      // Hidden inputs ignore reset; restore their default synchronously so later
      // programmatic defaults (set after reset()) still win, then refresh visible text
      // after the browser has reset the visible field itself.
      VALUE_DESC.set.call(original, resetValue);
      setTimeout(syncFromOriginal, 0);
    });
  }

  new MutationObserver(mirrorAttrs).observe(original, { attributes: true, attributeFilter: MIRRORED });
  mirrorAttrs();
  syncFromOriginal();

  const controller = {
    original, visible, button: pick, mode,
    getISO: () => storedToISO(mode, VALUE_DESC.get.call(original)),
    validate: () => { showErrors = true; return evaluate(); },
    syncFromOriginal,
    openPicker,
  };
  controllers.set(original, controller);
  return controller;
}

// Final guard: never let a form submit while a Shamsi field holds invalid text.
function onSubmitCapture(e) {
  const form = e.target;
  if (!(form instanceof HTMLFormElement)) return;
  let firstBad = null;
  for (const c of controllers.values()) {
    if (c.original.form !== form || c.visible.disabled) continue;
    if (c.validate() === null && !firstBad) firstBad = c.visible;
  }
  if (firstBad) {
    e.preventDefault();
    e.stopImmediatePropagation();
    firstBad.reportValidity();
    firstBad.focus();
  }
}

export function getDateFieldController(originalOrId) {
  const elmt = typeof originalOrId === "string" ? document.getElementById(originalOrId) : originalOrId;
  return controllers.get(elmt) || null;
}

/** Enhance every original date input under root. */
export function initShamsiDateFields(root = document) {
  if (!initShamsiDateFields.bound) {
    document.addEventListener("submit", onSubmitCapture, true);
    initShamsiDateFields.bound = true;
  }
  return [...root.querySelectorAll(
    'input[type="date"], input[data-shamsi-field="iso"], input[data-shamsi-field="jalali"]',
  )]
    .map(enhanceDateField)
    .filter(Boolean);
}

if (typeof document !== "undefined" && !globalThis.__SHAMSI_DATE_FIELDS_NO_AUTO__) {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => initShamsiDateFields(), { once: true });
  else initShamsiDateFields();
}
