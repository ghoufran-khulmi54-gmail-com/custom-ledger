import {test,expect} from "@playwright/test";

const errors = new WeakMap();
test.beforeEach(async ({page}) => {
  const captured = [];
  errors.set(page,captured);
  page.on("pageerror",error => captured.push(error.message));
  await page.route(/supabase\.co/,route => {
    captured.push("Unexpected request to the financial service");
    return route.abort();
  });
});
test.afterEach(async ({page}) => expect(errors.get(page)).toEqual([]));

test("all source pilot families and foundations open without runtime failures",async ({page}) => {
  for (const [id,title] of [
    ["overview","حساب‌های روزانه، ساده و روشن"],["brand-logo","همان نشان آشنا"],
    ["brand-colors","روشن، مرتب و خوانا"],["font-families","خواندن آسان، عددهای مرتب"],
    ["layout-spacing","فاصلهٔ کافی برای دست و چشم"],["buttons","دکمه‌های واضح، کارهای مشخص"],
    ["fields","فرم‌هایی که راهنمایی می‌کنند"],["cards","حساب‌های مهم، در یک نگاه"],
    ["badges","وضعیت‌ها با نام، نه فقط رنگ"],["tables","جدول خوانا، بدون حذف اطلاعات"],
  ]) {
    await page.goto(`./#page=${id}`);
    await expect(page.getByRole("heading",{name:new RegExp(title)})).toBeVisible();
    await expect(page.locator(`nav a[href="#page=${id}"]`)).toHaveAttribute("aria-current","page");
  }
});

test("native buttons preserve click, disabled, keyboard, link and size contracts",async ({page}) => {
  await page.goto("./#page=buttons");
  const primary = page.getByRole("button",{name:"ثبت موتر جدید",exact:true});
  await primary.focus();
  await expect(primary).toBeFocused();
  await expect(primary).toHaveCSS("outline-style","solid");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("هیچ موتری ثبت نشد");
  await expect(page.getByRole("button",{name:"در انتظار دسترسی"})).toBeDisabled();
  await page.getByRole("button",{name:"تنظیمات نمونه"}).click();
  await expect(page.getByRole("status")).toContainText("تنظیمات نمونه انتخاب شد");
  for (const button of await page.locator("main .ga-button").all()) {
    const small = await button.evaluate(e => e.classList.contains("btn-sm"));
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(small ? 46 : 52);
  }
  await page.getByRole("link",{name:"دیدن رنگ‌ها",exact:true}).click();
  await expect(page.getByRole("heading",{name:"روشن، مرتب و خوانا"})).toBeVisible();
});

test("native form controls preserve labels, editing, selection and submit",async ({page}) => {
  await page.goto("./#page=fields");
  const title = page.getByLabel("شرح مصرف",{exact:true});
  await expect(title).toHaveCSS("font-size","17px");
  expect((await title.boundingBox()).height).toBeGreaterThanOrEqual(52);
  await title.fill("مصرف نمونه");
  await expect(title).toHaveValue("مصرف نمونه");
  await page.getByLabel("نوع مصرف",{exact:true}).selectOption("daily");
  await expect(page.getByLabel("نوع مصرف",{exact:true})).toHaveValue("daily");
  await page.getByRole("checkbox").check();
  await page.getByLabel("یادداشت",{exact:true}).fill("بدون ارتباط با حساب‌های واقعی");
  await page.getByRole("button",{name:"بررسی نمونه"}).click();
  await expect(page.getByRole("status")).toContainText("هیچ تراکنشی");
  await expect(page.getByLabel("مبلغ مصرف",{exact:true})).toHaveAttribute("aria-invalid","true");
  await expect(page.getByLabel("خانهٔ غیرفعال")).toBeDisabled();
  await expect(page.getByLabel("فقط خواندنی")).toHaveAttribute("readonly","");
  await page.getByRole("checkbox").uncheck();
  await expect(page.getByLabel("یادداشت",{exact:true})).toHaveCount(0);
});

test("financial table keeps columns, formatted values and local actions",async ({page}) => {
  await page.goto("./#page=tables");
  await expect(page.getByRole("columnheader")).toHaveCount(6);
  await expect(page.getByRole("row")).toHaveCount(4);
  await expect(page.locator("thead th").first()).toHaveCSS("position","sticky");
  const numeric = page.locator(".number-col").first();
  await expect(numeric).toHaveText("12,500");
  await expect(numeric).toHaveCSS("direction","ltr");
  await expect(numeric).toHaveCSS("text-align","left");
  await expect(numeric).toHaveCSS("font-family",/JetBrains Mono/);
  await page.getByRole("button",{name:"مشاهده موتر نمونه AF-1024",exact:true}).click();
  await expect(page.getByRole("status")).toContainText("AF-1024");
});

test("all badge variants, card tones and light/dark rendering remain available",async ({page}) => {
  await page.goto("./#page=badges");
  await expect(page.locator(".stage-tag")).toHaveCount(5);
  await expect(page.locator(".sync-badge")).toHaveCount(3);
  await page.getByRole("button",{name:"حالت تیره",exact:true}).click();
  await expect(page.locator("html")).toHaveClass("dark");
  await expect(page.getByRole("button",{name:"حالت تیره",exact:true})).toHaveAttribute("aria-pressed","true");
  const darkBg = await page.locator("body").evaluate(e => getComputedStyle(e).backgroundColor);
  await page.getByRole("button",{name:"حالت روشن",exact:true}).click();
  await expect(page.locator("html")).not.toHaveClass("dark");
  expect(await page.locator("body").evaluate(e => getComputedStyle(e).backgroundColor)).not.toBe(darkBg);
  await page.goto("./#page=cards");
  await expect(page.locator(".ga-metric")).toHaveCount(3);
  await expect(page.locator('[data-tone="expense"]')).toHaveCount(1);
  await expect(page.locator(".ga-metric-unit").first()).toHaveText("افغانی");
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("./#page=buttons");
  await expect(page.getByRole("button",{name:"ثبت موتر جدید",exact:true})).toHaveCSS("transition-duration","0s");
});

test("revised overview combines the five families with working, isolated sample controls",async ({page}) => {
  await page.goto("./#page=overview");
  await expect(page.locator(".ga-metric")).toHaveCount(3);
  await expect(page.getByRole("columnheader")).toHaveCount(6);
  await expect(page.getByRole("row")).toHaveCount(4);
  await expect(page.locator(".overview-side-samples .stage-tag")).toHaveCount(5);
  await expect(page.locator(".overview-side-samples .sync-badge")).toHaveCount(3);
  const search = page.getByLabel("جستجوی موترهای نمونه",{exact:true});
  const stage = page.getByLabel("فیلتر مرحله",{exact:true});
  await search.fill("af-1024");
  await expect(page.getByRole("row")).toHaveCount(2);
  await stage.selectOption("customs");
  await expect(page.getByText("موتر نمونه‌ای با این مشخصات پیدا نشد.",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"پاک‌کردن فیلترها"}).click();
  await expect(search).toHaveValue("");
  await expect(stage).toHaveValue("all");
  await expect(page.getByRole("row")).toHaveCount(4);
  await stage.selectOption("border");
  await expect(page.getByRole("row")).toHaveCount(2);
  await stage.selectOption("all");
  const title = page.getByLabel("شرح مصرف",{exact:true});
  await page.getByRole("button",{name:"بررسی فرم نمونه",exact:true}).click();
  expect(await title.evaluate(e => e.validity.valueMissing)).toBe(true);
  await title.fill("کرایهٔ نمونه");
  await page.getByLabel("مبلغ — افغانی",{exact:true}).fill("820");
  await page.getByRole("button",{name:"بررسی فرم نمونه",exact:true}).click();
  await expect(page.locator(".workbench-feedback")).toContainText("هیچ تراکنشی");
  await expect(page.getByRole("row")).toHaveCount(4);
  await expect(page.locator('.ga-metric[data-tone="income"]')).toContainText("12,500");
  await page.getByRole("button",{name:"مشاهده موتر نمونه AF-1024",exact:true}).click();
  await expect(page.locator(".workbench-feedback")).toContainText("AF-1024");
});

test("phone and laptop layouts do not overflow; phone tables stay internally scrollable",async ({page}) => {
  for (const width of [360,390,768,1366,1440]) {
    await page.setViewportSize({width,height:900});
    for (const id of ["overview","fields","tables"]) {
      await page.goto(`./#page=${id}`);
      await expect(page.locator("main h1, main h2").first()).toBeVisible();
      const dimensions = await page.evaluate(() => ({doc:document.documentElement.scrollWidth,viewport:window.innerWidth}));
      expect(dimensions.doc,`${id} at ${width}px`).toBeLessThanOrEqual(dimensions.viewport + 1);
      if (width >= 880) await expect(page.locator(".mobile-menu-toggle")).toBeHidden();
    }
    if (width < 600) {
      const region = page.getByRole("region",{name:"موترهای نمونه؛ قابل پیمایش افقی"});
      const sizes = await region.evaluate(e => ({client:e.clientWidth,scroll:e.scrollWidth}));
      expect(sizes.scroll).toBeGreaterThan(sizes.client);
      await region.focus();
      await page.keyboard.press("ArrowLeft");
      await page.waitForTimeout(150);
      expect(Math.abs(await region.evaluate(e => e.scrollLeft))).toBeGreaterThan(0);
    }
    if (width < 880) {
      for (const control of await page.locator(".browser-topbar button").all()) {
        expect((await control.boundingBox()).height).toBeGreaterThanOrEqual(44);
      }
      await page.getByRole("button",{name:"فهرست اجزا",exact:true}).click();
      await expect(page.locator(".browser-sidebar")).toBeVisible();
      expect((await page.locator(".browser-sidebar").boundingBox()).y).toBeGreaterThanOrEqual(76);
      await page.keyboard.press("Escape");
      await expect(page.locator(".browser-sidebar")).toBeHidden();
      await expect(page.getByRole("button",{name:"فهرست اجزا",exact:true})).toBeFocused();
      await page.getByRole("button",{name:"فهرست اجزا",exact:true}).click();
      await page.getByRole("link",{name:"کارت‌های حساب",exact:false}).click();
      await expect(page.getByRole("heading",{name:"حساب‌های مهم، در یک نگاه"})).toBeVisible();
    }
  }
});

test("chunk 2 stories open from navigation",async ({page}) => {
  for (const [id,title] of [["dialogs","پنجره‌های ثبت و ویرایش"],["navigation","رفتن میان بخش‌های برنامه"],
    ["toasts","پیام‌های کوتاه پس از هر کار"],["empty-states","وقتی هنوز چیزی نیست"]]) {
    await page.goto(`./#page=${id}`);
    await expect(page.getByRole("heading",{name:new RegExp(title)})).toBeVisible();
    await expect(page.locator(`nav a[href="#page=${id}"]`)).toHaveAttribute("aria-current","page");
  }
});

test("dialog opens, closes by close/Escape/backdrop, returns focus and scrolls its body",async ({page}) => {
  await page.setViewportSize({width:390,height:560});
  await page.goto("./#page=dialogs");
  const trigger = page.getByRole("button",{name:"باز کردن پنجرهٔ نمونه"});
  const dialog = page.getByRole("dialog",{name:"ثبت موتر نمونه"});
  await expect(dialog).toBeHidden();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("button",{name:"بستن"})).toBeFocused();
  const body = dialog.locator(".modal-body");
  expect(await body.evaluate(e => e.scrollHeight > e.clientHeight)).toBe(true);
  await expect(dialog.getByRole("button",{name:"ذخیرهٔ نمونه"})).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.mouse.click(4,4);
  await expect(dialog).toBeHidden();
  await trigger.click();
  await dialog.getByRole("button",{name:"لغو"}).click();
  await expect(page.getByRole("status").first()).toContainText("چیزی ذخیره نشد");
});

test("navigation exposes every view and moves current state",async ({page}) => {
  await page.goto("./#page=navigation");
  const nav = page.getByRole("navigation",{name:"بخش‌های برنامه (نمونه)"});
  await expect(nav.getByRole("link")).toHaveCount(8);
  await expect(nav.getByRole("link",{name:"داشبورد موترها"})).toHaveAttribute("aria-current","page");
  for (const name of ["حواله‌ها","حساب غفران و سهم شرکا","دفتر جان محمد صراف","حساب مشتریان","دفتر روزانه","تاریخچه تغییرات","راهنمای استفاده"]) {
    await nav.getByRole("link",{name,exact:true}).click();
    await expect(nav.getByRole("link",{name,exact:true})).toHaveAttribute("aria-current","page");
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  }
});

test("toasts appear only on request, keep types and clean up",async ({page}) => {
  await page.clock.install();
  await page.goto("./#page=toasts");
  const container = page.locator(".toast-container");
  await expect(container.locator(".toast")).toHaveCount(0);
  await page.getByRole("button",{name:"پیام اطلاع"}).click();
  await page.getByRole("button",{name:"پیام موفقیت"}).click();
  await page.getByRole("button",{name:"پیام خطا"}).click();
  await expect(container.locator(".toast-info")).toContainText("هنوز با سرور همگام نشده");
  await expect(container.locator(".toast-success")).toHaveCount(1);
  await expect(container.locator(".toast-error")).toHaveCount(1);
  await page.clock.runFor(4100);
  await expect(container.locator(".toast")).toHaveCount(0);
});

test("empty states cover no records and no matches with working actions",async ({page}) => {
  await page.goto("./#page=empty-states");
  await expect(page.getByRole("heading",{name:"هیچ موتری ثبت نشده است"})).toBeVisible();
  await page.getByRole("button",{name:"ثبت اولین موتر"}).click();
  await expect(page.locator("main").getByRole("status")).toContainText("چیزی ثبت نشد");
  await expect(page.getByRole("heading",{name:"نتیجه‌ای پیدا نشد"})).toBeVisible();
  await page.getByRole("button",{name:"پاک کردن جستجو"}).click();
  await expect(page.getByLabel("جستجوی نمونه")).toHaveValue("");
  await page.getByLabel("جستجوی نمونه").fill("کابل");
  await expect(page.getByText("۴۲۸۷۹ کابل")).toBeVisible();
});
