import { useParams } from "wouter";
import { useGetPublicTracking, getGetPublicTrackingQueryKey } from "@workspace/api-client-react";
import { Button, ButtonLink } from "@workspace/gomrok-asaan/components/button";
import { EmptyState } from "@workspace/gomrok-asaan/components/empty-state";
import { MetricCard } from "@workspace/gomrok-asaan/components/card";
import { StatusPill, LoadingBlock, formatDate, basePath } from "@/lib/shared";
import { FileCheck2, FileWarning, LockKeyhole, ShieldCheck, Truck } from "lucide-react";

export default function PublicTrackingPage() {
  const { trackingCode = "" } = useParams<{ trackingCode: string }>();
  const tracking = useGetPublicTracking(trackingCode, { query: { enabled: !!trackingCode, queryKey: getGetPublicTrackingQueryKey(trackingCode) } });
  return <div dir="rtl" className="min-h-[100dvh] bg-background text-foreground">
    <header className="border-b border-border bg-card"><div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6"><div className="flex items-center gap-3"><span className="flex size-10 items-center justify-center rounded-lg bg-chart-2 text-primary-foreground"><ShieldCheck className="size-5" /></span><span><strong className="block">گمرک‌یار</strong><span className="text-xs text-muted-foreground">پیگیری عمومی پرونده</span></span></div><ButtonLink href={`${basePath}/`} variant="secondary" size="sm">صفحه اصلی</ButtonLink></div></header>
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6"><h1 className="m-0 text-2xl font-bold sm:text-3xl">وضعیت پرونده شما</h1><p className="mb-0 mt-2 text-sm text-muted-foreground">این صفحه فقط اطلاعات عمومی مربوط به ترخیص را نشان می‌دهد.</p></div>
      {tracking.isLoading ? <LoadingBlock label="در حال دریافت وضعیت عمومی" /> : tracking.isError || !tracking.data ? <div className="rounded-lg border border-border bg-card"><EmptyState title="پرونده پیدا نشد" description="کد پیگیری را بررسی کنید یا برای دریافت کمک با شرکت باربری خود تماس بگیرید." icon={<FileWarning className="size-8" />} action={<Button variant="secondary" size="sm" onClick={() => void tracking.refetch()} data-testid="button-retry-public-tracking">تلاش دوباره</Button>} /></div> : <>
        <section className="rounded-lg border border-border bg-card p-5 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div><p className="m-0 text-sm text-muted-foreground">کد پیگیری</p><h2 className="mb-0 mt-2 text-xl font-bold" dir="ltr">{trackingCode}</h2></div>
            <StatusPill status={tracking.data.status} />
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <MetricCard label="شماره پلیت" value={<bdi dir="ltr">{tracking.data.vehiclePlate}</bdi>} note="شناسه موتر" />
            <MetricCard label="شماره کانتینر" value={<bdi dir="ltr">{tracking.data.containerNumber || "ثبت نشده"}</bdi>} note="معلومات انتقال" />
          </div>
          <div className="mt-6 rounded-lg bg-muted p-5">
            <h3 className="m-0 flex items-center gap-2 text-base font-bold"><FileCheck2 className="size-5 text-chart-2" /> اقدام بعدی</h3>
            <p className="mb-0 mt-3 leading-7">{tracking.data.nextAction || "در حال حاضر اقدام جدیدی برای شما ثبت نشده است."}</p>
          </div>
          <div className="mt-5">
            <h3 className="m-0 flex items-center gap-2 text-base font-bold"><FileWarning className="size-5 text-chart-2" /> اسناد موردنیاز</h3>
            {tracking.data.missingDocuments.length ? <ul className="mt-3 space-y-2 pe-5">{tracking.data.missingDocuments.map((document, index) => <li key={`${document}-${index}`}>{document}</li>)}</ul> : <p className="mb-0 mt-3 text-sm text-muted-foreground">سند ناقص ثبت نشده است.</p>}
          </div>
          <p className="mb-0 mt-6 border-t border-border pt-4 text-xs text-muted-foreground">آخرین بروزرسانی: {formatDate(tracking.data.lastUpdatedAt)}</p>
        </section>
        <div className="mt-4 flex items-start gap-3 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground"><LockKeyhole className="mt-0.5 size-5 shrink-0 text-chart-2" /><p className="m-0 leading-6">برای حفظ حریم خصوصی، اطلاعات تماس مشتری، هزینه خدمات و وضعیت مالی در صفحه عمومی نمایش داده نمی‌شود.</p></div>
      </>}
      <p className="mt-8 flex items-center justify-center gap-2 text-xs text-muted-foreground"><Truck className="size-4" /> سامانه پیگیری ترخیص گمرک‌یار</p>
    </main>
  </div>;
}
