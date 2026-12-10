import heroPhoto from '@assets/generated_images/gomrok-tracking-cover.png';

export default function Introduction() {
  return (
    <div
      dir="rtl"
      className="relative flex h-screen w-screen overflow-hidden bg-bg font-body text-text"
    >
      <div className="h-full w-[51vw] shrink-0">
        <img
          src={heroPhoto}
          crossOrigin="anonymous"
          alt="موتر باربری در ورودی گمرک، همراه با اسناد ترخیص"
          className="h-full w-full object-cover"
        />
      </div>
      <div className="flex h-full flex-1 flex-col justify-center px-[6vw]">
        <div className="mb-[3vh] h-[0.8vh] w-[7vw] rounded-full bg-green" />
        <h1 className="font-display text-[6.4vw] font-extrabold leading-[1.16] text-text">
          پیگیری گمرک
        </h1>
        <p className="mt-[3vh] max-w-[36vw] text-[2.5vw] font-normal leading-[1.65] text-muted">
          وضعیت، اسناد، اقدام بعدی و هزینهٔ هر پرونده در یک دید
        </p>
      </div>
      <div className="absolute bottom-0 left-0 h-[1.2vh] w-full bg-green" />
    </div>
  );
}
