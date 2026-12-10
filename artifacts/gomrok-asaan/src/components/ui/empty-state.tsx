import type { HTMLAttributes, ReactNode } from "react";

export type EmptyStateProps = Omit<HTMLAttributes<HTMLDivElement>, "title"> & {
  title: ReactNode;
  description?: ReactNode;
  /** Optional decorative icon; rendered aria-hidden inside `.empty-state-icon`. */
  icon?: ReactNode;
  /** Optional action, usually a Button. The app decides visibility and behaviour. */
  action?: ReactNode;
  headingLevel?: 2 | 3 | 4;
};

/** Native `.empty-state` block with `.empty-state-title` and `.empty-state-desc`. */
export function EmptyState({title, description, icon, action, headingLevel = 3, className = "", ...props}: EmptyStateProps) {
  const Heading = `h${headingLevel}` as "h3";
  return <div className={`ga-empty empty-state ${className}`} {...props}>
    {icon ? <span className="ga-empty-icon empty-state-icon" aria-hidden="true">{icon}</span> : null}
    <Heading className="ga-empty-title empty-state-title">{title}</Heading>
    {description ? <p className="ga-empty-desc empty-state-desc">{description}</p> : null}
    {action}
  </div>;
}
