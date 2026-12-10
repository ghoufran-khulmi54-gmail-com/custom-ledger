import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNTING_FLASHCARDS,
  ACCOUNTING_QUIZ_QUESTIONS,
  DAILY_NEW_CARD_LIMIT,
  FLASHCARD_MS_PER_DAY,
  fisherYatesShuffle,
  getDifficultyLabel,
  getDueFlashcards,
  getStudyDateKey,
  getStudyStreak,
  scheduleFlashcardReview,
} from './flashcards-domain.js';

test('accounting flashcards and quiz have real topics and linked card records', () => {
  const cardIds = new Set(ACCOUNTING_FLASHCARDS.map((card) => card.id));
  assert.ok(ACCOUNTING_FLASHCARDS.length >= 15);
  assert.ok(ACCOUNTING_QUIZ_QUESTIONS.length >= 8);
  for (const question of ACCOUNTING_QUIZ_QUESTIONS) {
    assert.ok(cardIds.has(question.cardId), question.id);
    assert.ok(question.answerIndex >= 0 && question.answerIndex < question.choices.length, question.id);
  }
  assert.ok(ACCOUNTING_FLASHCARDS.some((card) => card.type === 'cloze'));
  assert.ok(ACCOUNTING_FLASHCARDS.some((card) => card.type === 'application'));
});

test('Ghofran lesson separates accounting records from the combined AFN display', () => {
  const card = ACCOUNTING_FLASHCARDS.find((item) => item.id === 'ghofran-personal-ledger');
  const quiz = ACCOUNTING_QUIZ_QUESTIONS.find((item) => item.id === 'quiz-ghofran');
  assert.match(card.back, /دفترها و تسویه‌ها جدا می‌مانند/);
  assert.match(card.back, /مجموع افغانی/);
  assert.match(card.back, /دالر جداست/);
  assert.equal(quiz.answerIndex, 1);
  assert.match(quiz.choices[quiz.answerIndex], /دفترها جدا/);
});

test('due cards are ordered before new cards and respect daily new-card limits', () => {
  const cards = ACCOUNTING_FLASHCARDS.slice(0, 4);
  const progress = {
    [cards[1].id]: { due: 100 },
    [cards[2].id]: { due: 900 },
  };
  const result = getDueFlashcards(cards, progress, {
    now: 500,
    newCardsReviewedToday: DAILY_NEW_CARD_LIMIT - 1,
    random: () => 0.999,
  });
  assert.deepEqual(result.map((card) => card.id), [cards[1].id, cards[0].id]);
});

test('review grading follows spaced repetition intervals and lapse resets', () => {
  const firstGood = scheduleFlashcardReview({}, 4, 1_000);
  assert.equal(firstGood.interval, 1);
  assert.equal(firstGood.repetitions, 1);
  assert.equal(firstGood.due, 1_000 + FLASHCARD_MS_PER_DAY);

  const secondGood = scheduleFlashcardReview(firstGood, 5, 2_000);
  assert.equal(secondGood.interval, 6);
  assert.equal(secondGood.repetitions, 2);

  const again = scheduleFlashcardReview({ ...secondGood, interval: 6 }, 1, 3_000);
  assert.equal(again.repetitions, 0);
  assert.equal(again.interval, 1);
  assert.equal(again.lapses, 1);
});

test('review grades reject unexpected values', () => {
  assert.throws(() => scheduleFlashcardReview({}, 2), RangeError);
  assert.throws(() => scheduleFlashcardReview({}, 6), RangeError);
});

test('study date keys use Kabul day boundaries and streaks allow one missed current day', () => {
  assert.equal(getStudyDateKey(new Date('2026-11-01T20:00:00.000Z')), '2026-11-02');
  assert.equal(getStudyStreak({
    '2026-11-01': { reviewed: 4 },
    '2026-11-02': { reviewed: 2 },
  }, '2026-11-03'), 2);
});

test('difficulty label reflects the stored ease factor', () => {
  assert.equal(getDifficultyLabel({ ease: 2.7 }), 'آسان');
  assert.equal(getDifficultyLabel({ ease: 2.1 }), 'متوسط');
  assert.equal(getDifficultyLabel({ ease: 1.6 }), 'نیاز به بازبینی');
});

test('shuffle keeps every card exactly once', () => {
  const cards = ACCOUNTING_FLASHCARDS.slice(0, 5);
  const shuffled = fisherYatesShuffle(cards, () => 0.1);
  assert.equal(shuffled.length, cards.length);
  assert.deepEqual(new Set(shuffled.map((card) => card.id)), new Set(cards.map((card) => card.id)));
});
