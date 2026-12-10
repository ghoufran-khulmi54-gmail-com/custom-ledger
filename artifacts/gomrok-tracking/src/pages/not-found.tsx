import { ButtonLink } from "@workspace/gomrok-asaan/components/button";
import { EmptyState } from "@workspace/gomrok-asaan/components/empty-state";
import { basePath } from "@/lib/shared";
import { FileQuestion } from "lucide-react";

export default function NotFound() {
  return (
    <div dir="rtl" className="flex min-h-[100dvh] items-center justify-center bg-background p-4">
      <div className="w-full max-w-xl rounded-lg border border-border bg-card p-6">
        <EmptyState title="صفحه پیدا نشد" description="نشانی واردشده معتبر نیست یا دیگر در دسترس نمی‌باشد." icon={<FileQuestion className="size-8" />} />
        <div className="mt-5 text-center"><ButtonLink href={`${basePath}/`} variant="primary" size="sm">بازگشت به صفحه اصلی</ButtonLink></div>
      </div>
    </div>
  );
}
