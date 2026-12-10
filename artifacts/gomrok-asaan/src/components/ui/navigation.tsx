import type { HTMLAttributes } from "react";
import { ButtonLink } from "./button";

export type NavigationItem = {
  href: string;
  label: string;
  /** Consumer-computed current view; rendered as aria-current="page". */
  current?: boolean;
  /** Permission-controlled availability stays consumer-owned. */
  hidden?: boolean;
};

export type WorkspaceNavigationProps = HTMLAttributes<HTMLElement> & {
  /** Accessible name; the source uses "بخش‌های برنامه". */
  label?: string;
  items: NavigationItem[];
};

/**
 * Native `<nav class="workspace-navigation">` of `.btn.btn-secondary.btn-sm`
 * anchors. Hrefs, routing and current state belong to the consumer; on phones
 * every link stays reachable through horizontal scrolling as in the source.
 */
export function WorkspaceNavigation({label = "بخش‌های برنامه", items, className = "", ...props}: WorkspaceNavigationProps) {
  return <nav className={`ga-navigation workspace-navigation ${className}`} aria-label={label} {...props}>
    {items.filter(item => !item.hidden).map(item =>
      <ButtonLink key={item.href} size="sm" variant="secondary" href={item.href} aria-current={item.current ? "page" : undefined}>{item.label}</ButtonLink>)}
  </nav>;
}
