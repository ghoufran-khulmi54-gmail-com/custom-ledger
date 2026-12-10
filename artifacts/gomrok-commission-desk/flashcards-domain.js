export const FLASHCARD_PROGRESS_KEY = 'gomrok_flashcard_progress';
export const FLASHCARD_HISTORY_KEY = 'gomrok_flashcard_history';
export const DAILY_NEW_CARD_LIMIT = 20;
export const FLASHCARD_MS_PER_DAY = 24 * 60 * 60 * 1000;

export const ACCOUNTING_FLASHCARDS = [
  {
    id: 'vehicle-net-profit',
    topic: 'مفاد موتر',
    type: 'application',
    front: 'برای سنجش مفاد خالص یک موتر، کدام مصارف از عاید همان موتر کم می‌شود؟',
    back: 'مصارف واقعی همان موتر؛ از جمله مصرف ثبت‌شده در دفتر روزانه که به همان موتر پیوند دارد.',
  },
  {
    id: 'unlinked-expense',
    topic: 'مفاد موتر',
    type: 'basic',
    front: 'آیا مصرف عمومیِ بدون پیوند به موتر از مفاد یک موتر مشخص کم می‌شود؟',
    back: 'خیر. برای کم‌شدن از مفاد موتر باید مصرف واقعی به همان موتر پیوند داشته باشد.',
  },
  {
    id: 'saraf-advance',
    topic: 'دفتر صراف',
    type: 'basic',
    front: 'پیش‌پرداخت نقدی صراف چه اثری بر مفاد خالص موتر دارد؟',
    back: 'مفاد را کم نمی‌کند؛ پیش‌پرداخت در دفتر صراف ثبت می‌شود و ماندهٔ حساب صراف را تغییر می‌دهد.',
  },
  {
    id: 'saraf-repayment',
    topic: 'دفتر صراف',
    type: 'basic',
    front: 'بازپرداخت قرض صراف را چگونه ثبت کنیم؟',
    back: 'به‌عنوان بازپرداخت در دفتر صراف؛ نه به‌عنوان مصرف تازهٔ موتر.',
  },
  {
    id: 'saraf-deduction-example',
    topic: 'حواله و نقده',
    type: 'application',
    front: 'حواله‌ها 617,530 افغانی است؛ صراف 200,660 مصرف واقعی و 115,000 پیش‌پرداخت دارد. پس از کسر صراف چه مقدار باقی می‌ماند؟',
    back: '301,870 افغانی: 617,530 − 200,660 − 115,000. مصارف سرحدی که بعداً از این نقده پرداخت شود جداگانه ثبت می‌شود.',
  },
  {
    id: 'remittance-funded-border-cost',
    topic: 'حواله و نقده',
    type: 'application',
    front: 'مصرف سرحدی از نقدهٔ حواله پرداخت شد. برای گزارش درست چه دو پیوندی لازم است؟',
    back: 'مصرف به موتر مربوط برای سنجش مفاد پیوند شود و به حوالهٔ تأمین‌کننده برای سنجش نقده نیز وصل باشد.',
  },
  {
    id: 'cost-once',
    topic: 'مفاد موتر',
    type: 'cloze',
    front: 'یک مصرف واقعی را فقط {{c1::یک‌بار}} به‌عنوان هزینه ثبت کنید.',
    back: 'ثبت همان مصرف به‌عنوان هزینهٔ موتر و دوباره به‌عنوان هزینهٔ دفتر روزانه، مفاد را نادرست کم می‌کند.',
  },
  {
    id: 'partner-shares',
    topic: 'شرکا و تسویه',
    type: 'cloze',
    front: 'تقسیم سهم شرکت: غفران {{c1::52٪}}، شریک دوم {{c2::42٪}} و شریک سوم {{c3::6٪}}.',
    back: 'سهم‌ها از مفاد خالص شرکت محاسبه می‌شوند: 52٪، 42٪ و 6٪.',
  },
  {
    id: 'partner-settlement',
    topic: 'شرکا و تسویه',
    type: 'basic',
    front: 'تسویهٔ شریک چه اثری بر ماندهٔ سهم او دارد؟',
    back: 'از سهم پرداخت‌نشدهٔ همان شریک کم می‌شود؛ مصرف عملیاتی شرکت یا هزینهٔ موتر نیست.',
  },
  {
    id: 'ghofran-personal-ledger',
    topic: 'حساب غفران',
    type: 'application',
    front: 'آیا تراکنش شخصی غفران در دفتر سهم 52٪ شرکت ثبت می‌شود؟',
    back: 'خیر. دفترها و تسویه‌ها جدا می‌مانند؛ فقط مجموع افغانی ماندهٔ شخصی و سهم پرداخت‌نشده در صفحهٔ غفران نمایش داده می‌شود. دالر جداست.',
  },
  {
    id: 'customer-account',
    topic: 'حساب مشتری',
    type: 'basic',
    front: 'ماندهٔ مشتری بر چه اساسی حساب می‌شود؟',
    back: 'فاکتورهای جداگانه و پرداخت‌های پیوندشده به همان فاکتورها؛ نه مجموع حوالهٔ موتر.',
  },
  {
    id: 'receipt-history',
    topic: 'حواله و نقده',
    type: 'basic',
    front: 'اگر رسید دریافت پول از صراف ثبت نشده باشد، ماندهٔ قابل‌خرج حواله را چگونه نشان بدهیم؟',
    back: 'رسید تاریخی را حدس نمی‌زنیم؛ دریافت فقط وقتی از نقده کم می‌شود که واقعاً ثبت شده باشد.',
  },
  {
    id: 'currency-separation',
    topic: 'ارز',
    type: 'basic',
    front: 'ماندهٔ افغانی و دالر را در دفترهای غفران یا صراف چگونه جمع کنیم؟',
    back: 'جداگانه نگه می‌داریم؛ بدون نرخ تأییدشده، ارزها را تبدیل یا با هم جمع نمی‌کنیم.',
  },
  {
    id: 'reverse-unpaid-share',
    topic: 'شرکا و تسویه',
    type: 'reversed',
    front: 'سهمی که شریک هنوز دریافت نکرده است',
    back: 'سهم پرداخت‌نشده؛ تسویهٔ تازه از همین مانده کم می‌شود.',
  },
  {
    id: 'reverse-linked-expense',
    topic: 'مفاد موتر',
    type: 'reversed',
    front: 'شرط کم‌شدن مصرف از مفاد یک موتر',
    back: 'مصرف واقعی باشد و به همان موتر پیوند داشته باشد.',
  },
  {
    id: 'equal-allocation',
    topic: 'تسویهٔ موتر',
    type: 'application',
    front: 'یک حواله میان چند موتر تقسیم است و مبلغ واقعی هر موتر معلوم نیست. قاعدهٔ ثبت چیست؟',
    back: 'مصرف یا دریافت را مساوی میان موترها پخش می‌کنیم و سهم هر موتر را از مبلغ قابل‌تسویهٔ خودش بیشتر نمی‌کنیم.',
  },
  {
    id: 'offline-record',
    topic: 'همگام‌سازی',
    type: 'basic',
    front: 'اگر هنگام ثبت اینترنت قطع باشد، با ثبت محلی چه کنیم؟',
    back: 'ثبت را در همین دستگاه نگه می‌داریم و در صف همگام‌سازی می‌گذاریم؛ پس از برگشت اینترنت دوباره ارسال می‌شود.',
  },
  {
    id: 'shamsi-date',
    topic: 'ثبت روزانه',
    type: 'basic',
    front: 'تاریخ ثبت در صفحه چگونه وارد می‌شود و در پایگاه داده چگونه نگهداری می‌شود؟',
    back: 'کاربر تاریخ هجری شمسی را می‌بیند و وارد می‌کند؛ برنامه مقدار استاندارد تاریخ را برای ذخیره و همگام‌سازی نگه می‌دارد.',
  },
];

export const ACCOUNTING_QUIZ_QUESTIONS = [
  {
    id: 'quiz-profit',
    topic: 'مفاد موتر',
    cardId: 'vehicle-net-profit',
    question: 'کدام مورد از مفاد یک موتر کم می‌شود؟',
    choices: [
      'هر مصرف عمومی شرکت',
      'مصرف واقعی پیوندشده به همان موتر',
      'بازپرداخت قرض صراف',
      'تسویهٔ سهم شریک',
    ],
    answerIndex: 1,
    explanation: 'فقط هزینهٔ واقعی مرتبط با همان موتر، مفاد موتر را کاهش می‌دهد.',
  },
  {
    id: 'quiz-advance',
    topic: 'دفتر صراف',
    cardId: 'saraf-advance',
    question: 'پیش‌پرداخت نقدی صراف در کدام حساب ثبت می‌شود؟',
    choices: ['هزینهٔ موتر', 'دفتر صراف', 'فاکتور مشتری', 'تسویهٔ سهم شریک'],
    answerIndex: 1,
    explanation: 'پیش‌پرداخت بدهی/ماندهٔ صراف را تغییر می‌دهد، نه مفاد موتر را.',
  },
  {
    id: 'quiz-cash',
    topic: 'حواله و نقده',
    cardId: 'saraf-deduction-example',
    question: 'پس از کسر 200,660 مصرف و 115,000 پیش‌پرداخت از 617,530، چه‌قدر می‌ماند؟',
    choices: ['301,870', '416,870', '502,530', '617,530'],
    answerIndex: 0,
    explanation: '617,530 منهای 200,660 و 115,000 برابر 301,870 افغانی است.',
  },
  {
    id: 'quiz-shares',
    topic: 'شرکا و تسویه',
    cardId: 'partner-shares',
    question: 'سهم‌های ثابت شرکا کدام است؟',
    choices: ['50٪، 40٪، 10٪', '52٪، 42٪، 6٪', '52٪، 40٪، 8٪', '60٪، 34٪، 6٪'],
    answerIndex: 1,
    explanation: 'سهم‌های مورد استفاده 52٪، 42٪ و 6٪ است.',
  },
  {
    id: 'quiz-payout',
    topic: 'شرکا و تسویه',
    cardId: 'partner-settlement',
    question: 'تسویهٔ سهم شریک چه چیزی را کم می‌کند؟',
    choices: ['مصارف موتر', 'فاکتور مشتری', 'سهم پرداخت‌نشدهٔ همان شریک', 'پول حوالهٔ صراف'],
    answerIndex: 2,
    explanation: 'تسویهٔ شریک فقط ماندهٔ سهم همان شریک را کم می‌کند.',
  },
  {
    id: 'quiz-ghofran',
    topic: 'حساب غفران',
    cardId: 'ghofran-personal-ledger',
    question: 'کدام جمله دربارهٔ حساب شخصی غفران درست است؟',
    choices: [
      'تراکنش‌ها با سهم شرکت یکی می‌شوند',
      'دفترها جدا هستند؛ فقط مجموع افغانی نمایشی است',
      'دالر هم به مجموع افغانی افزوده می‌شود',
      'تسویهٔ شریک مصرف شخصی است',
    ],
    answerIndex: 1,
    explanation: 'سابقهٔ شخصی، سهم شرکت و تسویه جدا می‌مانند؛ دالر نیز با افغانی جمع نمی‌شود.',
  },
  {
    id: 'quiz-customer',
    topic: 'حساب مشتری',
    cardId: 'customer-account',
    question: 'ماندهٔ مشتری از کدام مرجع محاسبه می‌شود؟',
    choices: ['حوالهٔ موتر', 'فاکتور و پرداخت‌های همان فاکتور', 'دفتر صراف', 'سهم شریک'],
    answerIndex: 1,
    explanation: 'حساب مشتری مستقل از حواله و سهم شرکا است.',
  },
  {
    id: 'quiz-currency',
    topic: 'ارز',
    cardId: 'currency-separation',
    question: 'اگر نرخ تبدیل تأیید نشده باشد، با AFN و USD چه می‌کنیم؟',
    choices: ['جمع می‌کنیم', 'USD را حذف می‌کنیم', 'جداگانه نگه می‌داریم', 'هر دو را AFN حساب می‌کنیم'],
    answerIndex: 2,
    explanation: 'هر ارز مستقل گزارش می‌شود تا نرخ تأیید شود.',
  },
  {
    id: 'quiz-offline',
    topic: 'همگام‌سازی',
    cardId: 'offline-record',
    question: 'ثبت آفلاین چه زمانی از دستگاه حذف شود؟',
    choices: [
      'همان لحظهٔ ثبت',
      'پس از تأیید ذخیرهٔ محلی و همگام‌سازی موفق',
      'با بستن صفحه',
      'بعد از یک روز',
    ],
    answerIndex: 1,
    explanation: 'تا رسیدن تأیید همگام‌سازی، نسخهٔ محلی باید محفوظ بماند.',
  },
];

export function fisherYatesShuffle(items, random = Math.random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

export function getStudyDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kabul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type) => parts.find((entry) => entry.type === type)?.value || '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function getDueFlashcards(cards, progress, {
  now = Date.now(),
  topic = 'all',
  newCardsReviewedToday = 0,
  newCardLimit = DAILY_NEW_CARD_LIMIT,
  random = Math.random,
} = {}) {
  const matching = cards.filter((card) => topic === 'all' || card.topic === topic);
  const due = [];
  const unseen = [];
  for (const card of matching) {
    const saved = progress[card.id];
    if (!saved) unseen.push(card);
    else if (!Number.isFinite(saved.due) || saved.due <= now) due.push(card);
  }
  due.sort((left, right) => (progress[left.id]?.due || 0) - (progress[right.id]?.due || 0));
  const remainingNew = Math.max(0, newCardLimit - newCardsReviewedToday);
  return [...due, ...fisherYatesShuffle(unseen, random).slice(0, remainingNew)];
}

export function scheduleFlashcardReview(previous = {}, grade, now = Date.now()) {
  const quality = Number(grade);
  if (![1, 3, 4, 5].includes(quality)) throw new RangeError('Grade must be 1, 3, 4, or 5.');
  const oldEase = Number.isFinite(previous.ease) ? previous.ease : 2.5;
  const oldRepetitions = Number.isInteger(previous.repetitions) ? previous.repetitions : 0;
  const oldInterval = Number.isFinite(previous.interval) ? previous.interval : 0;
  let ease = oldEase + 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02);
  ease = Math.max(1.3, ease);
  const repetitions = quality < 3 ? 0 : oldRepetitions + 1;
  const interval = quality < 3
    ? 1
    : oldRepetitions === 0
      ? 1
      : oldRepetitions === 1
        ? 6
        : Math.max(1, Math.round(oldInterval * ease));
  const lapses = (Number.isInteger(previous.lapses) ? previous.lapses : 0) + (quality === 1 ? 1 : 0);
  return {
    repetitions,
    ease,
    interval,
    due: now + interval * FLASHCARD_MS_PER_DAY,
    lapses,
    lastGrade: quality,
    lastReviewed: now,
  };
}

export function getStudyStreak(history, today = getStudyDateKey()) {
  const activity = (key) => Number(history?.[key]?.reviewed) > 0;
  let cursor = today;
  if (!activity(cursor)) {
    const previous = new Date(`${cursor}T12:00:00Z`);
    previous.setUTCDate(previous.getUTCDate() - 1);
    cursor = previous.toISOString().slice(0, 10);
  }
  let streak = 0;
  while (activity(cursor)) {
    streak += 1;
    const previous = new Date(`${cursor}T12:00:00Z`);
    previous.setUTCDate(previous.getUTCDate() - 1);
    cursor = previous.toISOString().slice(0, 10);
  }
  return streak;
}

export function getDifficultyLabel(progress = {}) {
  const ease = Number.isFinite(progress.ease) ? progress.ease : 2.5;
  if (ease >= 2.5) return 'آسان';
  if (ease >= 1.8) return 'متوسط';
  return 'نیاز به بازبینی';
}
