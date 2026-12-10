import { useState } from "react";
import { useGetClearanceFees } from "@workspace/api-client-react";
import { MetricCard } from "@workspace/gomrok-asaan/components/card";
import { Select, Field } from "@workspace/gomrok-asaan/components/field";
import { PageHeading, LoadingBlock, ErrorNotice, formatAfn, formatDate } from "@/lib/shared";
import { CalendarRange, ChartNoAxesCombined, CircleCheck, Wallet } from "lucide-react";

type Period = "week" | "month";
function periodRange(period: Period) {
  const end = new Date();
  const start = new Date(end);
  if (period === "week") start.setDate(end.getDate() - 6);
  else start.setDate(1);
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

export default function ReportsPage() {
  const [period, setPeriod] = useState<Period>("week");
  const range = periodRange(period);
  const report = useGetClearanceFees(range);
  return <div>
    <PageHeading title="گزارش‌ها" description="خلاصه هفتگی یا ماهانه پرونده‌های ترخیص و هزینه خدمات." />
    <section className="mb-6 flex flex-col justify-between gap-4 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-end">
      <div><h2 className="m-0 text-base font-bold">دوره گزارش</h2><p className="mb-0 mt-1 text-sm text-muted-foreground">محدوده زمانی گزارش را انتخاب کنید.</p></div>
      <Field id="report-period" label="انتخاب دوره"><Select id="report-period" value={period} onChange={(event) => setPeriod(event.target.value as Period)} data-testid="select-report-period"><option value="week">۷ روز گذشته</option><option value="month">ماه جاری</option></Select></Field>
    </section>
    {report.isLoading ? <LoadingBlock label="در حال تولید گزارش" /> : report.isError || !report.data ? <ErrorNotice retry={() => void report.refetch()} /> : <>
      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-lg bg-secondary px-4 py-3 text-sm text-secondary-foreground"><CalendarRange className="size-5 text-chart-2" /><span className="font-semibold">{period === "week" ? "گزارش هفتگی" : "گزارش ماهانه"}</span><span className="text-muted-foreground">{formatDate(report.data.from)} — {formatDate(report.data.to)}</span></div>
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="پرونده ترخیص‌شده" value={report.data.clearedCases} unit="پرونده" note="تکمیل‌شده در دوره" tone="income" />
        <MetricCard label="وصول هزینه" value={formatAfn(report.data.collectedAfn)} unit="افغانی" note="پرداخت‌شده در دوره" tone="income" />
        <MetricCard label="مانده پرداخت" value={formatAfn(report.data.dueAfn)} unit="افغانی" note="مطالبات پس از ترخیص" tone="expense" />
        <MetricCard label="معافیت‌ها" value={formatAfn(report.data.waivedAfn)} unit="افغانی" note="مبالغ معاف‌شده" />
      </section>
      <section className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="m-0 flex items-center gap-2 text-lg font-bold"><ChartNoAxesCombined className="size-5 text-chart-2" /> ترکیب مالی دوره</h2>
          <div className="mt-6 space-y-5">
            <Breakdown label="وصول‌شده" value={report.data.collectedAfn} max={report.data.collectedAfn + report.data.dueAfn + report.data.waivedAfn} />
            <Breakdown label="در انتظار پرداخت" value={report.data.dueAfn} max={report.data.collectedAfn + report.data.dueAfn + report.data.waivedAfn} />
            <Breakdown label="معاف‌شده" value={report.data.waivedAfn} max={report.data.collectedAfn + report.data.dueAfn + report.data.waivedAfn} />
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="m-0 flex items-center gap-2 text-lg font-bold"><CircleCheck className="size-5 text-chart-2" /> جمع‌بندی</h2>
          <p className="mt-4 text-sm leading-7 text-muted-foreground">در بازه انتخاب‌شده <strong className="text-foreground">{formatAfn(report.data.clearedCases)}</strong> پرونده ترخیص شده است. مجموع مبالغ وصول‌شده <strong className="text-chart-2">{formatAfn(report.data.collectedAfn)} افغانی</strong> بوده است.</p>
          <div className="mt-5 rounded-md bg-muted p-4"><p className="m-0 flex items-center gap-2 text-sm font-semibold"><Wallet className="size-4 text-chart-2" /> مانده قابل پیگیری</p><p className="mb-0 mt-2 text-xl font-bold">{formatAfn(report.data.dueAfn)} <span className="text-sm font-normal text-muted-foreground">افغانی</span></p></div>
        </div>
      </section>
    </>}
  </div>;
}

function Breakdown({ label, value, max }: { label: string; value: number; max: number }) {
  const percent = max ? Math.round(value / max * 100) : 0;
  return <div><div className="mb-2 flex justify-between gap-3 text-sm"><span>{label}</span><span>{formatAfn(value)} ؋</span></div><div className="h-3 rounded-full bg-muted"><div className="h-3 rounded-full bg-chart-2" style={{ width: `${percent}%` }} /></div></div>;
}
