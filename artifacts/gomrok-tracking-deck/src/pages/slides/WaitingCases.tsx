export default function WaitingCases() {
  return (
    <div
      dir="rtl"
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-bg px-[6vw] pb-[7vh] pt-[7vh] font-body text-text"
    >
      <h1 className="font-display text-[4.3vw] font-extrabold leading-[1.25]">
        پرونده‌ها در انتظار می‌مانند
      </h1>
      <div className="mt-[5vh] flex flex-1 flex-col justify-between rounded-[0.625rem] bg-green px-[5vw] py-[4vh]">
        <div className="flex items-center gap-[2vw] border-b border-white/25 pb-[3vh]">
          <span aria-hidden="true" className="h-[1.3vw] w-[1.3vw] shrink-0 rounded-full bg-accent" />
          <p className="text-[2.35vw] font-normal leading-[1.55] text-surface">
            علت تأخیر و سند ناقص گاهی میان پیام‌ها گم می‌شود
          </p>
        </div>
        <div className="flex items-center gap-[2vw] border-b border-white/25 py-[3vh]">
          <span aria-hidden="true" className="h-[1.3vw] w-[1.3vw] shrink-0 rounded-full bg-accent" />
          <p className="text-[2.35vw] font-normal leading-[1.55] text-surface">
            کارمند و مشتری تصویر روشنی از اقدام بعدی ندارند
          </p>
        </div>
        <div className="flex items-center gap-[2vw] pt-[3vh]">
          <span aria-hidden="true" className="h-[1.3vw] w-[1.3vw] shrink-0 rounded-full bg-accent" />
          <p className="text-[2.35vw] font-normal leading-[1.55] text-surface">
            پیگیری هزینه‌ها به ثبت منظم پرونده وابسته است
          </p>
        </div>
      </div>
    </div>
  );
}
