import { useDeferredValue, useState } from "react";
import { useLocation } from "wouter";
import { getListClearanceCasesQueryKey, getGetClearanceDashboardQueryKey, useCreateClearanceCase, useListClearanceCases, type ClearanceStatus } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, ButtonLink } from "@workspace/gomrok-asaan/components/button";
import { useToast } from "@workspace/gomrok-asaan/components/toast";
import { Dialog } from "@workspace/gomrok-asaan/components/dialog";
import { Checkbox, Field, Input, Select } from "@workspace/gomrok-asaan/components/field";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@workspace/gomrok-asaan/components/table";
import { EmptyState } from "@workspace/gomrok-asaan/components/empty-state";
import CaseForm from "@/components/case-form";
import { ErrorNotice, LoadingBlock, PageHeading, StatusPill, formatDate, basePath, statusNames } from "@/lib/shared";
import { FileSearch, Plus, Search, Truck } from "lucide-react";

const statusOptions: (ClearanceStatus | "all")[] = ["all", "waiting_documents", "in_progress", "at_customs", "action_required", "cleared"];

export default function CasesPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<ClearanceStatus | "all">("all");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [, setLocation] = useLocation();
  const showToast = useToast();
  const deferredSearch = useDeferredValue(search);
  const listParams = { search: deferredSearch.trim() || undefined, status: status === "all" ? undefined : status, includeArchived };
  const cases = useListClearanceCases(listParams);
  const create = useCreateClearanceCase();
  const client = useQueryClient();
  const createCase = (data: Parameters<typeof create.mutate>[0]["data"]) => create.mutate({ data }, {
    onSuccess: (item) => {
      void client.invalidateQueries({ queryKey: getListClearanceCasesQueryKey() });
      void client.invalidateQueries({ queryKey: getGetClearanceDashboardQueryKey() });
      setCreateOpen(false);
      showToast("پرونده با موفقیت ثبت شد.", "success");
      setLocation(`/cases/${item.id}`);
    },
  });
  return <div>
    <PageHeading title="پرونده‌ها" description="جستجو، فیلتر و پیگیری تمام موترها و کانتینرهای ثبت‌شده." action={<Button onClick={() => setCreateOpen(true)} variant="primary" size="sm" data-testid="button-new-case"><Plus className="size-4" /> ثبت پرونده</Button>} />
    <section className="mb-5 grid gap-4 rounded-lg border border-border bg-card p-4 sm:grid-cols-3 sm:items-end">
      <Field id="case-search" label="جستجو" >
        <div className="relative"><Search className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pr-10" id="case-search" type="search" placeholder="پلیت، کد پیگیری، مشتری..." value={search} onChange={(event) => setSearch(event.target.value)} data-testid="input-case-search" /></div>
      </Field>
      <Field id="case-filter-status" label="فیلتر وضعیت">
        <Select id="case-filter-status" value={status} onChange={(event) => setStatus(event.target.value as ClearanceStatus | "all")} data-testid="select-case-filter-status">
          {statusOptions.map((option) => <option value={option} key={option}>{option === "all" ? "همه وضعیت‌ها" : statusNames[option]}</option>)}
        </Select>
      </Field>
      <label className="flex min-h-12 items-center gap-3 text-sm"><Checkbox checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} id="checkbox-include-archived" data-testid="checkbox-include-archived" /> نمایش بایگانی‌شده</label>
    </section>
    {cases.isLoading ? <LoadingBlock label="در حال دریافت پرونده‌ها" /> : cases.isError ? <ErrorNotice retry={() => void cases.refetch()} /> : !cases.data?.length ?
      <div className="rounded-lg border border-border bg-card"><EmptyState icon={<FileSearch className="size-8" />} title={search || status !== "all" ? "نتیجه‌ای پیدا نشد" : "هنوز پرونده‌ای ثبت نشده"} description={search || status !== "all" ? "عبارت جستجو یا فیلتر وضعیت را تغییر دهید." : "برای شروع، اولین پرونده ترخیص را ثبت کنید."} action={<Button onClick={() => setCreateOpen(true)} variant="primary" size="sm"><Plus className="size-4" /> پرونده جدید</Button>} /></div> :
      <div className="rounded-lg border border-border bg-card p-2 sm:p-4">
        <Table scrollLabel="فهرست پرونده‌ها">
          <TableHeader><TableRow><TableHead>موتر / مشتری</TableHead><TableHead>کد پیگیری</TableHead><TableHead>کانتینر / باربری</TableHead><TableHead>وضعیت</TableHead><TableHead>اقدام بعدی</TableHead><TableHead>تاریخ هدف</TableHead><TableHead>عملیات</TableHead></TableRow></TableHeader>
          <TableBody>{cases.data.map((item) => <TableRow key={item.id} data-testid={`row-case-${item.id}`}>
            <TableCell><span dir="ltr" className="block font-bold">{item.vehiclePlate}</span><span className="mt-1 block text-xs text-muted-foreground">{item.customerName}</span></TableCell>
            <TableCell><span dir="ltr" className="text-sm">{item.trackingCode}</span></TableCell>
            <TableCell><span dir="ltr" className="block">{item.containerNumber || "—"}</span><span className="mt-1 block text-xs text-muted-foreground">{item.carrierName || "—"}</span></TableCell>
            <TableCell><StatusPill status={item.status} /></TableCell><TableCell>{item.nextAction || item.delayReason || "—"}</TableCell><TableCell>{formatDate(item.targetDate)}</TableCell>
            <TableCell><ButtonLink href={`${basePath}/cases/${item.id}`} variant="secondary" size="sm" className="whitespace-nowrap" data-testid={`link-open-case-${item.id}`}><Truck className="size-4" /> گشودن</ButtonLink></TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </div>}
    <Dialog open={createOpen} onOpenChange={setCreateOpen} title="ثبت پرونده ترخیص" maxWidth={760}>
      <CaseForm mode="create" pending={create.isPending} onSubmit={(data) => createCase(data as Parameters<typeof create.mutate>[0]["data"])} />
      {create.isError && <p className="mt-3 text-sm text-destructive" role="alert">ثبت پرونده انجام نشد. لطفاً دوباره تلاش کنید.</p>}
    </Dialog>
  </div>;
}
