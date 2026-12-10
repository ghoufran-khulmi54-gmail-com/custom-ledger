import { type HTMLAttributes, type ReactNode } from "react";

/** Presentational only: values are supplied by the consuming app, never calculated here. */
export function MetricCard({label, value, unit, note, tone = "default", className = "", ...props}: 
  Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
    label: ReactNode; value: ReactNode; unit?: ReactNode; note?: ReactNode;
    tone?: "default" | "income" | "expense";
  }) {
  return <div className={`ga-metric kpi-card ${className}`} data-tone={tone} {...props}>
    <div className="ga-metric-label kpi-label">{label}</div>
    <div className="ga-metric-value kpi-value">
      <bdi className="ga-number" dir="ltr">{value}</bdi>
      {unit && <span className="ga-metric-unit kpi-unit">{unit}</span>}
    </div>
    {note && <div className="ga-hint kpi-meta">{note}</div>}
  </div>;
}
