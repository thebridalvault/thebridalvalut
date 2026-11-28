'use client';

import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { useEntrance } from '@/hooks/useEntrance';
import { pageTransition } from '@/lib/motion';

export default function AdminTemplate({ children }: { children: ReactNode }) {
  return (
    <motion.div variants={pageTransition} initial={useEntrance()} animate="show">
      {children}
    </motion.div>
  );
}
