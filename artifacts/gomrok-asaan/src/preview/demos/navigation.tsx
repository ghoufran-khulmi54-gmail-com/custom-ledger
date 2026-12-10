import { useState } from "react";
import { WorkspaceNavigation } from "@workspace/gomrok-asaan/components/navigation";
import { Section } from "../parts";

const VIEWS = [
  ["dashboard", "داشبورد موترها"], ["remittances", "حواله‌ها"], ["partners", "حساب غفران و سهم شرکا"],
  ["saraf", "دفتر جان محمد صراف"], ["customers", "حساب مشتریان"], ["daily", "دفتر روزانه"],
  ["history", "تاریخچه تغییرات"], ["guide", "راهنمای استفاده"],
] as const;

export default function NavigationStory() {
  const [view, setView] = useState<string>("dashboard");
  const label = VIEWS.find(([id]) => id === view)?.[1];
  return <Section number="07" title="رفتن میان بخش‌های برنامه" description="هر هشت بخش همیشه در دسترس است؛ بخش فعلی با رنگ و برای صفحه‌خوان مشخص می‌شود. در موبایل، فهرست به پهلو کشیده می‌شود.">
    <div onClick={event => {
      const link = (event.target as HTMLElement).closest("a");
      if (!link) return;
      event.preventDefault();
      setView(new URL(link.href).searchParams.get("demo-view") || "dashboard");
    }}>
      <WorkspaceNavigation label="بخش‌های برنامه (نمونه)" items={VIEWS.map(([id, text]) => ({href: `?demo-view=${id}`, label: text, current: id === view}))}/>
    </div>
    <p className="ga-hint demo-feedback" role="status" aria-live="polite">بخش انتخاب‌شده: {label}. این نمونه به صفحه‌های واقعی برنامه نمی‌رود.</p>
  </Section>;
}
