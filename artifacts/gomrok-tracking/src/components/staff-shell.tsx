import { type ReactNode } from "react";
import { useLocation } from "wouter";
import { useClerk, useUser } from "@clerk/react";
import { Button, ButtonLink } from "@workspace/gomrok-asaan/components/button";
import { WorkspaceNavigation } from "@workspace/gomrok-asaan/components/navigation";
import { basePath, cn } from "@/lib/shared";
import { ArrowLeft, LogOut, ShieldCheck } from "lucide-react";

const links = [
  { href: "/dashboard", label: "پیشخوان" },
  { href: "/cases", label: "پرونده‌ها" },
  { href: "/finance", label: "امور مالی" },
  { href: "/reports", label: "گزارش‌ها" },
];

export default function StaffShell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { signOut } = useClerk();
  const { user } = useUser();
  const current = location.startsWith("/cases/") ? "/cases" : location;
  return (
    <div dir="rtl" className="min-h-[100dvh] bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-4">
            <ButtonLink href={`${basePath}/dashboard`} variant="secondary" className="flex h-auto items-center gap-3 border-0 bg-transparent p-0 text-foreground no-underline hover:bg-transparent">
              <span className="flex size-11 items-center justify-center rounded-lg bg-chart-2 text-primary-foreground">
                <ShieldCheck className="size-6" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-lg font-bold">گمرک‌یار</span>
                <span className="block text-xs text-muted-foreground">سامانه پیگیری ترخیص</span>
              </span>
            </ButtonLink>
            <div className="flex items-center gap-3">
              <span className="hidden text-sm text-muted-foreground md:inline">{user?.fullName || user?.primaryEmailAddress?.emailAddress}</span>
              <Button variant="secondary" size="sm" onClick={() => signOut({ redirectUrl: basePath || "/" })} data-testid="button-sign-out">
                <LogOut className="size-4" /> خروج
              </Button>
            </div>
          </div>
          <WorkspaceNavigation
            aria-label="بخش‌های کاری"
            items={links.map((item) => ({ ...item, href: `${basePath}${item.href}`, current: current === item.href }))}
          />
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <p className="m-0 text-sm text-muted-foreground">مدیریت شفاف پرونده‌های ترخیص و هزینه خدمات</p>
          <ButtonLink href={`${basePath}/cases`} variant="primary" size="sm" className={cn("shrink-0")}>
            <ArrowLeft className="size-4" /> پرونده تازه
          </ButtonLink>
        </div>
        {children}
      </main>
      <footer className="border-t border-border px-4 py-5 text-center text-xs text-muted-foreground">
        اطلاعات مالی پرونده تنها پس از ترخیص نهایی قابل پرداخت است.
      </footer>
    </div>
  );
}
