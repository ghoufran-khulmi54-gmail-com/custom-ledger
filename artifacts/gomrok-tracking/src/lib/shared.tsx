import type { ClearanceCase, ClearanceStatus, FeeStatus } from "@workspace/api-client-react";
import { cn as packageCn } from "@workspace/gomrok-asaan/lib/utils";
import { StageBadge } from "@workspace/gomrok-asaan/components/badge";
import { Button } from "@workspace/gomrok-asaan/components/button";

export const cn = packageCn;
export const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export const statusNames: Record<ClearanceStatus, string> = {
  waiting_documents: "در انتظار اسناد",
  in_progress: "در جریان",
  at_customs: "در گمرک",
  action_required: "نیازمند اقدام",
  cleared: "ترخیص‌شده",
};

export const feeStatusNames: Record<FeeStatus, string> = {
  not_billable: "غیرقابل پرداخت",
  due: "پرداخت‌نشده",
  paid: "پرداخت‌شده",
  waived: "معاف‌شده",
};

export const statusFlow: ClearanceStatus[] = ["waiting_documents", "in_progress", "at_customs", "action_required", "cleared"];

export function formatAfn(value?: number | null) {
  return new Intl.NumberFormat("fa-AF").format(value ?? 0);
}

export function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("fa-AF", { dateStyle: "medium" }).format(date);
}

export function statusStage(status: ClearanceStatus): "pre-entry" | "border" | "customs" | "clearance" | "remittance" {
  if (status === "waiting_documents") return "pre-entry";
  if (status === "in_progress") return "border";
  if (status === "cleared") return "clearance";
  return "customs";
}

export function StatusPill({ status }: { status: ClearanceStatus }) {
  return <StageBadge stage={statusStage(status)} data-testid={`status-${status}`}>{statusNames[status]}</StageBadge>;
}

export function LoadingBlock({ label = "در حال بارگذاری اطلاعات" }: { label?: string }) {
  return <div className="space-y-4" aria-label={label} role="status">
    <div className="h-8 w-1/3 animate-pulse rounded-md bg-muted" />
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[1, 2, 3, 4].map((item) => <div key={item} className="h-28 animate-pulse rounded-lg bg-muted" />)}</div>
    <div className="h-64 animate-pulse rounded-lg bg-muted" />
  </div>;
}

export function ErrorNotice({ retry, message = "بارگذاری اطلاعات انجام نشد." }: { retry: () => void; message?: string }) {
  return <div className="rounded-lg border border-destructive bg-card p-6 text-center" role="alert">
    <h2 className="m-0 text-lg font-bold">{message}</h2>
    <p className="mt-2 text-sm text-muted-foreground">اتصال را بررسی کنید و دوباره تلاش نمایید.</p>
    <Button className="mt-4" variant="secondary" size="sm" onClick={retry} data-testid="button-retry">تلاش دوباره</Button>
  </div>;
}

export function PageHeading({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
    <div><h1 className="m-0 text-2xl font-bold sm:text-3xl">{title}</h1><p className="mb-0 mt-2 text-sm text-muted-foreground">{description}</p></div>
    {action}
  </div>;
}

export function CaseIdentity({ item }: { item: ClearanceCase }) {
  return <div>
    <span className="block font-bold" dir="ltr">{item.vehiclePlate}</span>
    <span className="mt-1 block text-xs text-muted-foreground">{item.customerName}</span>
  </div>;
}
