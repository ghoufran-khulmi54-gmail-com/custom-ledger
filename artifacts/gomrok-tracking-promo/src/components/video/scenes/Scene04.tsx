import { useState } from 'react';
import { motion } from 'framer-motion';
import { useSceneTimer } from '@/lib/video';

const EASE = [0.22, 1, 0.36, 1] as const;

export function Scene04() {
  const [reveal, setReveal] = useState(0);
  const [privacy, setPrivacy] = useState(false);
  const [fold, setFold] = useState(false);
  useSceneTimer([
    { time: 260, callback: () => setReveal(1) },
    { time: 900, callback: () => setReveal(2) },
    { time: 1750, callback: () => setReveal(3) },
    { time: 2500, callback: () => setPrivacy(true) },
    { time: 3550, callback: () => setFold(true) },
  ]);

  return (
    <motion.section
      className="film-scene finance-scene"
      initial={{ opacity: 0, scale: 0.98, clipPath: 'inset(0 18% 0 0)' }}
      animate={{ opacity: 1, scale: 1, clipPath: 'inset(0 0% 0 0)' }}
      exit={{ opacity: 0, scale: 1.045, x: 18 }}
      transition={{ duration: 0.42, ease: EASE }}
      dir="rtl"
    >
      <div className="finance-title-wrap">
        <motion.div
          className="film-eyebrow"
          initial={{ opacity: 0, y: 12 }}
          animate={reveal > 0 ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
          transition={{ duration: 0.3 }}
        >
          دید روشن، اطلاعات امن
        </motion.div>
        <motion.h2
          className="film-headline finance-title"
          initial={{ opacity: 0, y: 18 }}
          animate={reveal > 0 ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 }}
          transition={{ duration: 0.45, ease: EASE }}
        >
          شفافیت هزینه،
          <br />
          بدون افشای اطلاعات شخصی
        </motion.h2>
      </div>
      <div className="finance-panels">
        <motion.div
          className={`manager-panel${fold ? ' manager-panel-fold' : ''}`}
          initial={{ opacity: 0, x: 34, rotateY: -5 }}
          animate={{
            opacity: fold ? 0.76 : 1,
            x: fold ? 10 : 0,
            rotateY: fold ? -3 : 0,
            scale: fold ? 0.96 : 1,
          }}
          transition={{ duration: 0.6, ease: EASE }}
        >
          <div className="panel-kicker">نمای مدیر</div>
          <div className="manager-amount-label">کارمزد پرونده</div>
          <motion.div
            className="manager-progress"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: reveal > 1 ? 1 : 0 }}
            transition={{ duration: 0.78, ease: EASE }}
          >
            <span />
          </motion.div>
          <div className="manager-progress-labels">
            <span>جمع‌شده</span>
            <span>باقی‌مانده</span>
          </div>
          <div className="manager-release">
            <span className="release-dot" />
            پس از ترخیص
          </div>
        </motion.div>
        <motion.div
          className={`public-panel${fold ? ' public-panel-fold' : ''}`}
          initial={{ opacity: 0, x: -34, rotateY: 5 }}
          animate={{
            opacity: fold ? 0.76 : 1,
            x: fold ? -10 : 0,
            rotateY: fold ? 3 : 0,
            scale: fold ? 0.96 : 1,
          }}
          transition={{ duration: 0.6, delay: 0.1, ease: EASE }}
        >
          <div className="panel-kicker">صفحهٔ عمومی</div>
          <div className="public-status">
            <span className="public-status-dot" />
            <span>وضعیت پرونده</span>
            <strong>در حال ترخیص</strong>
          </div>
          <div className="private-line">
            <span>جزئیات مالی</span>
            <motion.span
              className="privacy-mask"
              initial={{ scaleX: 0 }}
              animate={privacy ? { scaleX: 1 } : { scaleX: 0 }}
              transition={{ duration: 0.4, ease: EASE }}
            >
              پنهان
            </motion.span>
          </div>
          <div className="private-line">
            <span>شمارهٔ تماس</span>
            <motion.span
              className="privacy-mask"
              initial={{ scaleX: 0 }}
              animate={privacy ? { scaleX: 1 } : { scaleX: 0 }}
              transition={{ duration: 0.4, delay: 0.12, ease: EASE }}
            >
              پنهان
            </motion.span>
          </div>
        </motion.div>
        <motion.div
          className="privacy-divider"
          initial={{ scaleY: 0 }}
          animate={{ scaleY: privacy ? 1 : 0 }}
          transition={{ duration: 0.42, ease: EASE }}
        >
          <span>فقط وضعیت</span>
        </motion.div>
      </div>
      <motion.div
        className="finance-fold-line"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: fold ? 1 : 0 }}
        transition={{ duration: 0.45, ease: EASE }}
      />
    </motion.section>
  );
}
