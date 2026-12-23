'use client';

import { useRef } from 'react';
import { useLiveMeter } from '@/features/home/mixer/ui/DawMixer/LiveMeter/useLiveMeter.client';
import { useDragSlider } from '@/features/home/mixer/ui/DawMixer/useDragSlider.client';
import { PERCENT_RANGE, percentAlong } from '@/lib/dom/slider';
import { MeterSegment } from '@/lib/format/meter';

const KEY_STEP_PCT = 5;
const SEGMENT_CLASS = {
  [MeterSegment.Red]: 'vuSegRed',
  [MeterSegment.Filled]: 'vuSegFilled',
  [MeterSegment.Empty]: 'vuSegEmpty',
} as const;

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
  const { segmentNodes, readLevel, setLevel } = useLiveMeter({
    containerRef,
    segments,
    initialLevel,
    clipping,
    segmentClass: SEGMENT_CLASS,
  });

  const applyLevel = (newLevel: number) => {
    setLevel(newLevel);
    const el = containerRef.current;
    if (el) {
      el.setAttribute('aria-valuenow', String(newLevel));
      el.setAttribute('aria-valuetext', `${newLevel}%`);
    }
  };

  const handlers = useDragSlider({
    read: readLevel,
    apply: applyLevel,
    valueAt: (event) => percentAlong(containerRef.current, event.clientX),
    applyOnDown: true,
    settleOn: 'live',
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
      {segmentNodes}
    </div>
  );
}
