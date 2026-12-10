import { useState } from 'react';
import { motion } from 'framer-motion';
import { useSceneTimer } from '@/lib/video';

const EASE = [0.22, 1, 0.36, 1] as const;
const STEPS = [
  'پرونده‌های جاری را ثبت کنید',
  'زمان انتظار و علت توقف را بسنجید',
  'با گزارش هفتگی اقدام‌ها را اولویت‌بندی کنید',
];

export function Scene05() {
  const [activeStep, setActiveStep] = useState(-1);
  const [brand, setBrand] = useState(false);
  const [pricing, setPricing] = useState(false);
  useSceneTimer([
    { time: 200, callback: () => setActiveStep(0) },
    { time: 1050, callback: () => setActiveStep(1) },
    { time: 1950, callback: () => setActiveStep(2) },
    { time: 2800, callback: () => setPricing(true) },
    { time: 3300, callback: () => setBrand(true) },
  ]);

  return (
    <motion.section
      className="film-scene finale-scene"
      initial={{ opacity: 0, scale: 1.025 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.4, ease: EASE }}
      dir="rtl"
    >
      <div className="finale-orbit finale-orbit-one" />
      <div className="finale-orbit finale-orbit-two" />
      <div className="finale-steps">
        {STEPS.map((step, index) => (
          <motion.div
            key={step}
            className={`finale-step${activeStep >= index ? ' finale-step-active' : ''}`}
            initial={{ opacity: 0, x: 26, scale: 0.96 }}
            animate={
              activeStep >= index
                ? { opacity: 1, x: 0, scale: 1 }
                : { opacity: 0, x: 26, scale: 0.96 }
            }
            transition={{ duration: 0.36, ease: EASE }}
          >
            <span className="finale-step-number">۰{index + 1}</span>
            <span>{step}</span>
          </motion.div>
        ))}
      </div>
      <motion.div
        className="finale-pricing"
        initial={{ opacity: 0, scaleX: 0 }}
        animate={pricing ? { opacity: 1, scaleX: 1 } : { opacity: 0, scaleX: 0 }}
        transition={{ duration: 0.42, ease: EASE }}
      >
        قیمت‌گذاری بر اساس پروندهٔ ترخیص‌شده
      </motion.div>
      <motion.div
        className="finale-lockup"
        initial={{ opacity: 0, scale: 0.84, y: 16 }}
        animate={brand ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: 0.84, y: 16 }}
        transition={{ duration: 0.64, ease: EASE }}
      >
        <img
          className="finale-logo"
          src={`${import.meta.env.BASE_URL}images/logo.svg`}
          alt=""
        />
        <span className="finale-brand-name">پیگیری گمرک</span>
      </motion.div>
      <motion.p
        className="finale-tagline"
        initial={{ opacity: 0, y: 10 }}
        animate={brand ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }}
        transition={{ duration: 0.36, delay: 0.2, ease: EASE }}
      >
        وضعیت، اسناد، اقدام بعدی و هزینهٔ هر پرونده در یک دید
      </motion.p>
      <motion.div
        className="finale-loop-line"
        initial={{ scaleX: 0, opacity: 0 }}
        animate={{ scaleX: brand ? 1 : 0, opacity: brand ? 1 : 0 }}
        transition={{ duration: 0.6, delay: 0.35, ease: EASE }}
      />
    </motion.section>
  );
}
