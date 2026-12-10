import { StageBadge, STAGES, SyncBadge } from "../../components/ui/badge";
import { Section } from "../parts";

export default function BadgeStory() {
  return <Section number="04" title="وضعیت‌ها با نام، نه فقط رنگ" description="مرحلهٔ موتر و وضعیت ذخیره‌سازی با متن روشن نمایش داده می‌شوند.">
    <div className="demo-row">{(Object.keys(STAGES) as (keyof typeof STAGES)[]).map(stage => <StageBadge key={stage} stage={stage}/>)}</div>
    <div className="sync-samples"><SyncBadge state="online"/><SyncBadge state="offline"/><SyncBadge state="syncing"/></div>
    <p className="ga-hint">ذخیره روی دستگاه با همگام‌سازی سرور یکی نیست. این‌ها نمونهٔ ظاهری وضعیت‌ها هستند.</p>
  </Section>;
}
