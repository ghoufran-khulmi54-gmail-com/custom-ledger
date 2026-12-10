import { useState } from "react";
import { Dialog } from "@workspace/gomrok-asaan/components/dialog";
import { Button } from "../../components/ui/button";
import { Field, Input, Textarea } from "../../components/ui/field";
import { Section } from "../parts";

export default function DialogStory() {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("پنجره بسته است. با دکمه آن را باز کنید.");
  function close(reason: string) { setOpen(false); setMessage(reason); }
  return <Section number="06" title="پنجره‌های ثبت و ویرایش" description="عنوان روشن، دکمهٔ بستن، متن قابل پیمایش و دکمه‌های پایین همیشه در دسترس.">
    <div className="demo-row">
      <Button onClick={() => setOpen(true)}>باز کردن پنجرهٔ نمونه</Button>
    </div>
    <p className="ga-hint demo-feedback" role="status" aria-live="polite">{message}</p>
    <Dialog open={open} onOpenChange={next => { if (!next) close("پنجره بسته شد؛ تمرکز به دکمهٔ باز کردن برگشت."); }}
      title="ثبت موتر نمونه"
      footer={<>
        <Button variant="secondary" onClick={() => close("لغو شد؛ چیزی ذخیره نشد.")}>لغو</Button>
        <Button onClick={() => close("فرم نمونه بررسی شد؛ هیچ موتری ثبت نشد.")}>ذخیرهٔ نمونه</Button>
      </>}>
      <div className="demo-form-grid">
        <Field id="dlg-plate" label="شماره پلاک"><Input id="dlg-plate" placeholder="مثلاً ۱۲۳۴۵ کابل"/></Field>
        <Field id="dlg-customer" label="اسم مشتری"><Input id="dlg-customer"/></Field>
      </div>
      {Array.from({length: 6}, (_, i) =>
        <p key={i} className="ga-hint">بخش {i + 1}: این متن نمونه است تا پیمایش جداگانهٔ بدنهٔ پنجره در صفحه‌های کوتاه دیده شود.</p>)}
      <Field id="dlg-notes" label="یادداشت"><Textarea id="dlg-notes"/></Field>
    </Dialog>
  </Section>;
}
