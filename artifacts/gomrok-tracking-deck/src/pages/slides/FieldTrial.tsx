export default function FieldTrial() {
  return (
    <div
      dir="rtl"
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-green px-[6vw] pb-[7vh] pt-[7vh] font-body text-surface"
    >
      <div className="mb-[2vh] h-[0.8vh] w-[7vw] rounded-full bg-accent" />
      <h1 className="font-display text-[5.1vw] font-extrabold leading-[1.25] text-surface">
        آزمایش با پرونده‌های واقعی
      </h1>
      <div className="mt-[5vh] flex flex-1 flex-col justify-center gap-[2.5vh]">
        <div className="flex items-center gap-[2vw] border-b border-white/25 pb-[2.5vh]">
          <span aria-hidden="true" className="h-[0.65vh] w-[3vw] shrink-0 rounded-full bg-accent" />
          <p className="text-[2.35vw] font-bold leading-[1.55]">
            ثبت پرونده‌های جاری و تأیید گردش کار
          </p>
        </div>
        <div className="flex items-center gap-[2vw] border-b border-white/25 py-[2.5vh]">
          <span aria-hidden="true" className="h-[0.65vh] w-[3vw] shrink-0 rounded-full bg-accent" />
          <p className="text-[2.35vw] font-bold leading-[1.55]">
            ثبت زمان انتظار و علت‌های توقف در هر پرونده
          </p>
        </div>
        <div className="flex items-center gap-[2vw] border-b border-white/25 py-[2.5vh]">
          <span aria-hidden="true" className="h-[0.65vh] w-[3vw] shrink-0 rounded-full bg-accent" />
          <p className="text-[2.35vw] font-bold leading-[1.55]">
            استفاده از گزارش هفتگی برای اولویت‌بندی اقدام‌ها
          </p>
        </div>
        <div className="flex items-center gap-[2vw] pt-[2.5vh]">
          <span aria-hidden="true" className="h-[0.65vh] w-[3vw] shrink-0 rounded-full bg-accent" />
          <p className="text-[2.35vw] font-bold leading-[1.55]">
            قیمت‌گذاری بر اساس پروندهٔ ترخیص‌شده
          </p>
        </div>
      </div>
    </div>
  );
}
