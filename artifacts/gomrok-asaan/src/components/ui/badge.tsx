import { type HTMLAttributes } from "react";

export const STAGES = {
  "pre-entry": "پیش‌ورودی", border: "در سرحد", customs: "در گمرک",
  clearance: "ترخیص‌شده", remittance: "حواله‌شده",
} as const;
export function StageBadge({stage, className = "", children, ...props}: 
  HTMLAttributes<HTMLSpanElement> & {stage: keyof typeof STAGES}) {
  return <span className={`ga-badge stage-tag stage-${stage} ${className}`} {...props}>
    <span className="ga-dot" aria-hidden="true"/>{children ?? STAGES[stage]}
  </span>;
}
export function SyncBadge({state, className = "", children, ...props}: 
  HTMLAttributes<HTMLSpanElement> & {state: "online" | "offline" | "syncing"}) {
  const text = {online:"با سرور همگام است",offline:"فقط روی دستگاه",syncing:"در حال همگام‌سازی"};
  return <span className={`ga-badge sync-badge ${state} ${className}`} role="status" {...props}>
    <span className="ga-dot" aria-hidden="true"/>{children ?? text[state]}
  </span>;
}
