export default function CostTransparency() {
  return (
    <div
      dir="rtl"
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-bg px-[6vw] pb-[7vh] pt-[7vh] font-body text-text"
    >
      <h1 className="font-display text-[4.3vw] font-extrabold leading-[1.25]">
        شفافیت هزینه، بدون افشای اطلاعات شخصی
      </h1>
      <div className="mt-[6vh] grid flex-1 grid-cols-[1.35fr_0.65fr] gap-[2vw]">
        <div className="flex flex-col justify-center gap-[4vh]">
          <p className="border-b border-muted/25 pb-[3vh] text-[2.35vw] font-bold leading-[1.55]">
            کارمزد پس از ترخیص پرونده قابل محاسبه می‌شود
          </p>
          <p className="text-[2.35vw] font-bold leading-[1.55]">
            مدیر می‌بیند چه مقدار جمع شده و چه مقدار باقی است
          </p>
        </div>
        <div className="flex items-center rounded-[0.625rem] bg-green px-[2.4vw] py-[4vh] text-surface">
          <p className="text-[2.25vw] font-bold leading-[1.6]">
            صفحهٔ عمومی شمارهٔ تماس و جزئیات مالی را پنهان می‌کند
          </p>
        </div>
      </div>
    </div>
  );
}
