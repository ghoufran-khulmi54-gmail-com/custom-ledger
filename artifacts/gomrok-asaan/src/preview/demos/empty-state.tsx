import { useState } from "react";
import { FileText, SearchX } from "lucide-react";
import { EmptyState } from "@workspace/gomrok-asaan/components/empty-state";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/field";
import { Section } from "../parts";

const SAMPLE = ["۴۲۸۷۹ کابل", "۱۸۲۲۰ هرات"];

export default function EmptyStateStory() {
  const [query, setQuery] = useState("بدون نتیجه");
  const [message, setMessage] = useState("");
  const matches = SAMPLE.filter(item => item.includes(query.trim()));
  return <Section number="09" title="وقتی هنوز چیزی نیست" description="بگویید چرا خالی است و قدم بعدی چیست. رکورد ساختگی نسازید.">
    <div className="demo-empty-grid">
      <EmptyState icon={<FileText size={64} strokeWidth={1.5}/>} title="هیچ موتری ثبت نشده است"
        description="برای شروع، یک موتر جدید ثبت کنید یا فایل اکسل را وارد کنید."
        action={<Button onClick={() => setMessage("فرم ثبت باز می‌شد؛ در این نمونه چیزی ثبت نشد.")}>ثبت اولین موتر</Button>}/>
      <div>
        <Input aria-label="جستجوی نمونه" value={query} onChange={e => setQuery(e.target.value)}/>
        {matches.length
          ? <ul className="ga-hint">{matches.map(m => <li key={m}>{m}</li>)}</ul>
          : <EmptyState icon={<SearchX size={64} strokeWidth={1.5}/>} title="نتیجه‌ای پیدا نشد"
              description="عبارت دیگری بنویسید یا جستجو را پاک کنید."
              action={<Button variant="secondary" onClick={() => setQuery("")}>پاک کردن جستجو</Button>}/>}
      </div>
    </div>
    <p className="ga-hint demo-feedback" role="status" aria-live="polite">{message}</p>
  </Section>;
}
