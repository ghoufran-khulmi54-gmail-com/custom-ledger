import { Button } from "../components/ui/button";
import { PageHeading, Section } from "./parts";
import { tokens } from "../generated/tokens";

export { Overview } from "./WorkbenchOverview";

export function Brand() {
  return <><PageHeading eyebrow="هویت برنامه" title="همان نشان آشنا">نشان اصلی برنامه بدون بازطراحی یا جایگزینی حفظ شده است.</PageHeading>
    <Section title="نشان گمرک"><div className="brand-display"><img src={`${import.meta.env.BASE_URL}brand-mark.svg`} width="96" height="96" alt="نشان اصلی میز کمیسیون گمرک"/><div><h3>گمرک آسان</h3><p className="ga-hint">میز کمیسیون و حسابداری گمرک</p></div></div></Section>
  </>;
}
const palette = [
  ["primary","آبی اصلی","دکمهٔ اصلی و انتخاب فعال"],
  ["secondary","آبی بسیار روشن","بخش‌های فرعی"],
  ["accent","کهربایی","تأکید محدود"],
  ["background","خاکستری روشن","زمینهٔ صفحه"],
  ["card","سطح روشن","کارت‌ها و فرم‌ها"],
  ["foreground","متن اصلی","عنوان و اطلاعات"],
  ["mutedForeground","متن راهنما","توضیحات خوانا"],
  ["destructive","سرخ هشدار","حذف و خطا"],
] as const;
export function Colors() {
  return <><PageHeading eyebrow="پایه‌ها / رنگ" title="روشن، مرتب و خوانا">رنگ‌های سفید و آبی برای ظاهر جدید، با سبز برای وضعیت مثبت و سرخ برای خطا. هر دو حالت در این بازطراحی ساخته شده‌اند؛ نشان اصلی و رفتار بخش‌های برنامه حفظ می‌شوند.</PageHeading>
    <div className="palette-grid">{palette.map(([role,title,description]) => <article className="palette-card" key={role}>
      <div className="palette-swatch" style={{background:`hsl(var(--${role.replace(/[A-Z]/g, m => `-${m.toLowerCase()}`)}))`}}/>
      <div><h2>{title}</h2><p>{description}</p><code dir="ltr">{tokens.color.light[role]}</code></div>
    </article>)}</div>
    <p className="ga-hint">کدهای نوشته‌شده مربوط به حالت روشن‌اند؛ نمونهٔ رنگ با کلید روشن/تیره تغییر می‌کند.</p>
  </>;
}
export function Fonts() {
  return <><PageHeading eyebrow="پایه‌ها / تایپوگرافی" title="خواندن آسان، عددهای مرتب">خط وزیرمتن برای فارسی و JetBrains Mono برای عددهای مالی؛ همان خانواده‌های برنامهٔ فعلی.</PageHeading>
    <Section title="وزیرمتن"><p className="font-display">حساب روشن، کار آسان</p><p>امروز می‌توانید جمع، مصرف و ماندهٔ حساب را بدون نوشته‌های ریز بخوانید.</p><p className="ga-hint">متن فرم‌ها: ۱۷ پیکسل · عنوان خانه‌ها: ۱۶ پیکسل · راهنما: ۱۴ پیکسل</p></Section>
    <Section title="عددهای مالی"><p className="font-display ga-number" dir="ltr">12,500.00</p><p className="ga-hint">عددها از چپ به راست و با فاصلهٔ یکسان نمایش داده می‌شوند؛ نام و واحد فارسی مستقل می‌مانند.</p></Section>
  </>;
}
export function Layout() {
  return <><PageHeading eyebrow="پایه‌ها / چیدمان" title="فاصلهٔ کافی برای دست و چشم">ساختار راست‌به‌چپ و جدول‌های افقی از برنامه حفظ شده‌اند؛ اندازهٔ کنترل‌ها برای استفادهٔ راحت‌تر افزایش یافته است.</PageHeading>
    <Section title="فاصله‌های منظم"><div className="spacing-examples">{[1,2,3,4,6,8].map(n => <div key={n}><div style={{width:`calc(var(--spacing) * ${n})`}}/><code dir="ltr">{n * 4} px</code></div>)}</div></Section>
    <Section title="دکمهٔ راحت، خانهٔ خوانا"><div className="demo-row"><Button>ارتفاع ۵۲ پیکسل</Button><Button variant="secondary" size="sm">کوچک: حداقل ۴۶ پیکسل</Button></div><p className="ga-hint">تمرکز صفحه‌کلید مشخص است؛ حرکت‌ها با تنظیم کاهش حرکت دستگاه خاموش می‌شوند.</p></Section>
    <Section title="روی موبایل"><p>فرم‌ها تک‌ستونی می‌شوند. جدول‌ها داخل کادر خود پیمایش می‌شوند و هیچ ستون مالی پنهان نمی‌شود.</p></Section>
  </>;
}
