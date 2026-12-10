import { useState, type FormEvent } from "react";
import type { ClearanceCase, ClearanceCaseInput, ClearanceCaseUpdate, ClearanceStatus, FeeStatus } from "@workspace/api-client-react";
import { Button } from "@workspace/gomrok-asaan/components/button";
import { Field, Input, Select, Textarea } from "@workspace/gomrok-asaan/components/field";
import { statusFlow, statusNames } from "@/lib/shared";
import { Save } from "lucide-react";

type FormPayload = ClearanceCaseInput | ClearanceCaseUpdate;

export default function CaseForm({ initial, onSubmit, pending, mode = "edit" }: {
  initial?: ClearanceCase;
  onSubmit: (payload: FormPayload) => void;
  pending?: boolean;
  mode?: "create" | "edit";
}) {
  const [values, setValues] = useState({
    vehiclePlate: initial?.vehiclePlate ?? "",
    containerNumber: initial?.containerNumber ?? "",
    customerName: initial?.customerName ?? "",
    customerPhone: initial?.customerPhone ?? "",
    carrierName: initial?.carrierName ?? "",
    status: initial?.status ?? "waiting_documents" as ClearanceStatus,
    delayReason: initial?.delayReason ?? "",
    missingDocuments: initial?.missingDocuments.join("، ") ?? "",
    nextAction: initial?.nextAction ?? "",
    assignedTo: initial?.assignedTo ?? "",
    targetDate: initial?.targetDate?.slice(0, 10) ?? "",
    serviceFeeAfn: initial?.serviceFeeAfn?.toString() ?? "",
    feeStatus: initial?.feeStatus ?? "not_billable" as FeeStatus,
  });
  const set = (name: keyof typeof values, value: string) => setValues((old) => {
    const next = { ...old, [name]: value } as typeof values;
    if (name === "status" && value === "cleared" && old.feeStatus === "not_billable") next.feeStatus = "due";
    return next;
  });
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const documents = values.missingDocuments.split(/[,،\n]/).map((document) => document.trim()).filter(Boolean);
    const payload = {
      vehiclePlate: values.vehiclePlate.trim(),
      containerNumber: values.containerNumber.trim() || null,
      customerName: values.customerName.trim(),
      customerPhone: values.customerPhone.trim() || null,
      carrierName: values.carrierName.trim() || null,
      status: values.status,
      delayReason: values.delayReason.trim() || null,
      missingDocuments: documents,
      nextAction: values.nextAction.trim() || null,
      assignedTo: values.assignedTo.trim() || null,
      targetDate: values.targetDate || null,
      serviceFeeAfn: values.serviceFeeAfn === "" ? null : Number(values.serviceFeeAfn),
      ...(initial && values.status === "cleared" ? { feeStatus: values.feeStatus } : {}),
    };
    onSubmit(payload);
  };

  return <form className="space-y-5" onSubmit={handleSubmit}>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="case-plate" label="شماره پلیت موتر">
        <Input id="case-plate" value={values.vehiclePlate} onChange={(event) => set("vehiclePlate", event.target.value)} required maxLength={40} dir="ltr" data-testid="input-case-plate" />
      </Field>
      <Field id="case-container" label="شماره کانتینر">
        <Input id="case-container" value={values.containerNumber} onChange={(event) => set("containerNumber", event.target.value)} maxLength={40} dir="ltr" data-testid="input-case-container" />
      </Field>
      <Field id="case-customer" label="نام مشتری">
        <Input id="case-customer" value={values.customerName} onChange={(event) => set("customerName", event.target.value)} required maxLength={140} data-testid="input-case-customer" />
      </Field>
      <Field id="case-phone" label="شماره تماس مشتری">
        <Input id="case-phone" type="tel" value={values.customerPhone} onChange={(event) => set("customerPhone", event.target.value)} maxLength={40} dir="ltr" data-testid="input-case-phone" />
      </Field>
      <Field id="case-carrier" label="شرکت باربری">
        <Input id="case-carrier" value={values.carrierName} onChange={(event) => set("carrierName", event.target.value)} maxLength={140} data-testid="input-case-carrier" />
      </Field>
      <Field id="case-status" label="وضعیت پرونده">
        <Select id="case-status" value={values.status} onChange={(event) => set("status", event.target.value)} data-testid="select-case-status">
          {statusFlow.map((status) => <option key={status} value={status}>{statusNames[status]}</option>)}
        </Select>
      </Field>
      <Field id="case-assignee" label="مسئول پیگیری">
        <Input id="case-assignee" value={values.assignedTo} onChange={(event) => set("assignedTo", event.target.value)} maxLength={140} data-testid="input-case-assignee" />
      </Field>
      <Field id="case-target-date" label="تاریخ هدف">
        <Input id="case-target-date" type="date" value={values.targetDate} onChange={(event) => set("targetDate", event.target.value)} data-testid="input-case-target-date" />
      </Field>
      <Field id="case-fee" label="هزینه خدمات (افغانی)" hint="هزینه تنها بعد از تکمیل ترخیص قابل مطالبه است.">
        <Input id="case-fee" type="number" min="0" step="1" inputMode="numeric" value={values.serviceFeeAfn} onChange={(event) => set("serviceFeeAfn", event.target.value)} data-testid="input-case-fee" />
      </Field>
      {initial && values.status === "cleared" && <Field id="case-fee-status" label="وضعیت پرداخت هزینه">
        <Select id="case-fee-status" value={values.feeStatus} onChange={(event) => set("feeStatus", event.target.value)} data-testid="select-case-fee-status">
          <option value="due">پرداخت‌نشده</option><option value="paid">پرداخت‌شده</option><option value="waived">معاف‌شده</option>
        </Select>
      </Field>}
      <div className="sm:col-span-2"><Field id="case-missing-docs" label="اسناد ناقص" hint="نام اسناد را با ویرگول از هم جدا کنید.">
        <Textarea id="case-missing-docs" rows={2} value={values.missingDocuments} onChange={(event) => set("missingDocuments", event.target.value)} data-testid="input-case-missing-docs" />
      </Field></div>
      <Field id="case-delay" label="علت تأخیر">
        <Textarea id="case-delay" rows={2} value={values.delayReason} onChange={(event) => set("delayReason", event.target.value)} maxLength={400} data-testid="input-case-delay" />
      </Field>
      <Field id="case-next-action" label="اقدام بعدی">
        <Textarea id="case-next-action" rows={2} value={values.nextAction} onChange={(event) => set("nextAction", event.target.value)} maxLength={400} data-testid="input-case-next-action" />
      </Field>
    </div>
    <Button type="submit" variant="primary" disabled={pending} data-testid="button-save-case"><Save className="size-4" />{pending ? "در حال ذخیره..." : mode === "create" ? "ثبت پرونده" : "ذخیره تغییرات"}</Button>
    {values.status !== "cleared" && <p className="m-0 text-xs text-muted-foreground">وضعیت مالی تا زمان ترخیص نهایی، غیرقابل مطالبه باقی می‌ماند.</p>}
  </form>;
}
