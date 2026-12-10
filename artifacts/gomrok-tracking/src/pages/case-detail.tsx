import { useState } from "react";
import { useLocation, useParams } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { getGetClearanceCaseQueryKey, getGetClearanceDashboardQueryKey, getListClearanceActivityQueryKey, getListClearanceCasesQueryKey, useArchiveClearanceCase, useGetClearanceCase, useListClearanceActivity, useUpdateClearanceCase, type ClearanceActivity, type ClearanceCaseUpdate } from "@workspace/api-client-react";
import { Button, ButtonLink } from "@workspace/gomrok-asaan/components/button";
import { Dialog } from "@workspace/gomrok-asaan/components/dialog";
import { MetricCard } from "@workspace/gomrok-asaan/components/card";
import { EmptyState } from "@workspace/gomrok-asaan/components/empty-state";
import { useToast } from "@workspace/gomrok-asaan/components/toast";
import CaseForm from "@/components/case-form";
import { ErrorNotice, LoadingBlock, PageHeading, StatusPill, formatAfn, formatDate, basePath, feeStatusNames } from "@/lib/shared";
import { Archive, ArrowRight, CalendarClock, ClipboardList, FileText, Pencil, UserRound } from "lucide-react";

export default function CaseDetailPage() {
  const params = useParams<{ caseId: string }>();
  const [, setLocation] = useLocation();
  const showToast = useToast();
  const caseId = params.caseId || "";
  const itemQuery = useGetClearanceCase(caseId, { query: { enabled: !!caseId, queryKey: getGetClearanceCaseQueryKey(caseId) } });
  const activityQuery = useListClearanceActivity({ limit: 50 });
  const update = useUpdateClearanceCase();
  const archive = useArchiveClearanceCase();
  const client = useQueryClient();
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [editing, setEditing] = useState(false);

  const refresh = () => {
    void client.invalidateQueries({ queryKey: getGetClearanceCaseQueryKey(caseId) });
    void client.invalidateQueries({ queryKey: getListClearanceCasesQueryKey() });
    void client.invalidateQueries({ queryKey: getGetClearanceDashboardQueryKey() });
    void client.invalidateQueries({ queryKey: getListClearanceActivityQueryKey() });
  };
  const onSave = (data: ClearanceCaseUpdate) => update.mutate({ caseId, data }, {
    onSuccess: () => { refresh(); setEditing(false); showToast("تغییرات پرونده ذخیره شد.", "success"); },
  });
  const onArchive = () => archive.mutate({ caseId }, {
    onSuccess: () => { refresh(); setArchiveOpen(false); showToast("پرونده به بایگانی منتقل شد.", "success"); setLocation("/cases"); },
  });

  if (itemQuery.isLoading) return <LoadingBlock label="در حال دریافت پرونده" />;
  if (itemQuery.isError || !itemQuery.data) return <ErrorNotice retry={() => void itemQuery.refetch()} message="پرونده پیدا نشد یا قابل دریافت نیست." />;
  const item = itemQuery.data;
  const activity = activityQuery.data?.filter((entry) => entry.caseId === item.id) ?? [];
  return <div>
    <PageHeading title="جزئیات پرونده" description={`کد پیگیری: ${item.trackingCode}`} action={<div className="flex flex-wrap gap-2">
      <Button variant="secondary" size="sm" onClick={() => setEditing(true)} data-testid="button-edit-case"><Pencil className="size-4" /> ویرایش</Button>
      {!item.archived && <Button variant="destructive" size="sm" onClick={() => setArchiveOpen(true)} data-testid="button-archive-case"><Archive className="size-4" /> بایگانی</Button>}
    </div>} />
    <section className="mb-6 rounded-lg border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div><div className="flex flex-wrap items-center gap-3"><h2 className="m-0 text-2xl font-bold" dir="ltr">{item.vehiclePlate}</h2><StatusPill status={item.status} /></div><p className="mb-0 mt-2 text-sm text-muted-foreground">شناسه پرونده: <bdi dir="ltr">{item.id}</bdi> · آخرین بروزرسانی {formatDate(item.updatedAt)}</p></div>
        <ButtonLink href={`${basePath}/track/${encodeURIComponent(item.trackingCode)}`} variant="secondary" size="sm" target="_blank" rel="noreferrer">صفحه عمومی مشتری</ButtonLink>
      </div>
    </section>
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <MetricCard label="هزینه خدمات" value={item.serviceFeeAfn === null ? "ثبت نشده" : formatAfn(item.serviceFeeAfn)} unit={item.serviceFeeAfn === null ? undefined : "افغانی"} note={item.status === "cleared" ? `وضعیت: ${feeStatusNames[item.feeStatus]}` : "قابل مطالبه پس از ترخیص"} tone="income" />
      <MetricCard label="تاریخ هدف" value={formatDate(item.targetDate)} note="زمان برنامه‌ریزی‌شده" />
      <MetricCard label="مسئول پیگیری" value={item.assignedTo || "تعیین نشده"} note="کارمند مسئول پرونده" />
      <MetricCard label="تاریخ ثبت" value={formatDate(item.createdAt)} note={item.clearedAt ? `ترخیص: ${formatDate(item.clearedAt)}` : "در انتظار تکمیل"} />
    </section>
    <section className="mt-6 grid gap-6 lg:grid-cols-2">
      <div className="space-y-6">
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="m-0 flex items-center gap-2 text-lg font-bold"><UserRound className="size-5 text-chart-2" /> مشخصات موتر و مشتری</h2>
          <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <Detail label="نام مشتری" value={item.customerName} /><Detail label="شماره تماس" value={item.customerPhone || "ثبت نشده"} dir="ltr" /><Detail label="شماره کانتینر" value={item.containerNumber || "ثبت نشده"} dir="ltr" /><Detail label="شرکت باربری" value={item.carrierName || "ثبت نشده"} />
          </dl>
        </div>
        <div className="rounded-lg border border-border bg-card p-5">
          <h2 className="m-0 flex items-center gap-2 text-lg font-bold"><FileText className="size-5 text-chart-2" /> اسناد، تأخیر و اقدام</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <InfoBlock title="اسناد ناقص" value={item.missingDocuments.length ? item.missingDocuments.join("، ") : "اسناد ناقصی ثبت نشده"} />
            <InfoBlock title="علت تأخیر" value={item.delayReason || "علت تأخیری ثبت نشده"} />
            <InfoBlock title="اقدام بعدی" value={item.nextAction || "اقدام بعدی ثبت نشده"} />
            <InfoBlock title="مسئول پیگیری" value={item.assignedTo || "تعیین نشده"} />
          </div>
        </div>
      </div>
      <div className="rounded-lg border border-border bg-card p-5">
        <h2 className="m-0 flex items-center gap-2 text-lg font-bold"><ClipboardList className="size-5 text-chart-2" /> تاریخچه فعالیت</h2>
        {activityQuery.isLoading ? <div className="mt-4 space-y-3">{[1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-md bg-muted" />)}</div>
          : activityQuery.isError ? <div className="mt-4"><ErrorNotice retry={() => void activityQuery.refetch()} message="تاریخچه بارگذاری نشد." /></div>
          : activity.length ? <div className="mt-4 space-y-4">{activity.map((event: ClearanceActivity) => <div key={event.id} className="relative border-r-2 border-chart-2 pb-4 pe-4 last:pb-0" data-testid={`case-activity-${event.id}`}><span className="absolute right-0 top-1 size-2 rounded-full bg-chart-2" /><p className="m-0 text-sm font-semibold">{event.action}</p>{event.note && <p className="mb-0 mt-1 text-sm text-muted-foreground">{event.note}</p>}<p className="mb-0 mt-1 text-xs text-muted-foreground">{formatDate(event.createdAt)}</p></div>)}</div>
          : <EmptyState title="فعالیتی ثبت نشده" description="تغییرات بعدی پرونده در اینجا ثبت خواهد شد." icon={<CalendarClock className="size-7" />} />}
      </div>
    </section>
    <div className="mt-6"><ButtonLink href={`${basePath}/cases`} variant="secondary" size="sm"><ArrowRight className="size-4" /> بازگشت به فهرست پرونده‌ها</ButtonLink></div>
    <Dialog open={editing} onOpenChange={setEditing} title="ویرایش پرونده" maxWidth={760}>
      <CaseForm initial={item} pending={update.isPending} onSubmit={(data) => onSave(data as ClearanceCaseUpdate)} />
      {update.isError && <p className="mt-3 text-sm text-destructive" role="alert">ذخیره تغییرات انجام نشد. دوباره تلاش کنید.</p>}
    </Dialog>
    <Dialog open={archiveOpen} onOpenChange={setArchiveOpen} title="بایگانی پرونده">
      <p>پرونده <bdi dir="ltr">{item.vehiclePlate}</bdi> از فهرست فعال خارج می‌شود، اما سابقه آن نگهداری خواهد شد.</p>
      {archive.isError && <p className="text-sm text-destructive" role="alert">بایگانی انجام نشد.</p>}
      <div className="mt-4 flex gap-3"><Button variant="destructive" onClick={onArchive} disabled={archive.isPending} data-testid="button-confirm-archive"><Archive className="size-4" /> {archive.isPending ? "در حال بایگانی..." : "تأیید بایگانی"}</Button><Button variant="secondary" onClick={() => setArchiveOpen(false)}>انصراف</Button></div>
    </Dialog>
  </div>;
}

function Detail({ label, value, dir }: { label: string; value: string; dir?: "ltr" }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mb-0 mt-1 font-medium" dir={dir}>{value}</dd></div>;
}

function InfoBlock({ title, value }: { title: string; value: string }) {
  return <div className="rounded-md bg-muted p-4"><p className="m-0 text-xs font-semibold text-muted-foreground">{title}</p><p className="mb-0 mt-2 text-sm leading-6">{value}</p></div>;
}
