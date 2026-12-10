import { useState } from "react";
import { useGetClearanceFees } from "@workspace/api-client-react";
import { MetricCard } from "@workspace/gomrok-asaan/components/card";
import { Field, Input } from "@workspace/gomrok-asaan/components/field";
import { PageHeading, LoadingBlock, ErrorNotice, formatAfn } from "@/lib/shared";
import { Banknote, CalendarDays, CircleDollarSign, HandCoins } from "lucide-react";

function monthStart() {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
}
function todayString() { return new Date().toISOString().slice(0, 10); }

export default function FinancePage() {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayString());
  const fees = useGetClearanceFees({ from: from || undefined, to: to || undefined });
  return <div>
    <PageHeading title="امور مالی" description="خلاصه هزینه خدمات پرونده‌های ترخیص‌شده و مانده قابل وصول." />
    <section className="mb-6 grid gap-4 rounded-lg border border-border bg-card p-4 sm:grid-cols-2">
      <Field id="finance-from" label="از تاریخ"><Input id="finance-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} data-testid="input-finance-from" /></Field>
      <Field id="finance-to" label="تا تاریخ"><Input id="finance-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} data-testid="input-finance-to" /></Field>
    </section>
    {fees.isLoading ? <LoadingBlock label="در حال بارگذاری خلاصه مالی" /> : fees.isError || !fees.data ? <ErrorNotice retry={() => void fees.refetch()} /> : <>
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="پرونده‌های ترخیص‌شده" value={fees.data.clearedCases} unit="پرونده" note="در بازه انتخاب‌شده" />
        <MetricCard label="وصول‌شده" value={formatAfn(fees.data.collectedAfn)} unit="افغانی" note="مبالغ تسویه‌شده" tone="income" />
        <MetricCard label="مانده مطالبات" value={formatAfn(fees.data.dueAfn)} unit="افغانی" note="پس از ترخیص قابل وصول" tone="expense" />
        <MetricCard label="معاف‌شده" value={formatAfn(fees.data.waivedAfn)} unit="افغانی" note="مبالغ بخشوده‌شده" />
      </section>
      <section className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-5">
          <div className="flex items-center gap-3"><span className="flex size-11 items-center justify-center rounded-lg bg-secondary text-chart-2"><HandCoins className="size-5" /></span><div><h2 className="m-0 text-lg font-bold">قاعده شفافیت مالی</h2><p className="mb-0 mt-1 text-sm text-muted-foreground">وضعیت پرداخت فقط برای پرونده ترخیص‌شده فعال می‌شود.</p></div></div>
          <div className="mt-5 space-y-3 text-sm leading-6">
            <p className="m-0 rounded-md bg-muted p-4">پرونده‌های در جریان تا زمان تأیید ترخیص در محاسبات مطالبات قابل پرداخت قرار نمی‌گیرند.</p>
            <p className="m-0 rounded-md bg-muted p-4">وضعیت وصول، معافیت و مانده از اطلاعات واقعی پرونده‌ها و بازه انتخابی گرفته می‌شود.</p>
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="m-0 flex items-center gap-2 text-lg font-bold"><CircleDollarSign className="size-5 text-chart-2" /> نسبت وصول و مانده</h2>
          <div className="mt-6 space-y-5">
            <FeeBar title="وصول‌شده" amount={fees.data.collectedAfn} max={fees.data.collectedAfn + fees.data.dueAfn} />
            <FeeBar title="مطالبات" amount={fees.data.dueAfn} max={fees.data.collectedAfn + fees.data.dueAfn} />
          </div>
          <p className="mb-0 mt-6 flex items-center gap-2 text-xs text-muted-foreground"><CalendarDays className="size-4" /> تاریخ گزارش: {fees.data.from} تا {fees.data.to}</p>
        </div>
      </section>
      <section className="mt-6 rounded-lg border border-border bg-card p-5"><h2 className="m-0 flex items-center gap-2 text-lg font-bold"><Banknote className="size-5 text-chart-2" /> یادآوری حسابداری</h2><p className="mb-0 mt-2 text-sm leading-6 text-muted-foreground">این صفحه گزارش جمعی است؛ برای تغییر وضعیت پرداخت، پرونده را باز کنید و اطلاعات را پس از ترخیص نهایی بروزرسانی نمایید.</p></section>
    </>}
  </div>;
}

function FeeBar({ title, amount, max }: { title: string; amount: number; max: number }) {
  const ratio = max > 0 ? Math.min(100, Math.round((amount / max) * 100)) : 0;
  return <div><div className="mb-2 flex justify-between gap-3 text-sm"><span>{title}</span><span className="font-semibold">{formatAfn(amount)} ؋</span></div><div className="h-3 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-chart-2" style={{ width: `${ratio}%` }} /></div><p className="mb-0 mt-1 text-xs text-muted-foreground">{ratio}٪ از مجموع مبلغ قابل گزارش</p></div>;
}
