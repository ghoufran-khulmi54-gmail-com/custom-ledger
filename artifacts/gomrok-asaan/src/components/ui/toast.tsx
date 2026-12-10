import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

export type ToastType = "info" | "success" | "error";
type ToastItem = { id: number; message: string; type: ToastType };
type ShowToast = (message: string, type?: ToastType) => void;

const ToastContext = createContext<ShowToast | null>(null);

/**
 * Port of the desk's `showToast(message, type)`: appends `.toast.toast-<type>`
 * to a polite `.toast-container[role=status]`, text-only (React escapes the
 * message like `textContent`), removed after `duration` (source: 4000ms).
 * Timers are cleared on unmount. Nothing is shown until the app calls it.
 */
export function ToastProvider({children, duration = 4000}: {children: ReactNode; duration?: number}) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timers = useRef(new Set<number>());
  const nextId = useRef(0);
  useEffect(() => () => { timers.current.forEach(clearTimeout); timers.current.clear(); }, []);
  const showToast = useCallback<ShowToast>((message, type = "info") => {
    const id = ++nextId.current;
    setToasts(list => [...list, {id, message, type}]);
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      setToasts(list => list.filter(toast => toast.id !== id));
    }, duration);
    timers.current.add(timer);
  }, [duration]);
  return <ToastContext.Provider value={showToast}>
    {children}
    <div className="ga-toast-container toast-container" role="status" aria-live="polite">
      {toasts.map(toast => <div key={toast.id} className={`ga-toast toast toast-${toast.type}`} data-type={toast.type}>{toast.message}</div>)}
    </div>
  </ToastContext.Provider>;
}

/** Returns the source-compatible `showToast(message, type)` function. */
export function useToast(): ShowToast {
  const show = useContext(ToastContext);
  if (!show) throw new Error("useToast must be used inside ToastProvider");
  return show;
}
