import { ToastProvider, useToast } from "@workspace/gomrok-asaan/components/toast";
import { Button } from "../../components/ui/button";
import { Section } from "../parts";

function Triggers() {
  const showToast = useToast();
  return <div className="demo-row">
    <Button variant="secondary" onClick={() => showToast("در حافظهٔ همین دستگاه ذخیره شد؛ هنوز با سرور همگام نشده است.")}>پیام اطلاع</Button>
    <Button onClick={() => showToast("همگام‌سازی نمونه کامل شد.", "success")}>پیام موفقیت</Button>
    <Button variant="destructive" onClick={() => showToast("برای این عملیات دسترسی کافی ندارید؛ با مدیر تماس بگیرید.", "error")}>پیام خطا</Button>
  </div>;
}

export default function ToastStory() {
  return <Section number="08" title="پیام‌های کوتاه پس از هر کار" description="پیام فقط پس از کار شما نشان داده می‌شود و پس از چهار ثانیه خودش بسته می‌شود. ذخیرهٔ محلی را موفقیت سرور نشان ندهید.">
    <ToastProvider><Triggers/></ToastProvider>
  </Section>;
}
