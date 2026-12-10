import { useGetClearanceDashboard, useListClearanceActivity, type ClearanceActivity } from "@workspace/api-client-react";
import { MetricCard } from "@workspace/gomrok-asaan/components/card";
import { ButtonLink } from "@workspace/gomrok-asaan/components/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/gomrok-asaan/components/table";
import { EmptyState } from "@workspace/gomrok-asaan/components/empty-state";
import { PageHeading, LoadingBlock, ErrorNotice, StatusPill, formatAfn, formatDate, basePath } from "@/lib/shared";
import { ArrowLeft, ClipboardList, Clock3, CircleCheck, Coins } from "lucide-react";

export default function DashboardPage() {
  const dashboard = useGetClearanceDashboard();
  const activity = useListClearanceActivity({ limit: 8 });
  if (dashboard.isLoading) return <LoadingBlock />;
  if (dashboard.isError || !dashboard.data) return <ErrorNotice retry={() => void dashboard.refetch()} />;
  const summary = dashboard.data;
  return <div>
    <PageHeading title="پیشخوان" description="نمای روزانه پرونده‌ها، موارد نیازمند اقدام و وضعیت عواید." action={<ButtonLink href={`${basePath}/cases`} variant="primary" size="sm"><ArrowLeft className="size-4" /> رفتن به پرونده‌ها</ButtonLink>} />
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="آمار پرونده‌ها">
      <MetricCard label="پرونده‌های فعال" value={summary.activeCases} unit="پرونده" note="در حال طی مراحل" />
      <MetricCard label="منتظر اقدام" value={summary.awaitingAction} unit="پرونده" note="نیازمند پیگیری" tone="expense" />
      <MetricCard label="ترخیص این ماه" value={summary.clearedThisMonth} unit="پرونده" note="تکمیل‌شده" tone="income" />
      <MetricCard label="هزینه وصول‌شده" value={formatAfn(summary.feesCollectedAfn)} unit="افغانی" note={`در انتظار پرداخت: ${formatAfn(summary.feesDueAfn)}`} tone="income" />
    </section>
    <section className="mt-7 grid gap-6 lg:grid-cols-2">
      <div className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between gap-3"><div><h2 className="m-0 text-lg font-bold">صف اقدام‌ها</h2><p className="mb-0 mt-1 text-sm text-muted-foreground">پرونده‌هایی که پیگیری آن‌ها در اولویت است.</p></div><span className="rounded-full bg-secondary px-3 py-1 text-sm font-bold text-secondary-foreground">{summary.actionQueue.length}</span></div>
        {summary.actionQueue.length === 0 ? <EmptyState title="صف اقدام خالی است" description="در حال حاضر پرونده‌ای برای پیگیری فوری وجود ندارد." icon={<CircleCheck className="size-7" />} /> :
          <Table scrollLabel="پرونده‌های نیازمند اقدام">
            <TableHeader><TableRow><TableHead>موتر / مشتری</TableHead><TableHead>وضعیت</TableHead><TableHead>اقدام بعدی</TableHead><TableHead>تاریخ هدف</TableHead></TableRow></TableHeader>
            <TableBody>{summary.actionQueue.map((item) => <TableRow key={item.id} data-testid={`row-action-case-${item.id}`}>
              <TableCell><ButtonLink href={`${basePath}/cases/${item.id}`} variant="secondary" size="sm" className="font-semibold">{item.vehiclePlate}</ButtonLink><span className="mt-1 block text-xs text-muted-foreground">{item.customerName}</span></TableCell>
              <TableCell><StatusPill status={item.status} /></TableCell><TableCell>{item.nextAction || item.delayReason || "اقدام ثبت نشده"}</TableCell><TableCell>{formatDate(item.targetDate)}</TableCell>
            </TableRow>)}</TableBody>
          </Table>}
      </div>
      <div className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex items-center gap-3"><span className="flex size-10 items-center justify-center rounded-lg bg-secondary text-chart-2"><Clock3 className="size-5" /></span><div><h2 className="m-0 text-lg font-bold">فعالیت‌های اخیر</h2><p className="mb-0 mt-1 text-sm text-muted-foreground">آخرین تغییرات ثبت‌شده</p></div></div>
        {activity.isLoading ? <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-14 animate-pulse rounded-md bg-muted" />)}</div>
          : activity.isError ? <ErrorNotice message="فعالیت‌ها بارگذاری نشد." retry={() => void activity.refetch()} />
          : activity.data?.length ? <div className="space-y-3">{activity.data.map((entry: ClearanceActivity) => <ActivityItem key={entry.id} entry={entry} />)}</div>
          : <EmptyState title="هنوز فعالیتی ثبت نشده" description="با ایجاد یا بروزرسانی پرونده‌ها، تاریخچه اینجا نمایش داده می‌شود." icon={<ClipboardList className="size-7" />} />}
      </div>
    </section>
    <section className="mt-6 grid gap-4 sm:grid-cols-2">
      <ButtonLink href={`${basePath}/finance`} variant="secondary" className="flex h-auto items-center justify-between rounded-lg p-5 text-foreground"><span><span className="block font-bold">امور مالی</span><span className="mt-1 block text-sm text-muted-foreground">مجموع وصولی و مطالبات</span></span><Coins className="size-6 text-chart-2" /></ButtonLink>
      <ButtonLink href={`${basePath}/reports`} variant="secondary" className="flex h-auto items-center justify-between rounded-lg p-5 text-foreground"><span><span className="block font-bold">گزارش‌های دوره‌ای</span><span className="mt-1 block text-sm text-muted-foreground">خلاصه هفتگی و ماهانه</span></span><ArrowLeft className="size-5 text-chart-2" /></ButtonLink>
    </section>
  </div>;
}

function ActivityItem({ entry }: { entry: ClearanceActivity }) {
  return <div className="flex gap-3 border-b border-border pb-3 last:border-0 last:pb-0" data-testid={`activity-${entry.id}`}>
    <span className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-chart-2"><ClipboardList className="size-4" /></span>
    <div className="min-w-0 flex-1"><p className="m-0 text-sm font-semibold">{entry.action} <span dir="ltr">{entry.vehiclePlate}</span></p>{entry.note && <p className="mb-0 mt-1 text-xs text-muted-foreground">{entry.note}</p>}<p className="mb-0 mt-1 text-xs text-muted-foreground">{formatDate(entry.createdAt)}</p></div>
  </div>;
}
