import type { ReactNode } from "react";

export function Section({number, title, description, children, className = ""}: {
  number?: string; title: string; description?: string; children: ReactNode; className?: string;
}) {
  return <section className={`preview-section ${className}`}>
    <div className="section-top">
      <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
      {number && <span className="section-number" aria-hidden="true">{number}</span>}
    </div>
    {children}
  </section>;
}
export function PageHeading({eyebrow, title, children}: {eyebrow: string; title: string; children: ReactNode}) {
  return <header className="page-heading"><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{children}</p></header>;
}
