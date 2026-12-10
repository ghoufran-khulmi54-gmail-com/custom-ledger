import { useState } from 'react';
import { motion } from 'framer-motion';
import { useSceneTimer } from '@/lib/video';
import coverImage from '@assets/generated_images/gomrok-tracking-cover.png';

const EASE = [0.22, 1, 0.36, 1] as const;

export function Scene01() {
  const [tags, setTags] = useState(0);
  const [caption, setCaption] = useState(false);
  useSceneTimer([
    { time: 1000, callback: () => setTags(1) },
    { time: 1900, callback: () => setTags(2) },
    { time: 2850, callback: () => setTags(3) },
    { time: 3550, callback: () => setCaption(true) },
  ]);

  return (
    <motion.section
      className="film-scene opener-scene"
      initial={{ opacity: 0, scale: 1.025 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.045, x: -24 }}
      transition={{ duration: 0.38, ease: EASE }}
    >
      <motion.img
        className="opener-photo"
        src={coverImage}
        alt=""
        initial={{ scale: 1.16, x: -18 }}
        animate={{ scale: 1.04, x: -10 }}
        transition={{ duration: 5.05, ease: EASE }}
      />
      <div className="opener-shade" />
      <motion.div
        className="container-line"
        initial={{ scaleX: 0, opacity: 0.4 }}
        animate={{ scaleX: 1, opacity: 0.9 }}
        transition={{ duration: 0.52, ease: EASE }}
      />
      <div className="opener-copy" dir="rtl">
        <div className="film-eyebrow light-eyebrow">پیگیری گمرک</div>
        <motion.h1
          className="film-headline opener-headline"
          initial={{ opacity: 0, clipPath: 'inset(0 0 100% 0)' }}
          animate={{ opacity: 1, clipPath: 'inset(0 0 0% 0)' }}
          transition={{ duration: 0.68, delay: 0.26, ease: EASE }}
        >
          پرونده‌ها
          <br />
          در انتظار می‌مانند
        </motion.h1>
      </div>
      <div className="problem-tags" dir="rtl">
        {['علت تأخیر؟', 'سند ناقص', 'اقدام بعدی؟'].map((tag, index) => (
          <motion.div
            key={tag}
            className={`problem-tag problem-tag-${index + 1}`}
            initial={{ opacity: 0, scale: 0.72, y: 18 }}
            animate={
              tags > index
                ? { opacity: 1, scale: 1, y: 0 }
                : { opacity: 0, scale: 0.72, y: 18 }
            }
            transition={{ type: 'spring', stiffness: 260, damping: 20 }}
          >
            <span className="tag-dot" />
            {tag}
          </motion.div>
        ))}
      </div>
      <motion.div
        className="problem-thread thread-one"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: tags > 0 ? 1 : 0 }}
        transition={{ duration: 0.35, ease: EASE }}
      />
      <motion.div
        className="problem-thread thread-two"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: tags > 1 ? 1 : 0 }}
        transition={{ duration: 0.35, ease: EASE }}
      />
      <motion.div
        className="problem-thread thread-three"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: tags > 2 ? 1 : 0 }}
        transition={{ duration: 0.35, ease: EASE }}
      />
      <motion.p
        className="opener-caption"
        dir="rtl"
        initial={{ opacity: 0, y: 12 }}
        animate={caption ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
        transition={{ duration: 0.3, ease: EASE }}
      >
        میان پیام‌ها گم می‌شود.
      </motion.p>
      <motion.div
        className="fold-frame"
        initial={{ scaleX: 0, opacity: 0 }}
        animate={{ scaleX: caption ? 1 : 0, opacity: caption ? 1 : 0 }}
        transition={{ duration: 0.55, delay: 0.32, ease: EASE }}
      />
    </motion.section>
  );
}
