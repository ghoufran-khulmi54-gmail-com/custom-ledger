import { useEffect, useId, useRef, type HTMLAttributes, type ReactNode } from "react";

export type DialogProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  /** Consumer-owned open state; mirrors the desk's `.modal-overlay.open` class. */
  open: boolean;
  /** Called with `false` from the close control, Escape and (by default) backdrop click. */
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  /** Footer actions (usually Button). Submit handlers stay in the app. */
  footer?: ReactNode;
  closeLabel?: string;
  closeOnBackdrop?: boolean;
  /** Overrides the 760px source width, e.g. 600 for the settings dialog. */
  maxWidth?: number;
};

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Native overlay from the desk's `.modal-overlay > .modal-content[role=dialog]`.
 * Stays mounted like the source and toggles `open`. Accessibility enhancements
 * over the source controller: Escape, backdrop close, initial focus, Tab
 * containment, focus return and background scroll lock while open.
 */
export function Dialog({open, onOpenChange, title, footer, children, closeLabel = "بستن", closeOnBackdrop = true, maxWidth, className = "", ...props}: DialogProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const onChange = useRef(onOpenChange);
  onChange.current = onOpenChange;

  useEffect(() => {
    if (!open) return;
    const returnTo = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>(".ga-dialog-close")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); onChange.current(false); return; }
      if (event.key !== "Tab" || !panel.current) return;
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
        .filter(item => item.getClientRects().length > 0 && !item.hidden);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (returnTo?.isConnected) returnTo.focus();
    };
  }, [open]);

  return <div className={`ga-dialog-overlay modal-overlay ${open ? "open" : ""}`} aria-hidden={!open}
    onMouseDown={event => { if (closeOnBackdrop && event.target === event.currentTarget) onOpenChange(false); }}>
    <div ref={panel} className={`ga-dialog modal-content ${className}`} role="dialog" aria-modal="true" aria-labelledby={titleId}
      style={maxWidth ? {maxWidth} : undefined} {...props}>
      <div className="ga-dialog-header modal-header">
        <h3 id={titleId} className="ga-dialog-title modal-title">{title}</h3>
        <button type="button" className="ga-dialog-close modal-close" aria-label={closeLabel} onClick={() => onOpenChange(false)}>&times;</button>
      </div>
      <div className="ga-dialog-body modal-body">{children}</div>
      {footer ? <div className="ga-dialog-footer modal-footer">{footer}</div> : null}
    </div>
  </div>;
}
