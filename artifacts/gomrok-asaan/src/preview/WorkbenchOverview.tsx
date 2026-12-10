import { useState, type FormEvent } from "react";
import { Plus, Truck, Wallet, Handshake, MapPin, ArrowLeft, ShieldCheck, Search, ReceiptText } from "lucide-react";
import { Button, ButtonLink } from "../components/ui/button";
import { MetricCard } from "../components/ui/card";
import { Field, Input, Select } from "../components/ui/field";
import { StageBadge, SyncBadge, STAGES } from "../components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCaption } from "../components/ui/table";
import { Section } from "./parts";

// Synthetic preview-only records. Never import the application's financial state.
const rows = [
  {id:"AF-1024",customer:"مشتری نمونهٔ اول",stage:"border",income:"12,500",expense:"3,200"},
  {id:"AF-1025",customer:"مشتری نمونهٔ دوم",stage:"customs",income:"8,000",expense:"1,600"},
  {id:"AF-1026",customer:"مشتری نمونهٔ سوم",stage:"clearance",income:"6,400",expense:"1,200"},
] as const;
const shortcuts = [
  {title:"جمع و خرچ",description:"ثبت دریافت و پرداخت",page:"fields",Icon:Wallet},
  {title:"موتر و کانتینر",description:"دیدن جدول و مراحل",page:"tables",Icon:Truck},
  {title:"حساب شرکا",description:"دیدن کارت‌های حساب",page:"cards",Icon:Handshake},
  {title:"مصرف سرحدی",description:"امتحان فرم مصرف",page:"fields",Icon:MapPin},
];

export function Overview() {
  const [query,setQuery] = useState("");
  const [stage,setStage] = useState("all");
  const [message,setMessage] = useState("");
  const visibleRows = rows.filter(row =>
    (stage === "all" || row.stage === stage) &&
    `${row.id} ${row.customer}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("فرم نمونه بررسی شد؛ هیچ تراکنشی در حساب‌های واقعی ثبت نشد.");
  }
  return <>
    <header className="overview-heading">
      <div><span className="eyebrow">پیش‌نمایش گمرک آسان</span><h1>حساب‌های روزانه، ساده و روشن</h1><p>کارهای مهم جلوِ چشم؛ بدون صفحهٔ آغاز شلوغ و نوشته‌های ریز.</p></div>
      <ButtonLink variant="primary" href="#page=fields"><Plus size={20} aria-hidden="true"/>ثبت جمع و خرچ</ButtonLink>
    </header>
    <div className="pilot-notice"><ShieldCheck size={22} aria-hidden="true"/><p><strong>نمونهٔ طراحی، نه دفتر واقعی.</strong> همهٔ عددها ساختگی‌اند؛ این پیش‌نمایش به حساب‌های واقعی وصل نیست.</p></div>
    <section aria-labelledby="sample-accounts-title">
      <div className="overview-section-label"><h2 id="sample-accounts-title">خلاصهٔ حساب نمونه</h2><span>کارت‌های حساب · افغانی</span></div>
      <div className="overview-metrics" role="group" aria-label="کارت‌های حساب نمونه">
        <MetricCard label="جمع روزانه" value="12,500" unit="افغانی" note="دریافتی نمونه" tone="income"/>
        <MetricCard label="مصرف روزانه" value="3,200" unit="افغانی" note="پرداختی نمونه" tone="expense"/>
        <MetricCard label="ماندهٔ روز" value="9,300" unit="افغانی" note="ماندهٔ نمایشی"/>
      </div>
    </section>
    <nav className="quick-links" aria-label="دسترسی سریع به نمونه‌های طراحی">
      {shortcuts.map(({title,description,page,Icon}) => <a key={title} href={`#page=${page}`}>
        <span className="shortcut-icon"><Icon size={22} aria-hidden="true"/></span>
        <span><strong>{title}</strong><small>{description}</small></span><ArrowLeft size={17} className="shortcut-arrow" aria-hidden="true"/>
      </a>)}
    </nav>
    <Section title="موترهای نمونه" description="همهٔ ستون‌ها باقی می‌مانند. جستجو و فیلتر را همین‌جا امتحان کنید.">
      <div className="table-tools">
        <label className="sample-search"><span className="sr-only">جستجوی موترهای نمونه</span><Search size={19} aria-hidden="true"/><Input type="search" placeholder="پلاک یا نام مشتری…" value={query} onChange={event => setQuery(event.target.value)}/></label>
        <Select aria-label="فیلتر مرحله" value={stage} onChange={event => setStage(event.target.value)}>
          <option value="all">همهٔ مرحله‌ها</option>
          {(Object.keys(STAGES) as (keyof typeof STAGES)[]).map(key => <option key={key} value={key}>{STAGES[key]}</option>)}
        </Select>
      </div>
      <p className="mobile-table-hint">برای دیدن همهٔ ستون‌ها، جدول را به چپ و راست بکشید.</p>
      <Table scrollLabel="موترهای نمونه؛ قابل پیمایش افقی">
        <TableCaption>اطلاعات ساختگی · هیچ ارتباطی با حساب‌های واقعی ندارد</TableCaption>
        <TableHeader><TableRow><TableHead>پلاک موتر</TableHead><TableHead>مشتری</TableHead><TableHead>مرحله</TableHead><TableHead className="numeric-heading">دریافتی — افغانی</TableHead><TableHead className="numeric-heading">مصرف — افغانی</TableHead><TableHead>عملیات</TableHead></TableRow></TableHeader>
        <TableBody>{visibleRows.length ? visibleRows.map(row => <TableRow key={row.id}>
          <TableCell><bdi dir="ltr" className="ga-number">{row.id}</bdi></TableCell><TableCell>{row.customer}</TableCell><TableCell><StageBadge stage={row.stage}/></TableCell><TableCell numeric>{row.income}</TableCell><TableCell numeric>{row.expense}</TableCell>
          <TableCell><Button variant="secondary" size="sm" aria-label={`مشاهده موتر نمونه ${row.id}`} onClick={() => setMessage(`موتر نمونهٔ ${row.id} انتخاب شد؛ هیچ رکورد واقعی باز یا تغییر داده نشد.`)}>مشاهده</Button></TableCell>
        </TableRow>) : <TableRow><TableCell colSpan={6}><div className="preview-no-results"><p>موتر نمونه‌ای با این مشخصات پیدا نشد.</p><Button variant="secondary" size="sm" onClick={() => {setQuery("");setStage("all");}}>پاک‌کردن فیلترها</Button></div></TableCell></TableRow>}</TableBody>
      </Table>
    </Section>
    <div className="overview-details">
      <Section title="ثبت مصرف، در چند خانهٔ روشن" description="فرم نمونه برای بررسی خوانایی و کار با لمس">
        <form className="demo-form" onSubmit={submit}>
          <Field id="overview-title" label="شرح مصرف"><Input id="overview-title" placeholder="مثلاً کرایهٔ حمل اسناد" required/></Field>
          <div className="demo-form-grid">
            <Field id="overview-kind" label="نوع مصرف"><Select id="overview-kind" defaultValue="border"><option value="border">مصرف سرحدی</option><option value="daily">مصرف روزانه</option></Select></Field>
            <Field id="overview-amount" label="مبلغ — افغانی"><Input id="overview-amount" type="number" inputMode="decimal" min="0" step="0.01" placeholder="0" required/></Field>
          </div>
          <Button type="submit"><ReceiptText size={20} aria-hidden="true"/>بررسی فرم نمونه</Button>
          <p className="ga-hint">این دکمه چیزی را ذخیره یا پرداخت نمی‌کند.</p>
        </form>
      </Section>
      <div className="overview-side-samples">
        <Section title="وضعیت واضح، بدون حدس‌زدن" description="نام مرحله همراه با رنگ نمایش داده می‌شود.">
          <div className="demo-row">{(Object.keys(STAGES) as (keyof typeof STAGES)[]).map(key => <StageBadge key={key} stage={key}/>)}</div>
          <div className="sync-samples"><SyncBadge state="online"/><SyncBadge state="offline"/><SyncBadge state="syncing"/></div>
          <p className="ga-hint">این سه نشان، حالت‌های نمونه‌اند؛ وضعیت واقعی سرور را اعلام نمی‌کنند.</p>
        </Section>
        <Section title="دکمه‌های مشخص، انتخاب راحت">
          <div className="demo-row">
            <Button variant="accent" onClick={() => setMessage("نمونهٔ تسویهٔ شریک انتخاب شد؛ هیچ پولی پرداخت نشد.")}>تسویهٔ شریک</Button>
            <Button variant="secondary" onClick={() => setMessage("نمونهٔ گزارش انتخاب شد؛ هیچ فایل مالی ساخته نشد.")}>گزارش‌ها</Button>
            <Button variant="destructive" size="sm" onClick={() => setMessage("نمونهٔ دکمهٔ حذف؛ هیچ رکوردی حذف نشد.")}>حذف نمونه</Button>
          </div>
        </Section>
      </div>
    </div>
    <p className="workbench-feedback" role="status">{message || "دکمه‌ها، جستجو و فرم فقط برای امتحان دیزاین هستند."}</p>
    <footer className="preview-footer"><span>گمرک آسان · کتابخانهٔ اجزای برنامه</span><span>فارسی · مناسب موبایل و لپتاپ · بدون تغییر حساب‌ها</span></footer>
  </>;
}
