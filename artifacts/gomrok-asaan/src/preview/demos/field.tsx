import { useState, type FormEvent } from "react";
import { Field, Input, Select, Textarea, Checkbox } from "../../components/ui/field";
import { Button } from "../../components/ui/button";
import { Section } from "../parts";

export default function FieldStory() {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("border");
  const [checked, setChecked] = useState(false);
  const [message, setMessage] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("فرم نمونه بررسی شد؛ هیچ تراکنشی در دفتر حساب ثبت نشد.");
  }
  return <Section number="02" title="فرم‌هایی که راهنمایی می‌کنند" description="نام هر خانه همیشه دیده می‌شود. اندازهٔ نوشته در موبایل کوچک نمی‌شود.">
    <form onSubmit={submit} className="demo-form">
      <div className="demo-form-grid">
        <Field id="sample-title" label="شرح مصرف" hint="مثلاً کرایهٔ حمل اسناد؛ این فرم فقط نمونه است.">
          <Input id="sample-title" placeholder="شرح کوتاه بنویسید" value={name} onChange={e => setName(e.target.value)} aria-describedby="sample-title-hint" required/>
        </Field>
        <Field id="sample-kind" label="نوع مصرف">
          <Select id="sample-kind" value={kind} onChange={e => setKind(e.target.value)}>
            <option value="border">مصرف سرحدی</option><option value="daily">مصرف روزانه</option>
          </Select>
        </Field>
      </div>
      <label className="ga-check-label"><Checkbox checked={checked} onChange={e => setChecked(e.target.checked)}/>توضیحات بیشتر را نشان بده</label>
      {checked && <Field id="sample-notes" label="یادداشت"><Textarea id="sample-notes" placeholder="یادداشت دلخواه…"/></Field>}
      <div className="form-bottom"><p className="ga-hint">فقط برای امتحان دیزاین؛ بدون اتصال به حساب‌ها</p><Button type="submit">بررسی نمونه</Button></div>
      {message && <p className="demo-feedback ga-hint" role="status">{message}</p>}
    </form>
  </Section>;
}

export function FieldStates() {
  return <Section title="حالت‌های خانه‌های فرم">
    <div className="demo-form-grid">
      <Field id="invalid-amount" label="مبلغ مصرف" error="مبلغ باید صفر یا بیشتر باشد.">
        <Input id="invalid-amount" type="number" min="0" defaultValue="-1" inputMode="decimal" aria-invalid="true" aria-describedby="invalid-amount-error"/>
      </Field>
      <Field id="disabled-field" label="خانهٔ غیرفعال"><Input id="disabled-field" disabled value="دسترسی ویرایش ندارید" readOnly/></Field>
      <Field id="readonly-field" label="فقط خواندنی"><Input id="readonly-field" readOnly value="AFN"/></Field>
      <Field id="search-field" label="جستجو"><Input id="search-field" type="search" placeholder="پلاک یا نام مشتری…"/></Field>
    </div>
  </Section>;
}
