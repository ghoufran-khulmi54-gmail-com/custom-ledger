import { useState } from "react";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableCaption } from "../../components/ui/table";
import { StageBadge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Section } from "../parts";

const rows = [
  {id:"AF-1024", customer:"مشتری نمونهٔ اول", stage:"border", income:"12,500", expense:"3,200"},
  {id:"AF-1025", customer:"مشتری نمونهٔ دوم", stage:"customs", income:"8,000", expense:"1,600"},
  {id:"AF-1026", customer:"مشتری نمونهٔ سوم", stage:"clearance", income:"6,400", expense:"1,200"},
] as const;

export default function TableStory() {
  const [selected, setSelected] = useState("");
  return <Section number="05" title="جدول خوانا، بدون حذف اطلاعات" description="روی موبایل، خودِ جدول افقی پیمایش می‌شود؛ تمام ستون‌های مالی باقی می‌مانند.">
    <p className="mobile-table-hint">برای دیدن همهٔ ستون‌ها، جدول را به چپ و راست بکشید.</p>
    <Table scrollLabel="موترهای نمونه؛ قابل پیمایش افقی">
      <TableCaption>اطلاعات ساختگی برای بررسی دیزاین؛ بدون ارتباط با حساب‌های واقعی</TableCaption>
      <TableHeader><TableRow><TableHead>پلاک موتر</TableHead><TableHead>مشتری</TableHead><TableHead>مرحله</TableHead><TableHead className="numeric-heading">دریافتی — افغانی</TableHead><TableHead className="numeric-heading">مصرف — افغانی</TableHead><TableHead>عملیات</TableHead></TableRow></TableHeader>
      <TableBody>{rows.map(row => <TableRow key={row.id}>
        <TableCell><bdi dir="ltr" className="ga-number">{row.id}</bdi></TableCell><TableCell>{row.customer}</TableCell>
        <TableCell><StageBadge stage={row.stage}/></TableCell><TableCell numeric>{row.income}</TableCell><TableCell numeric>{row.expense}</TableCell>
        <TableCell><Button variant="secondary" size="sm" aria-label={`مشاهده موتر نمونه ${row.id}`} onClick={() => setSelected(row.id)}>مشاهده</Button></TableCell>
      </TableRow>)}</TableBody>
    </Table>
    {selected && <p className="ga-hint demo-feedback" role="status">موتر نمونهٔ <bdi dir="ltr">{selected}</bdi> انتخاب شد؛ این یک پیش‌نمایش است.</p>}
  </Section>;
}
