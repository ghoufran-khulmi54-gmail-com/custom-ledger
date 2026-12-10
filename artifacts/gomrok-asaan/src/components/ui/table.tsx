import { forwardRef, type TableHTMLAttributes, type HTMLAttributes, type ThHTMLAttributes, type TdHTMLAttributes } from "react";

export const Table = forwardRef<HTMLTableElement, TableHTMLAttributes<HTMLTableElement> & {scrollLabel?: string}>(
  function Table({className = "", scrollLabel = "جدول؛ برای دیدن همهٔ ستون‌ها افقی پیمایش کنید", ...props}, ref) {
    return <div className="ga-table-scroll table-container" role="region" aria-label={scrollLabel} tabIndex={0}>
      <table ref={ref} className={`ga-table records-table ${className}`} {...props}/>
    </div>;
  }
);
export function TableHeader(props: HTMLAttributes<HTMLTableSectionElement>) { return <thead {...props}/>; }
export function TableBody(props: HTMLAttributes<HTMLTableSectionElement>) { return <tbody {...props}/>; }
export function TableRow(props: HTMLAttributes<HTMLTableRowElement>) { return <tr {...props}/>; }
export function TableHead({scope = "col", ...props}: ThHTMLAttributes<HTMLTableCellElement>) { return <th scope={scope} {...props}/>; }
export function TableCell({numeric, className = "", ...props}: TdHTMLAttributes<HTMLTableCellElement> & {numeric?: boolean}) {
  return <td className={`${numeric ? "ga-number number-col" : ""} ${className}`} {...(numeric ? {dir:"ltr"} : {})} {...props}/>;
}
export function TableCaption(props: HTMLAttributes<HTMLTableCaptionElement>) { return <caption {...props}/>; }
