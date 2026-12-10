export default function TrackableCase() {
  return (
    <div
      dir="rtl"
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-green px-[6vw] pb-[7vh] pt-[7vh] font-body text-surface"
    >
      <h1 className="font-display text-[4.3vw] font-extrabold leading-[1.25] text-surface">
        هر موتر، یک پروندهٔ قابل پیگیری
      </h1>
      <div className="mt-[6vh] grid flex-1 grid-cols-4 gap-[1.6vw]">
        <div className="flex flex-col rounded-[0.625rem] bg-surface px-[1.6vw] py-[3vh] text-text">
          <span className="font-display text-[4.2vw] font-extrabold leading-none text-green">۱</span>
          <p className="mt-[3vh] text-[2.15vw] font-bold leading-[1.55]">
            ثبت شمارهٔ پلیت، کانتینر، مشتری و شرکت حمل
          </p>
        </div>
        <div className="flex flex-col rounded-[0.625rem] bg-surface px-[1.6vw] py-[3vh] text-text">
          <span className="font-display text-[4.2vw] font-extrabold leading-none text-green">۲</span>
          <p className="mt-[3vh] text-[2.15vw] font-bold leading-[1.55]">
            ثبت وضعیت، علت تأخیر و اسناد ناقص
          </p>
        </div>
        <div className="flex flex-col rounded-[0.625rem] bg-surface px-[1.6vw] py-[3vh] text-text">
          <span className="font-display text-[4.2vw] font-extrabold leading-none text-green">۳</span>
          <p className="mt-[3vh] text-[2.15vw] font-bold leading-[1.55]">
            تعیین مسئول، اقدام بعدی و تاریخ هدف
          </p>
        </div>
        <div className="flex flex-col rounded-[0.625rem] bg-surface px-[1.6vw] py-[3vh] text-text">
          <span className="font-display text-[4.2vw] font-extrabold leading-none text-green">۴</span>
          <p className="mt-[3vh] text-[2.15vw] font-bold leading-[1.55]">
            لینک عمومی فقط وضعیت پرونده را به مشتری نشان می‌دهد
          </p>
        </div>
      </div>
    </div>
  );
}
