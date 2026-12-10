import {
  ACCOUNTING_FLASHCARDS,
  ACCOUNTING_QUIZ_QUESTIONS,
  DAILY_NEW_CARD_LIMIT,
  FLASHCARD_HISTORY_KEY,
  FLASHCARD_PROGRESS_KEY,
  fisherYatesShuffle,
  getDifficultyLabel,
  getDueFlashcards,
  getStudyDateKey,
  getStudyStreak,
  scheduleFlashcardReview,
} from './flashcards-domain.js';

const TYPE_LABELS = {
  basic: 'پرسش و پاسخ',
  cloze: 'جای خالی',
  reversed: 'برعکس',
  application: 'کاربردی',
};

export function createTrainingService({
  documentRef = document,
  storage = localStorage,
  now = () => Date.now(),
  random = Math.random,
} = {}) {
  let initialized = false;
  let handlersAttached = false;
  let mode = 'cards';
  let review = { topic: 'all', queue: [], index: 0, flipped: false, reviewed: 0, correct: 0 };
  let quiz = { topic: 'all', queue: [], index: 0, correct: 0, answered: false, selected: null, lastTopic: 'all' };

  const byId = (id) => documentRef.getElementById(id);
  const readObject = (key) => {
    try {
      const value = JSON.parse(storage.getItem(key) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch {
      return {};
    }
  };
  const writeObject = (key, value) => {
    try {
      storage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      const notice = byId('trainingStorageNotice');
      if (notice) {
        notice.hidden = false;
        notice.textContent = 'ذخیرهٔ پیشرفت تمرین در دستگاه ممکن نشد. فضای ذخیره‌سازی را بررسی کنید.';
      }
      return false;
    }
  };
  const selectedTopic = (id) => byId(id)?.value || 'all';
  const currentCard = () => review.queue[review.index] || null;
  const currentQuestion = () => quiz.queue[quiz.index] || null;

  function populateTopics() {
    const topics = [...new Set(ACCOUNTING_FLASHCARDS.map((card) => card.topic))].sort((a, b) => a.localeCompare(b));
    for (const id of ['trainingTopicFilter', 'trainingQuizTopicFilter']) {
      const select = byId(id);
      if (!select || select.options.length) continue;
      select.add(new Option('همهٔ موضوع‌ها', 'all'));
      for (const topic of topics) select.add(new Option(topic, topic));
    }
  }

  function startReviewSession(topic = selectedTopic('trainingTopicFilter')) {
    const progress = readObject(FLASHCARD_PROGRESS_KEY);
    const history = readObject(FLASHCARD_HISTORY_KEY);
    const today = history[getStudyDateKey(now())] || {};
    review = {
      topic,
      queue: getDueFlashcards(ACCOUNTING_FLASHCARDS, progress, {
        now: now(),
        topic,
        newCardsReviewedToday: Number(today.newReviewed) || 0,
        newCardLimit: DAILY_NEW_CARD_LIMIT,
        random,
      }),
      index: 0,
      flipped: false,
      reviewed: 0,
      correct: 0,
    };
    render();
  }

  function startQuiz(topic = selectedTopic('trainingQuizTopicFilter')) {
    const questions = ACCOUNTING_QUIZ_QUESTIONS.filter((item) => topic === 'all' || item.topic === topic);
    quiz = {
      topic,
      queue: fisherYatesShuffle(questions, random),
      index: 0,
      correct: 0,
      answered: false,
      selected: null,
      lastTopic: topic,
    };
    renderQuiz();
  }

  function renderStats() {
    const progress = readObject(FLASHCARD_PROGRESS_KEY);
    const history = readObject(FLASHCARD_HISTORY_KEY);
    const today = history[getStudyDateKey(now())] || {};
    const allDue = getDueFlashcards(ACCOUNTING_FLASHCARDS, progress, {
      now: now(),
      topic: review.topic,
      newCardsReviewedToday: Number(today.newReviewed) || 0,
      newCardLimit: DAILY_NEW_CARD_LIMIT,
      random: () => 0,
    });
    byId('trainingReviewedCount').textContent = String(review.reviewed);
    byId('trainingSessionAccuracy').textContent = review.reviewed
      ? `درست: ${Math.round((review.correct / review.reviewed) * 100)}٪`
      : 'در این نشست';
    byId('trainingDueCount').textContent = String(allDue.length);
    byId('trainingStreak').textContent = String(getStudyStreak(history, getStudyDateKey(now())));
  }

  function renderReviewCard() {
    const card = currentCard();
    const empty = byId('trainingCardEmpty');
    const front = byId('trainingCardFront');
    const back = byId('trainingCardBack');
    const flip = byId('btnFlipTrainingCard');
    const skip = byId('btnSkipTrainingCard');
    const gradeActions = byId('trainingGradeActions');
    const details = [
      byId('trainingCardTopic'),
      byId('trainingCardType'),
      byId('trainingCardDifficulty'),
      byId('trainingCardCounter'),
    ];
    if (!card) {
      for (const item of details) if (item) item.hidden = true;
      front.hidden = true;
      back.hidden = true;
      empty.hidden = false;
      flip.disabled = true;
      skip.disabled = true;
      gradeActions.hidden = true;
      byId('trainingLeechBadge').hidden = true;
      return;
    }
    const progress = readObject(FLASHCARD_PROGRESS_KEY)[card.id] || {};
    for (const item of details) if (item) item.hidden = false;
    empty.hidden = true;
    front.hidden = review.flipped;
    back.hidden = !review.flipped;
    front.textContent = card.front.replace(/\{\{c\d+::(.*?)\}\}/g, (_, answer) => review.flipped ? answer : '_____');
    back.textContent = card.back;
    byId('trainingCardTopic').textContent = card.topic;
    byId('trainingCardType').textContent = TYPE_LABELS[card.type] || TYPE_LABELS.basic;
    byId('trainingCardCounter').textContent = `کارت ${review.index + 1} از ${review.queue.length}`;
    const difficulty = byId('trainingCardDifficulty');
    difficulty.textContent = getDifficultyLabel(progress);
    difficulty.className = `training-difficulty ${progress.ease < 1.8 ? 'is-hard' : progress.ease < 2.5 ? 'is-medium' : 'is-easy'}`;
    byId('trainingLeechBadge').hidden = !(progress.lapses > 4);
    flip.disabled = review.flipped;
    flip.textContent = review.flipped ? 'پاسخ را دیدید' : 'دیدن پاسخ';
    skip.disabled = false;
    gradeActions.hidden = !review.flipped;
  }

  function renderQuiz() {
    const question = currentQuestion();
    const content = byId('trainingQuizContent');
    const empty = byId('trainingQuizEmpty');
    const result = byId('trainingQuizResult');
    if (!question) {
      content.hidden = true;
      if (!quiz.queue.length) {
        empty.hidden = false;
        result.hidden = true;
      } else {
        empty.hidden = true;
        result.hidden = false;
        byId('trainingQuizScore').textContent = `${quiz.correct} پاسخ درست از ${quiz.queue.length} پرسش`;
      }
      return;
    }
    content.hidden = false;
    empty.hidden = true;
    result.hidden = true;
    byId('trainingQuizCounter').textContent = `پرسش ${quiz.index + 1} از ${quiz.queue.length}`;
    byId('trainingQuizQuestion').textContent = question.question;
    byId('trainingQuizFeedback').textContent = '';
    const choices = byId('trainingQuizChoices');
    choices.replaceChildren(...question.choices.map((choice, index) => {
      const button = documentRef.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-secondary training-quiz-choice';
      button.dataset.quizChoice = String(index);
      button.textContent = choice;
      button.disabled = quiz.answered;
      button.setAttribute('aria-pressed', String(quiz.selected === index));
      if (quiz.answered && index === question.answerIndex) button.classList.add('is-correct');
      if (quiz.answered && index === quiz.selected && index !== question.answerIndex) button.classList.add('is-wrong');
      return button;
    }));
    byId('btnNextQuizQuestion').disabled = !quiz.answered;
    byId('btnNextQuizQuestion').textContent = quiz.index === quiz.queue.length - 1 ? 'دیدن نتیجه' : 'پرسش بعدی';
    if (quiz.answered) {
      byId('trainingQuizFeedback').textContent = `${quiz.selected === question.answerIndex ? 'درست است. ' : 'پاسخ درست را ببینید. '}${question.explanation}`;
    }
  }

  function render() {
    if (!initialized) {
      populateTopics();
      initialized = true;
      startReviewSession();
      startQuiz();
    }
    renderStats();
    renderReviewCard();
  }

  function setMode(nextMode) {
    mode = nextMode;
    const cardsSelected = mode === 'cards';
    byId('flashcardModePanel').hidden = !cardsSelected;
    byId('trainingQuizPanel').hidden = cardsSelected;
    byId('btnFlashcardsMode').className = `btn ${cardsSelected ? 'btn-primary' : 'btn-secondary'} btn-sm`;
    byId('btnAccountingQuizMode').className = `btn ${cardsSelected ? 'btn-secondary' : 'btn-primary'} btn-sm`;
    byId('btnFlashcardsMode').setAttribute('aria-selected', String(cardsSelected));
    byId('btnAccountingQuizMode').setAttribute('aria-selected', String(!cardsSelected));
    if (cardsSelected) renderReviewCard();
    else if (!quiz.queue.length) startQuiz();
  }

  function flipCard() {
    if (!currentCard() || review.flipped) return;
    review.flipped = true;
    renderReviewCard();
  }

  function skipCard() {
    if (!currentCard()) return;
    review.index += 1;
    review.flipped = false;
    renderReviewCard();
  }

  function gradeCard(grade) {
    const card = currentCard();
    if (!card || !review.flipped) return;
    const progress = readObject(FLASHCARD_PROGRESS_KEY);
    const history = readObject(FLASHCARD_HISTORY_KEY);
    const isNew = !progress[card.id];
    progress[card.id] = scheduleFlashcardReview(progress[card.id], grade, now());
    const todayKey = getStudyDateKey(now());
    const today = history[todayKey] || { reviewed: 0, correct: 0, newReviewed: 0 };
    today.reviewed = (Number(today.reviewed) || 0) + 1;
    if (Number(grade) >= 3) today.correct = (Number(today.correct) || 0) + 1;
    if (isNew) today.newReviewed = (Number(today.newReviewed) || 0) + 1;
    history[todayKey] = today;
    writeObject(FLASHCARD_PROGRESS_KEY, progress);
    writeObject(FLASHCARD_HISTORY_KEY, history);
    review.reviewed += 1;
    if (Number(grade) >= 3) review.correct += 1;
    review.index += 1;
    review.flipped = false;
    renderStats();
    renderReviewCard();
  }

  function answerQuiz(event) {
    const button = event.target.closest('[data-quiz-choice]');
    const question = currentQuestion();
    if (!button || !question || quiz.answered) return;
    quiz.selected = Number(button.dataset.quizChoice);
    quiz.answered = true;
    if (quiz.selected === question.answerIndex) quiz.correct += 1;
    else quiz.lastTopic = question.topic;
    renderQuiz();
  }

  function advanceQuiz() {
    if (!quiz.answered) return;
    quiz.index += 1;
    quiz.answered = false;
    quiz.selected = null;
    renderQuiz();
  }

  function reviewQuizTopic() {
    const topic = quiz.topic === 'all' ? quiz.lastTopic : quiz.topic;
    byId('trainingTopicFilter').value = topic;
    startReviewSession(topic);
    setMode('cards');
  }

  function keyboardShortcuts(event) {
    if (byId('trainingView').hidden || mode !== 'cards') return;
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
    if (event.code === 'Space') {
      event.preventDefault();
      flipCard();
      return;
    }
    if (review.flipped && ['1', '2', '3', '4'].includes(event.key)) {
      const grade = { '1': 1, '2': 3, '3': 4, '4': 5 }[event.key];
      gradeCard(grade);
    }
  }

  function setup() {
    if (handlersAttached) return;
    handlersAttached = true;
    byId('btnFlashcardsMode').addEventListener('click', () => setMode('cards'));
    byId('btnAccountingQuizMode').addEventListener('click', () => setMode('quiz'));
    byId('trainingTopicFilter').addEventListener('change', () => startReviewSession());
    byId('trainingQuizTopicFilter').addEventListener('change', () => startQuiz());
    byId('btnFlipTrainingCard').addEventListener('click', flipCard);
    byId('btnSkipTrainingCard').addEventListener('click', skipCard);
    byId('btnRestartTrainingSession').addEventListener('click', () => startReviewSession());
    byId('trainingGradeActions').addEventListener('click', (event) => {
      const button = event.target.closest('[data-training-grade]');
      if (button) gradeCard(Number(button.dataset.trainingGrade));
    });
    byId('trainingQuizChoices').addEventListener('click', answerQuiz);
    byId('btnNextQuizQuestion').addEventListener('click', advanceQuiz);
    byId('btnReviewQuizWeakTopic').addEventListener('click', reviewQuizTopic);
    byId('btnRestartTrainingQuiz').addEventListener('click', () => startQuiz());
    documentRef.addEventListener('keydown', keyboardShortcuts);
  }

  return { render, setup };
}
