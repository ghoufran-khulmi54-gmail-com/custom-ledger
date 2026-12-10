import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes, type LabelHTMLAttributes, type ReactNode } from "react";

export function Label({className = "", ...props}: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={`ga-label form-label ${className}`} {...props}/>;
}
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({className = "", ...props}, ref) {
    return <input ref={ref} className={`ga-control form-input ${className}`} {...props}/>;
  }
);
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({className = "", ...props}, ref) {
    return <select ref={ref} className={`ga-control form-select ${className}`} {...props}/>;
  }
);
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({className = "", ...props}, ref) {
    return <textarea ref={ref} className={`ga-control ga-textarea form-textarea ${className}`} {...props}/>;
  }
);
export const Checkbox = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, "type">>(
  function Checkbox({className = "", ...props}, ref) {
    return <input ref={ref} type="checkbox" className={`ga-checkbox ${className}`} {...props}/>;
  }
);

/** IDs remain explicit, matching the source's label-for/control-id contract. */
export function Field({id, label, hint, error, children}: {
  id: string; label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode;
}) {
  return <div className="ga-field form-group">
    <Label htmlFor={id}>{label}</Label>
    {children}
    {hint && <p className="ga-hint" id={`${id}-hint`}>{hint}</p>}
    {error && <p className="ga-error" id={`${id}-error`} role="alert">{error}</p>}
  </div>;
}
