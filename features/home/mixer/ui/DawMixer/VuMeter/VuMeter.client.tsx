'use client';

import { useRef } from 'react';
import {
  METER_HOLD_STEPS,
  MeterSquares,
  paintMeter,
  useLiveMeter,
} from '@/features/home/mixer/ui/DawMixer/LiveMeter/useLiveMeter.client';
import { useDragSlider } from '@/features/home/mixer/ui/DawMixer/useDragSlider.client';
import { PERCENT_RANGE, percentAlong } from '@/lib/dom/slider';

const KEY_STEP_PCT = 5;

interface VuMeterProps {
  segments: number;
  initialLevel: number;
  clipping?: boolean;
  channelName: string;
  label: string;
}

export function VuMeter({
  segments,
  initialLevel,
  clipping = false,
  channelName,
  label,
}: VuMeterProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const meter = { pct: initialLevel, segments, clipping };
  const { level, holdSteps } = useLiveMeter(containerRef, meter);

  const applyLevel = (newLevel: number) => {
    level.current = newLevel;
    holdSteps.current = METER_HOLD_STEPS;
    const el = containerRef.current;
    if (el) {
      paintMeter(el, { ...meter, pct: newLevel });
      el.setAttribute('aria-valuenow', String(newLevel));
      el.setAttribute('aria-valuetext', `${newLevel}%`);
    }
  };

  const handlers = useDragSlider({
    read: () => level.current,
    apply: applyLevel,
    valueAt: (event) => percentAlong(containerRef.current, event.clientX),
    applyOnDown: true,
    keys: { ...PERCENT_RANGE, step: KEY_STEP_PCT },
  });

  return (
    <div
      ref={containerRef}
      role="slider"
      aria-label={`${channelName} ${label}`}
      aria-valuenow={initialLevel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={`${initialLevel}%`}
      tabIndex={0}
      className="vu-meter"
      {...handlers}
    >
      <MeterSquares {...meter} />
    </div>
  );
}
