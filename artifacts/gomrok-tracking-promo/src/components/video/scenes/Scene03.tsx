import { useState } from 'react';
import { motion } from 'framer-motion';
import { useSceneTimer } from '@/lib/video';

const EASE = [0.22, 1, 0.36, 1] as const;
const TASKS = [
  ['سند ناقص', 'گواهی'],
  ['مسئول', 'تیم ترخیص'],
  ['اقدام بعدی', 'تکمیل سند'],
  ['تاریخ هدف', 'امروز'],
];

export function Scene03() {
  const [activeTask, setActiveTask] = useState(-1);
  const [pathReady, setPathReady] = useState(false);
  const [headline, setHeadline] = useState(false);
  useSceneTimer([
    { time: 260, callback: () => setHeadline(true) },
    { time: 650, callback: () => setActiveTask(0) },
    { time: 1800, callback: () => setActiveTask(1) },
    { time: 2950, callback: () => setActiveTask(2) },
    { time: 4200, callback: () => setActiveTask(3) },
    { time: 4350, callback: () => setPathReady(true) },
  ]);

  return (
    <motion.section
      className="film-scene documents-scene"
      initial={{ opacity: 0, y: 20, clipPath: 'inset(0 0 16% 0)' }}
      animate={{ opacity: 1, y: 0, clipPath: 'inset(0 0 0% 0)' }}
      exit={{ opacity: 0, y: -18, scale: 1.025 }}
      transition={{ duration: 0.42, ease: EASE }}
      dir="rtl"
    >
      <div className="paper-surface" />
      <motion.h2
        className="film-headline document-title"
        initial={{ opacity: 0, y: -18 }}
        animate={headline ? { opacity: 1, y: 0 } : { opacity: 0, y: -18 }}
        transition={{ duration: 0.45, ease: EASE }}
      >
        از توقف تا اقدام
      </motion.h2>
      <div className="document-composition">
        <motion.div
          className="paper-back paper-back-one"
          initial={{ rotate: 7, x: 36, y: 22 }}
          animate={{ rotate: 4, x: 18, y: 12 }}
          transition={{ duration: 0.65, ease: EASE }}
        />
        <motion.div
          className="paper-back paper-back-two"
          initial={{ rotate: -7, x: -38, y: -10 }}
          animate={{ rotate: -3, x: -18, y: -4 }}
          transition={{ duration: 0.65, ease: EASE }}
        />
        <motion.div
          className={`document-sheet${pathReady ? ' document-sheet-active' : ''}`}
          initial={{ opacity: 0, scale: 0.88, rotate: -2 }}
          animate={{ opacity: 1, scale: pathReady ? 1.02 : 1, rotate: 0, x: pathReady ? -10 : 0 }}
          transition={{ duration: 0.7, ease: EASE }}
        >
          <div className="sheet-topline">
            <span>پروندهٔ ترخیص</span>
            <span className="sheet-page-number">۰۱ / ۰۳</span>
          </div>
          <div className="sheet-placeholder">
            <span className="sheet-seal">گ</span>
            <span className="sheet-line sheet-line-long" />
            <span className="sheet-line sheet-line-short" />
          </div>
          <div className="sheet-stamp">نیاز به تکمیل</div>
          <div className="sheet-rule" />
          <div className="sheet-bottom">
            <span>دسته‌بندی اسناد</span>
            <span className="sheet-doc-count">۰۲ سند</span>
          </div>
        </motion.div>
        <div className="document-task-list">
          {TASKS.map(([label, value], index) => (
            <motion.div
              key={label}
              className={`document-task${activeTask >= index ? ' document-task-active' : ''}`}
              initial={{ opacity: 0, x: 24 }}
              animate={
                activeTask >= index
                  ? { opacity: 1, x: 0 }
                  : { opacity: 0, x: 24 }
              }
              transition={{ duration: 0.32, ease: EASE }}
            >
              <span className="task-index">۰{index + 1}</span>
              <span className="task-copy">
                <span>{label}</span>
                <strong>{value}</strong>
              </span>
            </motion.div>
          ))}
        </div>
      </div>
      <motion.div
        className="document-path"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: pathReady ? 1 : 0 }}
        transition={{ duration: 0.48, ease: EASE }}
      >
        <span className="document-path-dot" />
        <span className="document-path-dot" />
        <span className="document-path-dot" />
      </motion.div>
    </motion.section>
  );
}
