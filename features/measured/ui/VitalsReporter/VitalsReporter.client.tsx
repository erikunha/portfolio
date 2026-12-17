'use client';

import { useEffect } from 'react';
import { startVitalsReporting } from '@/features/measured/ui/report.client';

export function VitalsReporter(): null {
  useEffect(startVitalsReporting, []);
  return null;
}
