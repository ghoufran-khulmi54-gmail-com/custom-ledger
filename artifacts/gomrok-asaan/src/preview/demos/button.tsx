import { useState } from "react";
import { Plus, Download, Settings2 } from "lucide-react";
// Exercise the public component entry as well as preview-relative imports.
import { Button, ButtonLink } from "@workspace/gomrok-asaan/components/button";
import { Section } from "../parts";

export default function ButtonStory() {
  const [message, setMessage] = useState("یک دکمه را امتحان کنید؛ این صفحه چیزی در حساب‌ها ثبت نمی‌کند.");
  return <Section number="01" title="دکمه‌های واضح، کارهای مشخص" description="کار اصلی هر صفحه مشخص است؛ کارهای دیگر آرام‌تر دیده می‌شوند.">
    <div className="demo-row">
      <Button onClick={() => setMessage("دکمهٔ اصلی درست کار می‌کند؛ هیچ موتری ثبت نشد.")}><Plus size={18} aria-hidden="true"/>ثبت موتر جدید</Button>
      <Button variant="secondary" onClick={() => setMessage("این یک نمونهٔ دکمهٔ خروجی است؛ فایل مالی ساخته نشد.")}><Download size={17} aria-hidden="true"/>خروجی گزارش</Button>
      <Button variant="accent" onClick={() => setMessage("دکمهٔ تأکیدی انتخاب شد.")}>تسویهٔ شریک</Button>
    </div>
    <div className="demo-row demo-row-secondary">
      <Button size="sm" variant="secondary" onClick={() => setMessage("دکمهٔ کوچک هم برای لمس، حداقل ۴۶ پیکسل ارتفاع دارد.")}>ویرایش</Button>
      <Button size="icon" variant="secondary" aria-label="تنظیمات نمونه" onClick={() => setMessage("تنظیمات نمونه انتخاب شد.")}><Settings2 size={19} aria-hidden="true"/></Button>
      <Button variant="destructive" size="sm" onClick={() => setMessage("این دکمه فقط نمایشی است؛ هیچ رکوردی حذف نشد.")}>حذف نمونه</Button>
      <Button disabled>در انتظار دسترسی</Button>
      <ButtonLink size="sm" href="#page=brand-colors">دیدن رنگ‌ها</ButtonLink>
    </div>
    <p className="ga-hint demo-feedback" role="status" aria-live="polite">{message}</p>
  </Section>;
}
