import { useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { useHealthCheck } from "@workspace/api-client-react";
import { Button, ButtonLink } from "@workspace/gomrok-asaan/components/button";
import { Field, Input } from "@workspace/gomrok-asaan/components/field";
import { MetricCard } from "@workspace/gomrok-asaan/components/card";
import { basePath } from "@/lib/shared";
import { ArrowLeft, Check, ClipboardCheck, FileSearch, LockKeyhole, ShieldCheck, Truck } from "lucide-react";

export default function LandingPage() {
  const [tracking, setTracking] = useState("");
  const [, setLocation] = useLocation();
  const health = useHealthCheck();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = tracking.trim();
    if (code) setLocation(`/track/${encodeURIComponent(code)}`);
  };
  return <div dir="rtl" className="min-h-[100dvh] bg-background text-foreground">
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-lg bg-chart-2 text-primary-foreground"><ShieldCheck className="size-6" /></span>
          <span><span className="block text-lg font-bold">گمرک‌یار</span><span className="block text-xs text-muted-foreground">پیگیری آسان ترخیص</span></span>
        </div>
        <ButtonLink href={`${basePath}/sign-in`} size="sm" variant="secondary">ورود کارکنان</ButtonLink>
      </div>
    </header>
    <main>
      <section className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-2 lg:px-8 lg:py-24">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-1 text-sm font-medium text-secondary-foreground"><span className="size-2 rounded-full bg-chart-2" /> سامانه ویژه شرکت‌های ترخیص و باربری</span>
          <h1 className="mt-5 max-w-2xl text-4xl font-extrabold leading-tight sm:text-5xl">هر پرونده ترخیص، <span className="text-chart-2">روشن و قابل پیگیری</span></h1>
          <p className="mt-5 max-w-xl text-lg leading-8 text-muted-foreground">وضعیت موترها و کانتینرها، اسناد ناقص، علت تأخیر و اقدام بعدی را در یک جای امن مدیریت کنید. هزینه خدمات فقط پس از ترخیص محاسبه می‌شود.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <ButtonLink href={`${basePath}/sign-in`} variant="primary"><ArrowLeft className="size-4" /> ورود به پنل کاری</ButtonLink>
            <ButtonLink href="#track" variant="secondary">پیگیری پرونده</ButtonLink>
          </div>
          <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
            {["نمایش شفاف وضعیت", "حفظ حریم خصوصی مشتری", "هزینه پس از ترخیص"].map((point) => <span key={point} className="flex items-center gap-2"><Check className="size-4 text-chart-2" />{point}</span>)}
          </div>
        </div>
        <div className="relative">
          <div className="absolute -inset-4 -z-10 rounded-2xl bg-secondary" />
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div><p className="m-0 text-sm text-muted-foreground">نمای کلی پرونده‌ها</p><h2 className="mb-0 mt-2 text-2xl font-bold">مسیر ترخیص، مرحله به مرحله</h2></div>
              <span className="rounded-lg bg-chart-2 p-3 text-primary-foreground"><Truck className="size-6" /></span>
            </div>
            <div className="mt-7 space-y-4">
              {[["۰۱", "ثبت پرونده", "موتر، کانتینر و اطلاعات مشتری"], ["۰۲", "تکمیل اسناد و گمرک", "نقص اسناد و علت توقف مشخص است"], ["۰۳", "ترخیص و تسویه", "هزینه فقط پس از ترخیص ثبت می‌شود"]].map((step, index) => <div key={step[0]} className="flex gap-4 rounded-lg bg-muted p-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-card text-sm font-bold text-chart-2">{step[0]}</span>
                <div><p className="m-0 font-bold">{step[1]}</p><p className="mb-0 mt-1 text-sm text-muted-foreground">{step[2]}</p></div>
                {index === 2 && <ClipboardCheck className="ms-auto size-5 text-chart-2" />}
              </div>)}
            </div>
            <div className="mt-5 flex items-center gap-3 rounded-lg border border-border p-4"><LockKeyhole className="size-5 text-chart-2" /><p className="m-0 text-sm text-muted-foreground">صفحه عمومی تنها وضعیت پرونده را نشان می‌دهد و اطلاعات تماس و مالی پنهان است.</p></div>
          </div>
        </div>
      </section>
      <section id="track" className="border-y border-border bg-card py-10">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div><div className="flex size-11 items-center justify-center rounded-lg bg-secondary text-chart-2"><FileSearch className="size-6" /></div><h2 className="mb-0 mt-4 text-2xl font-bold">پیگیری عمومی پرونده</h2><p className="mb-0 mt-2 text-sm leading-6 text-muted-foreground">کد پیگیری خود را وارد کنید تا آخرین وضعیت، اسناد موردنیاز و اقدام بعدی را ببینید.</p></div>
          <form onSubmit={submit} className="flex flex-col items-end gap-3 sm:flex-row">
            <Field id="tracking-code" label="کد پیگیری" hint="کد را از شرکت باربری یا ترخیص دریافت کنید.">
              <Input id="tracking-code" value={tracking} onChange={(event) => setTracking(event.target.value)} placeholder="مثلاً GK-20841" dir="ltr" required data-testid="input-tracking-code" />
            </Field>
            <Button type="submit" variant="primary" className="w-full sm:mb-5 sm:w-auto" disabled={!tracking.trim()} data-testid="button-track-case"><FileSearch className="size-4" /> بررسی وضعیت</Button>
          </form>
        </div>
      </section>
      <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="mb-7 text-center"><h2 className="m-0 text-2xl font-bold">ساخته‌شده برای جریان واقعی کار شما</h2><p className="mb-0 mt-2 text-sm text-muted-foreground">معلومات کلیدی در دسترس کارمندان، با نمای محدود و امن برای مشتریان.</p></div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <MetricCard label="مدیریت منظم" value={<ClipboardCheck className="size-7 text-chart-2" />} note="گم‌شدن جزئیات پرونده را کاهش دهید." />
          <MetricCard label="علت تأخیر" value={<FileSearch className="size-7 text-chart-2" />} note="موانع و اقدام بعدی همیشه روشن است." />
          <MetricCard label="حساب شفاف" value={<ShieldCheck className="size-7 text-chart-2" />} note="هزینه خدمات فقط برای پرونده ترخیص‌شده." />
        </div>
      </section>
      <div className="border-t border-border px-4 py-5 text-center text-xs text-muted-foreground">
        {health.isError ? "سامانه آماده نمایش است؛ اتصال خدمات در حال بررسی است." : "گمرک‌یار · سامانه مدیریت و پیگیری ترخیص"}
      </div>
    </main>
  </div>;
}
