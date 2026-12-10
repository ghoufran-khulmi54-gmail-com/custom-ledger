import { MetricCard } from "../../components/ui/card";
import { Section } from "../parts";

export default function CardStory() {
  return <Section number="03" title="حساب‌های مهم، در یک نگاه" description="عنوان، مبلغ و واحد جدا هستند. تمام عددهای این صفحه صرفاً نمونه‌اند.">
    <div className="metric-demo-grid">
      <MetricCard label="جمع روزانه" value="12,500" unit="افغانی" note="مبلغ نمونهٔ دریافتی" tone="income"/>
      <MetricCard label="مصرف روزانه" value="3,200" unit="افغانی" note="مبلغ نمونهٔ پرداختی" tone="expense"/>
      <MetricCard label="ماندهٔ روز" value="9,300" unit="افغانی" note="نمایش نمونه؛ نه اطلاعات واقعی"/>
    </div>
  </Section>;
}
