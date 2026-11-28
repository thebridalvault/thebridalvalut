'use client';

import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { useEntrance } from '@/hooks/useEntrance';
import { pageTransition } from '@/lib/motion';

export default function KioskTemplate({ children }: { children: ReactNode }) {
  return (
    // flex-1 so full-bleed screens (the black attract screen) fill the kiosk frame.
    <motion.div variants={pageTransition} initial={useEntrance()} animate="show" className="flex flex-1 flex-col">
      {children}
    </motion.div>
  );
}
