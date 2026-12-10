import { useState } from 'react';
import { motion } from 'framer-motion';
import { useSceneTimer } from '@/lib/video';

const EASE = [0.22, 1, 0.36, 1] as const;
const FIELDS = [
  ['پلیت', 'شمارهٔ پلیت'],
  ['کانتینر', 'شمارهٔ کانتینر'],
  ['مشتری', 'مشتری و شرکت حمل'],
  ['وضعیت', 'وضعیت و علت تأخیر'],
  ['مسئول', 'مسئول و اقدام بعدی'],
  ['هدف', 'تاریخ هدف'],
];

export function Scene02() {
  const [visibleRows, setVisibleRows] = useState(0);
  const [headline, setHeadline] = useState(false);
  const [focus, setFocus] = useState(false);
  useSceneTimer([
    { time: 280, callback: () => setHeadline(true) },
    { time: 550, callback: () => setVisibleRows(1) },
    { time: 1250, callback: () => setVisibleRows(2) },
    { time: 2000, callback: () => setVisibleRows(3) },
    { time: 2800, callback: () => setVisibleRows(4) },
    { time: 3550, callback: () => setVisibleRows(5) },
    { time: 3950, callback: () => setVisibleRows(6) },
    { time: 4050, callback: () => setFocus(true) },
  ]);

  return (
    <motion.section
      className="film-scene record-scene"
      initial={{ opacity: 0, scale: 0.97, clipPath: 'inset(0 0 0 18%)' }}
      animate={{ opacity: 1, scale: 1, clipPath: 'inset(0 0 0 0%)' }}
      exit={{ opacity: 0, scale: 1.045, y: -18 }}
      transition={{ duration: 0.42, ease: EASE }}
      dir="rtl"
    >
      <div className="record-grid" />
      <div className="record-composition">
        <motion.div
          className={`record-card${focus ? ' record-card-focus' : ''}`}
          initial={{ opacity: 0, rotateY: 12, scale: 0.9, x: 28 }}
          animate={{ opacity: 1, rotateY: 0, scale: focus ? 1.025 : 1, x: 0 }}
          transition={{ duration: 0.7, ease: EASE }}
        >
          <div className="record-card-head">
            <div className="record-vehicle-mark" aria-hidden="true">
              <span />
              <i />
            </div>
            <div className="record-id">
              <span className="record-label">پروندهٔ موتر</span>
              <strong>کابل · ۰۲۸</strong>
            </div>
            <div className="record-status">در حال ترخیص</div>
          </div>
          <div className="record-fields">
            {FIELDS.map(([label, value], index) => (
              <motion.div
                className={`record-field${index === 3 ? ' record-field-status' : ''}`}
                key={label}
                initial={{ opacity: 0, x: 14 }}
                animate={
                  visibleRows > index
                    ? { opacity: 1, x: 0 }
                    : { opacity: 0, x: 14 }
                }
                transition={{ duration: 0.28, ease: EASE }}
              >
                <span className="record-field-label">{label}</span>
                <span className="record-field-value">{value}</span>
                <span className="record-field-check" aria-hidden="true">✓</span>
              </motion.div>
            ))}
          </div>
          <div className="record-card-foot">
            <span>اقدام بعدی</span>
            <strong>تکمیل سند</strong>
            <span className="record-date">امروز</span>
          </div>
        </motion.div>
        <div className="record-heading">
          <motion.div
            className="film-eyebrow"
            initial={{ opacity: 0, y: 12 }}
            animate={headline ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
            transition={{ duration: 0.3 }}
          >
            پروندهٔ قابل پیگیری
          </motion.div>
          <motion.h2
            className="film-headline record-title"
            initial={{ opacity: 0, x: 25 }}
            animate={headline ? { opacity: 1, x: 0 } : { opacity: 0, x: 25 }}
            transition={{ duration: 0.5, ease: EASE }}
          >
            هر موتر،
            <br />
            یک پرونده
          </motion.h2>
          <motion.div
            className="record-underline"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: headline ? 1 : 0 }}
            transition={{ duration: 0.45, delay: 0.14 }}
          />
        </div>
      </div>
      <motion.div
        className="record-timeline"
        initial={{ scaleX: 0, opacity: 0 }}
        animate={{ scaleX: focus ? 1 : 0, opacity: focus ? 1 : 0 }}
        transition={{ duration: 0.42, delay: 0.18, ease: EASE }}
      />
    </motion.section>
  );
}
