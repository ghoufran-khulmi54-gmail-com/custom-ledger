import { cloneElement, isValidElement, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { Badge } from "@workspace/gomrok-commission-desk-design/components/ui/badge";
import { Button } from "@workspace/gomrok-commission-desk-design/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/gomrok-commission-desk-design/components/ui/card";
import { Input } from "@workspace/gomrok-commission-desk-design/components/ui/input";
import { Separator } from "@workspace/gomrok-commission-desk-design/components/ui/separator";
import brandMark from "./brand-mark.svg";
import {
  Activity,
  ArrowDownLeft,
  ArrowUpLeft,
  Banknote,
  CarFront,
  ChevronLeft,
  CircleHelp,
  Clock3,
  FileBarChart,
  FileClock,
  FileText,
  Gauge,
  HandCoins,
  Landmark,
  Menu,
  Search,
  Settings2,
  Truck,
  Wallet,
} from "lucide-react";

type Section =
  | "dashboard"
  | "vehicles"
  | "remittances"
  | "customers"
  | "cashbook"
  | "border"
  | "saraf"
  | "partners"
  | "reports"
  | "history"
  | "settings";

type IconComponent = typeof Gauge;

const sections: { id: Section; label: string; icon: IconComponent }[] = [
  { id: "dashboard", label: "داشبورد موترها", icon: Gauge },
  { id: "vehicles", label: "مدیریت وسایط", icon: Truck },
  { id: "remittances", label: "حواله‌ها", icon: ArrowDownLeft },
  { id: "customers", label: "حساب مشتریان", icon: FileText },
  { id: "cashbook", label: "دفتر روزانه", icon: Banknote },
  { id: "border", label: "مصارف سرحدی", icon: Landmark },
  { id: "saraf", label: "دفتر جان محمد صراف", icon: Wallet },
  { id: "partners", label: "حساب غفران و سهم شرکا", icon: HandCoins },
  { id: "reports", label: "گزارش‌ها", icon: FileBarChart },
  { id: "history", label: "تاریخچه تغییرات", icon: FileClock },
  { id: "settings", label: "تنظیمات", icon: Settings2 },
];

const mobileNavigation: { id: Section; label: string; icon: IconComponent }[] = [
  { id: "dashboard", label: "داشبورد", icon: Gauge },
  { id: "vehicles", label: "وسایط", icon: Truck },
  { id: "cashbook", label: "مالی", icon: Banknote },
  { id: "reports", label: "گزارش‌ها", icon: FileBarChart },
  { id: "settings", label: "تنظیمات", icon: Settings2 },
];

const toEnglishDigits = (value: string) =>
  value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)));

const vehicles = [
  { plate: "کابل ۴۵۸۹", container: "TGHU 682104", customer: "حاجی نعمت‌الله", stage: "ترخیص", date: "۱۴۰۳/۰۸/۲۱", remittance: "ح-۱۴۰۳-۰۸۸", amount: "۱۸۵٬۰۰۰ AFN", status: "در جریان" },
  { plate: "هرات ۲۱۷۶", container: "MSCU 240918", customer: "شرکت راه ابریشم", stage: "سرحد", date: "۱۴۰۳/۰۸/۲۰", remittance: "ح-۱۴۰۳-۰۸۷", amount: "۲۴۰٬۰۰۰ AFN", status: "در انتظار" },
  { plate: "بلخ ۷۳۰۲", container: "FCIU 589341", customer: "محمد یوسف", stage: "حواله شد", date: "۱۴۰۳/۰۸/۱۸", remittance: "ح-۱۴۰۳-۰۸۶", amount: "۱۶۸٬۵۰۰ AFN", status: "تکمیل" },
];

const remittances = [
  { ref: "ح-۱۴۰۳-۰۸۸", sender: "حاجی نعمت‌الله", received: "۲۴۰٬۰۰۰ AFN", saraf: "۳۵٬۰۰۰ AFN", net: "۲۰۵٬۰۰۰ AFN", daily: "۲۰٬۰۰۰ AFN", available: "۱۸۵٬۰۰۰ AFN" },
  { ref: "ح-۱۴۰۳-۰۸۷", sender: "شرکت راه ابریشم", received: "۳۰۰٬۰۰۰ AFN", saraf: "۴۰٬۰۰۰ AFN", net: "۲۶۰٬۰۰۰ AFN", daily: "۲۰٬۰۰۰ AFN", available: "۲۴۰٬۰۰۰ AFN" },
  { ref: "ح-۱۴۰۳-۰۸۶", sender: "محمد یوسف", received: "۱۹۰٬۰۰۰ AFN", saraf: "۲۲٬۰۰۰ AFN", net: "۱۶۸٬۰۰۰ AFN", daily: "۰ AFN", available: "۱۶۸٬۰۰۰ AFN" },
];

const customers = [
  { name: "حاجی نعمت‌الله", invoice: "ف-۱۴۰۳-۰۲۱", total: "۹۰٬۰۰۰ AFN", paid: "۵۰٬۰۰۰ AFN", due: "۴۰٬۰۰۰ AFN" },
  { name: "شرکت راه ابریشم", invoice: "ف-۱۴۰۳-۰۲۰", total: "۱۲۵٬۰۰۰ AFN", paid: "۱۲۵٬۰۰۰ AFN", due: "۰ AFN" },
  { name: "محمد یوسف", invoice: "ف-۱۴۰۳-۰۱۹", total: "۶۸٬۰۰۰ AFN", paid: "۳۰٬۰۰۰ AFN", due: "۳۸٬۰۰۰ AFN" },
];

const ledgerRows = [
  { date: "۱۴۰۳/۰۸/۲۱", label: "دریافت از مشتری", description: "پرداخت فاکتور ف-۱۴۰۳-۰۲۱", amount: "+ ۵۰٬۰۰۰ AFN", tag: "درآمد" },
  { date: "۱۴۰۳/۰۸/۲۱", label: "مصرف سرحدی", description: "هزینه بررسی اسناد · ح-۱۴۰۳-۰۸۸", amount: "− ۱۲٬۵۰۰ AFN", tag: "مصرف" },
  { date: "۱۴۰۳/۰۸/۲۰", label: "تسویه شریک", description: "پرداخت سهم شریک دوم", amount: "− ۳۵٬۰۰۰ AFN", tag: "تسویه" },
];

const transactions = [
  { date: "۱۴۰۳/۰۸/۲۱", detail: "پیش‌پرداخت موتر · ک-۴۵۸۹", amount: "۳۵٬۰۰۰ AFN", type: "قرض" },
  { date: "۱۴۰۳/۰۸/۱۹", detail: "تسویه از حواله ح-۱۴۰۳-۰۸۶", amount: "۲۲٬۰۰۰ AFN", type: "تسویه" },
  { date: "۱۴۰۳/۰۸/۱۷", detail: "قرض ارزی مستقل", amount: "۴۵۰ USD", type: "قرض" },
];

const reports = [
  { title: "گزارش بازه‌ای حواله و مصرف سرحدی", detail: "دریافت، کسر واقعی صراف و مصرف سرحدی پرداخت‌شده از هر حواله", time: "ماه جاری" },
  { title: "گزارش هفتگی و ماهانهٔ صندوق", detail: "درآمد، دریافت مشتری، مصارف، مصرف سرحدی و تسویه شرکا", time: "هفته جاری" },
  { title: "گزارش شرکا", detail: "تقسیم ثابت مفاد خالص و مانده حساب شخصی غفران", time: "ماه جاری" },
];

function EnglishDigitContent({ children }: { children: ReactNode }) {
  const convert = (node: ReactNode): ReactNode => {
    if (typeof node === "string") return toEnglishDigits(node);
    if (Array.isArray(node)) return node.map(convert);
    if (isValidElement(node)) {
      const element = node as ReactElement<{ children?: ReactNode }>;
      if (element.type === "svg") return element;
      const nested = element.props.children;
      return nested === undefined ? element : cloneElement(element, {}, convert(nested));
    }
    return node;
  };

  return <>{convert(children)}</>;
}

function Metric({
  title,
  value,
  note,
  icon: Icon,
}: {
  title: string;
  value: string;
  note: string;
  icon: IconComponent;
}) {
  return (
    <Card className="min-w-0">
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">{toEnglishDigits(title)}</span>
          <span className="rounded-lg bg-muted p-2 text-primary"><Icon aria-hidden="true" className="size-4" /></span>
        </div>
        <p className="mt-4 text-2xl font-semibold tracking-tight tabular-nums text-foreground">{toEnglishDigits(value)}</p>
        <p className="mt-1 text-xs text-muted-foreground">{toEnglishDigits(note)}</p>
      </CardContent>
    </Card>
  );
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="text-lg font-semibold tracking-tight text-foreground">{toEnglishDigits(title)}</h2>
      <p className="text-sm leading-6 text-muted-foreground">{toEnglishDigits(description)}</p>
    </div>
  );
}

function TableWrap({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto rounded-lg border border-border"><table className="w-full min-w-max text-right text-sm">{children}</table></div>;
}

function TableHead({ labels }: { labels: string[] }) {
  return <thead className="bg-muted/70 text-xs font-medium text-muted-foreground"><tr>{labels.map((label) => <th key={label} className="whitespace-nowrap px-4 py-3">{toEnglishDigits(label)}</th>)}</tr></thead>;
}

function RowState({ type }: { type: string }) {
  const variant = type === "تکمیل" || type === "درآمد" || type === "تسویه" ? "secondary" : "outline";
  return <Badge variant={variant}>{toEnglishDigits(type)}</Badge>;
}

export function GomrokMobileDashboard() {
  const [active, setActive] = useState<Section>("dashboard");
  const [search, setSearch] = useState("");
  const [dataState, setDataState] = useState<"sample" | "loading" | "empty">("sample");
  const [menuOpen, setMenuOpen] = useState(false);
  const normalizedSearch = toEnglishDigits(search.trim());
  const current = sections.find((item) => item.id === active) ?? sections[0];
  const filteredVehicles = useMemo(
    () => vehicles.filter((vehicle) => toEnglishDigits(`${vehicle.plate} ${vehicle.container} ${vehicle.customer} ${vehicle.remittance}`).includes(normalizedSearch)),
    [normalizedSearch],
  );
  const displayVehicles = dataState === "empty" ? [] : filteredVehicles;

  const navigate = (section: Section) => {
    setActive(section);
    setSearch("");
    setMenuOpen(false);
  };

  return (
    <EnglishDigitContent>
    <div dir="rtl" className="dark min-h-screen bg-background text-foreground">
      <div className="mx-auto flex min-h-screen w-full max-w-7xl">
        <aside className={`${menuOpen ? "flex" : "hidden"} fixed inset-0 z-30 w-full flex-col bg-background p-4 sm:w-72 sm:border-l sm:border-border lg:static lg:flex lg:w-64 lg:shrink-0 lg:border-l lg:border-border lg:p-5`}>
          <div className="mb-7 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <img src={brandMark} alt="" className="size-11 rounded-xl" />
              <div><p className="font-semibold">میز کمیسیون گمرکی</p><p className="text-xs text-muted-foreground">مدیریت عملیات روزانه</p></div>
            </div>
            <Button className="lg:hidden" variant="ghost" size="icon" aria-label="بستن منو" onClick={() => setMenuOpen(false)}>×</Button>
          </div>
          <p className="mb-2 px-3 text-xs font-medium text-muted-foreground">فضاهای کاری</p>
          <nav aria-label="بخش‌های برنامه" className="flex flex-col gap-1">
            {sections.map(({ id, label, icon: Icon }) => (
              <Button key={id} type="button" variant={active === id ? "secondary" : "ghost"} className="min-h-11 w-full justify-start gap-3 px-3 text-right" aria-current={active === id ? "page" : undefined} onClick={() => navigate(id)}>
                <Icon aria-hidden="true" className="size-4 shrink-0" /><span className="truncate">{label}</span>
              </Button>
            ))}
          </nav>
          <div className="mt-auto pt-6">
            <Separator className="mb-4" />
            <div className="rounded-xl border border-border bg-muted/50 p-4">
              <div className="flex items-center gap-2 text-sm font-medium"><CircleHelp className="size-4 text-primary" aria-hidden="true" />راهنمای استفاده</div>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">حساب‌ها و ارزها در دفترهای مستقل نگهداری می‌شوند.</p>
              <Button variant="link" className="mt-2 h-auto p-0 text-xs" onClick={() => navigate("settings")}>مشاهده اطلاعات سیستم <ChevronLeft aria-hidden="true" className="size-3" /></Button>
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 border-b border-border bg-background/95 px-4 py-3 backdrop-blur sm:px-6 lg:px-8">
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <Button className="lg:hidden" variant="outline" size="icon" aria-label="بازکردن منوی بخش‌ها" onClick={() => setMenuOpen(true)}><Menu aria-hidden="true" /></Button>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold sm:text-base">{current.label}</p>
                  <p className="hidden text-xs text-muted-foreground sm:block">دوشنبه، ۲۱ عقرب ۱۴۰۳ <span aria-hidden="true">·</span> نمایشی</p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge variant="outline" className="gap-1.5 px-2.5 py-1"><span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />نمونهٔ نمایشی</Badge>
                <Button variant="ghost" size="icon" aria-label="تنظیمات" onClick={() => navigate("settings")}><Settings2 aria-hidden="true" /></Button>
              </div>
            </div>
          </header>

          <div className="mx-auto max-w-6xl space-y-6 px-4 py-5 pb-24 sm:px-6 sm:py-7 lg:px-8 lg:pb-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs font-medium text-primary">میز کمیسیون گمرک</p>
                <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{active === "dashboard" ? "سلام، روز کاری‌تان بخیر" : current.label}</h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                  {active === "dashboard" ? "وضعیت موترها، حواله‌ها و ثبت‌های مالی امروز را در یک نگاه دنبال کنید." : "نمای خلاصه از اطلاعات این بخش؛ همهٔ ارقام این پیش‌نمایش نمونه و صرفاً جهت نمایش هستند."}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="min-h-11" onClick={() => navigate("reports")}><FileBarChart aria-hidden="true" />گزارش‌ها</Button>
                <Button className="min-h-11" onClick={() => navigate("vehicles")}><CarFront aria-hidden="true" />همهٔ موترها</Button>
              </div>
            </div>

            <section aria-label="خلاصه مالی و عملیاتی" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric title="مجموع موترها" value="۲۴" note="۳ موتر در جریان امور گمرکی" icon={Truck} />
              <Metric title="مجموع حواله‌ها" value="۱٬۲۴۸٬۵۰۰ AFN" note="مبالغ حواله؛ حساب مستقل دالری" icon={ArrowDownLeft} />
              <Metric title="مصارف ثبت‌شده" value="۲۱۸٬۴۰۰ AFN" note="سرحد، دفتر و هزینه‌های موتر" icon={ArrowUpLeft} />
              <Metric title="مفاد خالص شرکت" value="۳۶۷٬۸۰۰ AFN" note="سهم شرکا بر اساس تقسیم ثابت" icon={Activity} />
            </section>

            {active === "dashboard" && (
              <div className="grid gap-5 xl:grid-cols-3">
                <Card className="xl:col-span-2">
                  <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div><CardTitle>موترهای اخیر</CardTitle><CardDescription className="mt-1">پیشرفت موترهای ثبت‌شده در مراحل گمرکی</CardDescription></div>
                    <div className="flex flex-wrap gap-2">
                      <label className="relative block min-w-0 flex-1 sm:w-52">
                        <Search aria-hidden="true" className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input aria-label="جستجوی موتر" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="جستجوی پلاک یا مشتری" className="h-11 pr-9" />
                      </label>
                      <Button variant="outline" className="min-h-11" onClick={() => navigate("remittances")}>همهٔ حواله‌ها</Button>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex flex-wrap gap-2" aria-label="حالت نمایشی">
                      <Button variant={dataState === "sample" ? "secondary" : "outline"} size="sm" onClick={() => setDataState("sample")}>اطلاعات نمونه</Button>
                      <Button variant={dataState === "loading" ? "secondary" : "outline"} size="sm" onClick={() => setDataState("loading")}>حالت بارگذاری</Button>
                      <Button variant={dataState === "empty" ? "secondary" : "outline"} size="sm" onClick={() => setDataState("empty")}>حالت خالی</Button>
                    </div>
                    {dataState === "loading" ? (
                      <div className="space-y-3 rounded-lg border border-border p-4" role="status" aria-label="در حال بارگذاری موترها">
                        <div className="h-4 animate-pulse rounded bg-muted" /><div className="h-12 animate-pulse rounded bg-muted" /><div className="h-12 animate-pulse rounded bg-muted" /><span className="sr-only">در حال بارگذاری فهرست موترها</span>
                      </div>
                    ) : displayVehicles.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-border bg-muted/30 px-5 py-10 text-center" role="status">
                        <Truck aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
                        <h3 className="mt-3 font-semibold">موتر برای نمایش وجود ندارد</h3>
                        <p className="mt-1 text-sm text-muted-foreground">{search ? "عبارت جستجو را تغییر دهید یا حالت اطلاعات نمونه را انتخاب کنید." : "با ثبت موتر، مراحل کاری آن در اینجا نمایش داده می‌شود."}</p>
                        <Button className="mt-4" variant="outline" onClick={() => { setDataState("sample"); setSearch(""); }}>نمایش اطلاعات نمونه</Button>
                      </div>
                    ) : (
                      <TableWrap>
                        <TableHead labels={["پلاک / کانتینر", "مشتری", "مرحله کار", "شماره حواله", "مبلغ"]} />
                        <tbody className="divide-y divide-border">
                          {displayVehicles.map((vehicle) => <tr key={vehicle.plate} className="bg-card">
                            <td className="whitespace-nowrap px-4 py-3"><p className="font-medium">{vehicle.plate}</p><p className="mt-1 text-xs text-muted-foreground" dir="ltr">{vehicle.container}</p></td>
                            <td className="whitespace-nowrap px-4 py-3">{vehicle.customer}</td>
                            <td className="whitespace-nowrap px-4 py-3"><RowState type={vehicle.status} /><p className="mt-1 text-xs text-muted-foreground">{vehicle.stage}</p></td>
                            <td className="whitespace-nowrap px-4 py-3 tabular-nums">{vehicle.remittance}</td>
                            <td className="whitespace-nowrap px-4 py-3 font-medium tabular-nums" dir="ltr">{vehicle.amount}</td>
                          </tr>)}
                        </tbody>
                      </TableWrap>
                    )}
                    <p className="text-xs text-muted-foreground">ارقام و رکوردها نمونه‌اند و به اطلاعات زنده وصل نیستند.</p>
                  </CardContent>
                </Card>

                <div className="space-y-5">
                  <Card>
                    <CardHeader><CardTitle>تقسیم مفاد شرکت</CardTitle><CardDescription>سهم ثابت از مفاد خالص شرکت</CardDescription></CardHeader>
                    <CardContent className="space-y-4">
                      {[["غفران", "52٪"], ["شریک دوم", "42٪"], ["شریک سوم", "6٪"]].map(([name, share]) => <div key={name} className="flex items-center justify-between gap-3"><div><p className="font-medium">{name}</p><p className="text-xs text-muted-foreground">سهم ثابت از مفاد خالص</p></div><Badge variant="outline">{share}</Badge></div>)}
                      <Separator />
                      <p className="text-xs leading-5 text-muted-foreground">سهم سود شرکت از حساب شخصی غفران جداست؛ تسویه‌ها نیز جداگانه ثبت می‌شوند.</p>
                      <Button variant="outline" className="w-full min-h-11" onClick={() => navigate("partners")}>حساب غفران و تسویه شرکا <ChevronLeft aria-hidden="true" /></Button>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader><CardTitle>فعالیت اخیر</CardTitle><CardDescription>چند مورد از ثبت‌های اخیر صندوق</CardDescription></CardHeader>
                    <CardContent className="space-y-4">
                      {ledgerRows.slice(0, 2).map((row) => <div key={row.description} className="flex items-start gap-3"><div className="mt-0.5 rounded-lg bg-muted p-2"><Clock3 className="size-4 text-primary" aria-hidden="true" /></div><div className="min-w-0 flex-1"><div className="flex justify-between gap-2"><p className="text-sm font-medium">{row.label}</p><p className="whitespace-nowrap text-xs text-muted-foreground">{row.date}</p></div><p className="mt-1 text-xs text-muted-foreground">{row.description}</p></div></div>)}
                      <Button variant="link" className="h-auto p-0" onClick={() => navigate("history")}>مشاهده تاریخچه کامل <ChevronLeft aria-hidden="true" /></Button>
                    </CardContent>
                  </Card>
                </div>
              </div>
            )}

            {active === "vehicles" && <div className="space-y-5">
              <SectionHeading title="مدیریت وسایط و کانتینرها" description="جستجوی وسایط، پیگیری مراحل ترخیص و مرور حواله و مفاد هر موتر." />
              <Card><CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <label className="relative block min-w-0 flex-1 sm:max-w-md">
                  <Search aria-hidden="true" className="absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input aria-label="جستجوی موتر" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="پلاک، کانتینر، مشتری یا حواله" className="h-11 pr-9" />
                </label>
                <Button variant="outline" className="min-h-11" onClick={() => setDataState(dataState === "empty" ? "sample" : "empty")}>
                  {dataState === "empty" ? "نمایش اطلاعات نمونه" : "نمایش حالت خالی"}
                </Button>
              </CardContent></Card>
              {dataState === "loading" ? (
                <div className="space-y-3 rounded-xl border border-border p-5" role="status" aria-label="در حال بارگذاری فهرست وسایط">
                  <div className="h-4 animate-pulse rounded bg-muted" /><div className="h-12 animate-pulse rounded bg-muted" /><div className="h-12 animate-pulse rounded bg-muted" /><span className="sr-only">در حال بارگذاری فهرست وسایط</span>
                </div>
              ) : displayVehicles.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-muted/30 px-5 py-10 text-center" role="status">
                  <Truck aria-hidden="true" className="mx-auto size-8 text-muted-foreground" />
                  <h3 className="mt-3 font-semibold">موتر برای نمایش وجود ندارد</h3>
                  <p className="mt-1 text-sm text-muted-foreground">جستجو را تغییر دهید یا اطلاعات نمونه را نمایش کنید.</p>
                </div>
              ) : (
                <DataPanel title="فهرست وسایط و حواله‌ها" description="این نمونه فقط برای نمایش طراحی است و به اطلاعات زنده وصل نیست." columns={["پلاک", "کانتینر", "مشتری", "مرحله", "تاریخ شمسی", "شماره حواله", "کمیسیون"]} rows={displayVehicles.map((vehicle) => [vehicle.plate, vehicle.container, vehicle.customer, vehicle.stage, vehicle.date, vehicle.remittance, vehicle.amount])} />
              )}
            </div>}

            {active === "remittances" && <DataPanel title="مدیریت حواله‌ها" description="ماندهٔ قابل‌خرج هر حواله = خالص حواله پس از صراف − مصارف دفتر روزانهٔ وصل‌شده به همان حواله." columns={["شماره حواله", "فرستنده", "مجموع حواله", "کسر صراف", "خالص حواله", "مصارف روزانه", "ماندهٔ قابل‌خرج"]} rows={remittances.map((row) => [row.ref, row.sender, row.received, row.saraf, row.net, row.daily, row.available])} />}

            {active === "customers" && <div className="space-y-5">
              <section className="grid gap-3 sm:grid-cols-3"><Metric title="مجموع فاکتورها" value="۲۸۳٬۰۰۰ AFN" note="فاکتورهای ثبت‌شده" icon={FileText} /><Metric title="پرداخت مشتریان" value="۲۰۵٬۰۰۰ AFN" note="از طریق دفتر روزانه" icon={ArrowDownLeft} /><Metric title="باقی‌مانده مشتریان" value="۷۸٬۰۰۰ AFN" note="فاکتورهای باز" icon={Wallet} /></section>
              <DataPanel title="حساب مشتریان و فاکتورها" description="فاکتورها مستقل از کمیسیون موتر ثبت می‌شوند؛ پرداخت هر فاکتور هم‌زمان در دفتر درآمد روزانه می‌آید." columns={["مشتری", "نمبر فاکتور", "مبلغ فاکتور", "پرداخت‌شده", "مانده"]} rows={customers.map((row) => [row.name, row.invoice, row.total, row.paid, row.due])} />
              <Card><CardHeader><CardTitle>ثبت پرداخت مشتری</CardTitle><CardDescription>دریافت از مشتری در دفتر روزانه ثبت و از ماندهٔ فاکتور کم می‌شود.</CardDescription></CardHeader><CardContent><Button variant="outline" className="min-h-11" onClick={() => navigate("cashbook")}>مشاهده دفتر روزانه <ChevronLeft aria-hidden="true" /></Button></CardContent></Card>
            </div>}

            {active === "cashbook" && <div className="space-y-5">
              <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric title="درآمد روز" value="۸۵٬۰۰۰ AFN" note="درآمدهای ثبت‌شده" icon={ArrowDownLeft} /><Metric title="مصارف روز" value="۲۷٬۵۰۰ AFN" note="بدون تسویه شریک" icon={ArrowUpLeft} /><Metric title="تسویه شرکا" value="۳۵٬۰۰۰ AFN" note="پرداخت از صندوق روز" icon={HandCoins} /><Metric title="خالص نقدی روز" value="۲۲٬۵۰۰ AFN" note="نمونهٔ نمایشی؛ نه محاسبهٔ زنده" icon={Banknote} /></section>
              <DataPanel title="دفتر درآمد، مصارف و تسویه شرکا" description="ثبت‌های این دفتر مستقل‌اند و مفاد موترها را تغییر نمی‌دهند. دریافت مشتری بخشی از درآمد است؛ تسویه شریک از سهم پرداخت‌نشده کم می‌شود." columns={["تاریخ", "نوع", "شرح", "مبلغ", "دسته"]} rows={ledgerRows.map((row) => [row.date, row.label, row.description, row.amount, row.tag])} />
            </div>}

            {active === "border" && <div className="space-y-5">
              <section className="grid gap-3 sm:grid-cols-2"><Metric title="مصارف سرحدی" value="۲۰٬۵۰۰ AFN" note="مجموع ثبت‌های نمونهٔ این بخش" icon={Landmark} /><Metric title="تعداد ثبت‌های نمایش‌داده‌شده" value="۲" note="فقط دستهٔ مصرف سرحدی" icon={FileText} /></section>
              <DataPanel title="تاریخچه مصارف سرحدی" description="ثبت‌ها همان دفتر روزانه‌اند. هزینهٔ واقعیِ موتر پیوندشده یک‌بار از مفاد همان موتر کم می‌شود؛ حوالهٔ منبع برای ماندهٔ قابل‌خرج است." columns={["تاریخ", "موتر مرتبط", "حوالهٔ منبع پول", "شرح", "مبلغ", "وضعیت"]} rows={[
                ["۱۴۰۳/۰۸/۲۱", "کابل ۴۵۸۹", "ح-۱۴۰۳-۰۸۸", "بررسی اسناد سرحد", "۱۲٬۵۰۰ AFN", "ثبت‌شده"],
                ["۱۴۰۳/۰۸/۲۰", "بدون پیوند", "—", "ترانسپورت اسناد", "۸٬۰۰۰ AFN", "ثبت‌شده"],
              ]} />
            </div>}

            {active === "saraf" && <div className="space-y-5">
              <section className="grid gap-3 sm:grid-cols-3"><Metric title="بدهی باقی‌مانده به جان محمد" value="۷۵٬۰۰۰ AFN" note="بر پایه پیش‌پرداخت‌ها و تسویه‌ها" icon={Wallet} /><Metric title="مجموع پیش‌پرداخت" value="۱۸۵٬۰۰۰ AFN" note="پیش‌پرداخت برای مصارف موترها" icon={ArrowDownLeft} /><Metric title="مجموع تسویه از حواله‌ها" value="۱۱۰٬۰۰۰ AFN" note="پرداخت‌شده به صراف" icon={ArrowUpLeft} /></section>
              <Card><CardHeader><CardTitle>حساب جداگانه دالر جان محمد</CardTitle><CardDescription>دفتر دالر مستقل است؛ تبدیل خودکار ارز انجام نمی‌شود و از موتر یا حواله چیزی کسر نمی‌شود.</CardDescription></CardHeader><CardContent className="grid gap-3 sm:grid-cols-3"><Metric title="بدهی باقی‌مانده" value="۷۵۰ USD" note="حساب دالری مستقل" icon={Wallet} /><Metric title="مجموع قرض" value="۱٬۲۰۰ USD" note="فقط ثبت‌های دالری" icon={ArrowDownLeft} /><Metric title="مجموع تسویه" value="۴۵۰ USD" note="بدون کسر از حواله" icon={ArrowUpLeft} /></CardContent></Card>
              <DataPanel title="تاریخچه دفتر جان محمد صراف" description="قرض صراف برای مصارف موترها و تسویهٔ آن از همان حواله؛ هزینه در مصارف خود موتر ثبت می‌شود." columns={["تاریخ", "شرح", "نوع", "مبلغ"]} rows={transactions.map((row) => [row.date, row.detail, row.type, row.amount])} />
            </div>}

            {active === "partners" && <div className="space-y-5">
              <Card><CardHeader><CardTitle>تقسیم ثابت مفاد شرکت</CardTitle><CardDescription>سهم سود از مفاد خالص حواله‌ها؛ هر تسویه شریک جداگانه ثبت می‌شود.</CardDescription></CardHeader><CardContent className="grid gap-3 sm:grid-cols-3">
                <Metric title="سهم غفران · 52%" value="۱۹۱٬۲۵۶ AFN" note="از مفاد خالص شرکت" icon={HandCoins} /><Metric title="سهم شریک دوم · 42%" value="۱۵۴٬۴۷۶ AFN" note="از مفاد خالص شرکت" icon={HandCoins} /><Metric title="سهم شریک سوم · 6%" value="۲۲٬۰۶۸ AFN" note="از مفاد خالص شرکت" icon={HandCoins} />
              </CardContent></Card>
              <section className="grid gap-3 sm:grid-cols-3"><Metric title="درآمد شخصی غفران" value="۲۸٬۰۰۰ AFN" note="جدا از سهم مفاد شرکت" icon={ArrowDownLeft} /><Metric title="مصارف شخصی غفران" value="۹٬۵۰۰ AFN" note="حساب شخصی افغانی" icon={ArrowUpLeft} /><Metric title="مانده حساب شخصی غفران" value="۱۸٬۵۰۰ AFN" note="حساب شخصی؛ سهم شرکت نیست" icon={Wallet} /></section>
              <Card><CardHeader><CardTitle>حساب جداگانه دالر غفران</CardTitle><CardDescription>ارقام دالر هرگز با افغانی یا سهم مفاد جمع نمی‌شوند.</CardDescription></CardHeader><CardContent className="grid gap-3 sm:grid-cols-3"><Metric title="درآمد شخصی" value="۶۰۰ USD" note="دفتر دالری مستقل" icon={ArrowDownLeft} /><Metric title="مصارف شخصی" value="۱۷۵ USD" note="دفتر دالری مستقل" icon={ArrowUpLeft} /><Metric title="مانده دالری" value="۴۲۵ USD" note="هیچ تبدیل ارزی انجام نمی‌شود" icon={Wallet} /></CardContent></Card>
              <DataPanel title="تاریخچه حساب شخصی و تسویه‌ها" description="حساب شخصی غفران از سهم سود شرکت جداست؛ حساب افغانی و دالری مستقل هستند." columns={["تاریخ", "شرح", "دسته", "مبلغ"]} rows={[
                ["۱۴۰۳/۰۸/۲۱", "درآمد شخصی دفتر", "درآمد شخصی", "۱۲٬۰۰۰ AFN"],
                ["۱۴۰۳/۰۸/۲۰", "هزینه رفت‌وآمد", "مصرف شخصی", "۳٬۵۰۰ AFN"],
                ["۱۴۰۳/۰۸/۱۹", "پرداخت سهم شریک", "تسویه شریک دوم", "۳۵٬۰۰۰ AFN"],
              ]} />
            </div>}

            {active === "reports" && <div className="space-y-4">
              <SectionHeading title="گزارش‌های مالی و عملیاتی" description="گزارش‌ها بر اساس بازهٔ زمانی و دفتر مربوطه بررسی می‌شوند؛ ماندهٔ قابل‌خرج حواله وضعیت فعلی است و در جمع دوره شمرده نمی‌شود." />
              <div className="grid gap-3 lg:grid-cols-2">{reports.map((report, index) => <Card key={report.title}><CardContent className="flex items-start gap-4 p-5"><div className="rounded-xl bg-muted p-3 text-primary"><FileBarChart className="size-5" aria-hidden="true" /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{report.title}</h3><Badge variant="outline">{report.time}</Badge></div><p className="mt-2 text-sm leading-6 text-muted-foreground">{report.detail}</p><Button variant="link" className="mt-3 h-auto p-0" onClick={() => navigate(index === 0 ? "remittances" : index === 1 ? "cashbook" : "partners")}>مشاهده گزارش <ChevronLeft aria-hidden="true" /></Button></div></CardContent></Card>)}</div>
              <Card><CardHeader><CardTitle>گزارش شرکا</CardTitle><CardDescription>تقسیم ثابت مفاد شرکت و حساب شخصی غفران در بخش‌های مستقل.</CardDescription></CardHeader><CardContent className="grid gap-3 sm:grid-cols-3"><Metric title="مفاد خالص شرکت" value="نمونهٔ نمایشی" note="ماه جاری" icon={FileBarChart} /><Metric title="سهم غفران" value="52٪" note="سهم ثابت شرکت" icon={HandCoins} /><Metric title="مانده حساب شخصی غفران" value="نمونهٔ نمایشی" note="جدا از سهم شرکت" icon={Wallet} /></CardContent></Card>
            </div>}

            {active === "history" && <DataPanel title="تاریخچه تغییرات تراکنش‌ها" description="هر ثبت، ویرایش، حذف، ورود اکسل و بازیابی پشتیبان با زمان، کاربر و منبع تغییر در این فهرست می‌آید. این صفحه فقط برای بررسی است و چیزی را تغییر نمی‌دهد." columns={["زمان", "کاربر", "نوع عملیات", "بخش / رکورد", "خلاصه", "منبع"]} rows={[
              ["۱۴۰۳/۰۸/۲۱ · ۱۰:۳۲", "مسئول دفتر", "ثبت", "دفتر روزانه", "دریافت از مشتری · ف-۱۴۰۳-۰۲۱", "ثبت دستی"],
              ["۱۴۰۳/۰۸/۲۱ · ۰۹:۵۸", "حسابدار", "ویرایش", "موتر ک-۴۵۸۹", "به‌روزرسانی مرحله کار", "ثبت دستی"],
              ["۱۴۰۳/۰۸/۲۰ · ۱۵:۱۴", "مسئول دفتر", "ثبت", "حواله ح-۱۴۰۳-۰۸۷", "ثبت حواله و کسر صراف", "ثبت دستی"],
            ]} />}

            {active === "settings" && <div className="grid gap-4 lg:grid-cols-2">
              <Card><CardHeader><CardTitle>تنظیمات میز کار</CardTitle><CardDescription>پیکربندی نمایشی و اطلاعات وضعیت برنامه</CardDescription></CardHeader><CardContent className="space-y-4">
                {[["زبان رابط", "دری / فارسی"], ["منطقه زمانی", "Asia/Kabul"], ["نمایش مالی", "AFN و USD در دفترهای جداگانه"], ["تقسیم مفاد شرکت", "غفران 52% · شریک دوم 42% · شریک سوم 6%"]].map(([label, value]) => <div key={label} className="flex flex-col justify-between gap-1 rounded-lg border border-border p-3 sm:flex-row sm:items-center"><span className="text-sm text-muted-foreground">{label}</span><span className="text-sm font-medium">{value}</span></div>)}
              </CardContent></Card>
              <Card><CardHeader><CardTitle>دسترسی و همگام‌سازی</CardTitle><CardDescription>این پیش‌نمایش به Supabase متصل نیست و هیچ تغییری ذخیره نمی‌کند.</CardDescription></CardHeader><CardContent className="space-y-4">
                <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3"><span className="text-sm">وضعیت همگام‌سازی</span><Badge variant="outline">پیش‌نمایش آفلاین</Badge></div>
                <div className="rounded-lg bg-muted/60 p-4"><p className="font-medium">داده‌های نمایشی</p><p className="mt-1 text-sm leading-6 text-muted-foreground">مقادیر، تاریخ‌ها و رکوردها نمونه‌اند. عملیات ثبت، ویرایش، حذف و همگام‌سازی در این طرح اجرا نمی‌شوند.</p></div>
                <Button variant="outline" className="min-h-11 w-full" onClick={() => navigate("history")}>مشاهده تاریخچه تغییرات <ChevronLeft aria-hidden="true" /></Button>
              </CardContent></Card>
              <Card className="lg:col-span-2"><CardHeader><CardTitle>قواعد حسابداری این میز کار</CardTitle><CardDescription>مرزهای حسابداری که باید در گزارش‌گیری حفظ شوند.</CardDescription></CardHeader><CardContent className="grid gap-3 md:grid-cols-2">
                {[
                  "فاکتور مشتری مستقل از کمیسیون موتر است؛ دریافت فاکتور در دفتر روزانه درآمد محسوب می‌شود.",
                  "هزینهٔ موتر پیوندشده یک‌بار از مفاد همان موتر کم می‌شود؛ حوالهٔ منبع برای ماندهٔ قابل‌خرج است.",
                  "پیش‌پرداخت و تسویهٔ جان محمد صراف در دفتر او ثبت‌اند؛ هزینه نیز در موتر مربوط ثبت می‌شود.",
                  "حساب شخصی غفران جدا از سهم مفاد شرکت است؛ دفترهای AFN و USD نیز مستقل‌اند.",
                ].map((rule) => <div key={rule} className="rounded-lg border border-border p-4 text-sm leading-6 text-muted-foreground">{rule}</div>)}
              </CardContent></Card>
            </div>}

            <footer className="flex flex-col gap-2 border-t border-border pt-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
              <span>میز کمیسیون گمرکی موترها <span aria-hidden="true">·</span> پیش‌نمایش محصول</span>
              <span>نمونهٔ نمایشی · بدون اتصال به دادهٔ زنده</span>
            </footer>
          </div>

          <nav aria-label="دسترسی سریع" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-border bg-background/95 px-1 pb-2 pt-1 backdrop-blur lg:hidden">
            {mobileNavigation.map(({ id, label, icon: Icon }) => (
              <Button key={id} variant="ghost" className={`flex min-h-14 flex-col gap-1 rounded-none px-1 text-xs ${active === id ? "text-primary" : "text-muted-foreground"}`} aria-current={active === id ? "page" : undefined} onClick={() => navigate(id)}>
                <Icon aria-hidden="true" className="size-4" /><span className="max-w-full truncate">{label}</span>
              </Button>
            ))}
          </nav>
        </main>
      </div>
    </div>
    </EnglishDigitContent>
  );
}

function DataPanel({ title, description, columns, rows }: { title: string; description: string; columns: string[]; rows: string[][] }) {
  return (
    <Card>
      <CardHeader><CardTitle>{toEnglishDigits(title)}</CardTitle><CardDescription>{toEnglishDigits(description)}</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <TableWrap>
          <TableHead labels={columns} />
          <tbody className="divide-y divide-border">{rows.map((row, index) => <tr key={`${row[0]}-${index}`} className="bg-card">{row.map((cell, cellIndex) => <td key={`${cell}-${cellIndex}`} className={`whitespace-nowrap px-4 py-3 ${cellIndex === row.length - 1 ? "font-medium tabular-nums" : ""}`} dir={cell.includes("AFN") || cell.includes("USD") ? "ltr" : undefined}>{toEnglishDigits(cell)}</td>)}</tr>)}</tbody>
        </TableWrap>
        <p className="text-xs text-muted-foreground">داده‌های این جدول صرفاً نمونهٔ نمایشی هستند.</p>
      </CardContent>
    </Card>
  );
}

export default GomrokMobileDashboard;
