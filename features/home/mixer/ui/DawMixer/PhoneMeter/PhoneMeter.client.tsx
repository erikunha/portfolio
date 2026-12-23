'use client';

import { useRef } from 'react';
import { useLiveMeter } from '@/features/home/mixer/ui/DawMixer/LiveMeter/useLiveMeter.client';
import { MeterSegment } from '@/lib/format/meter';

const SEGMENT_CLASS = {
  [MeterSegment.Red]: 'flex-1 h-full meter-alert mx-static-seg-alert',
  [MeterSegment.Filled]: 'flex-1 h-full meter-fill mx-static-seg-filled',
  [MeterSegment.Empty]: 'flex-1 h-full meter-dim mx-static-seg-empty',
} as const;

interface PhoneMeterProps {
  pct: number;
  segments: number;
  clipping: boolean;
}

export function PhoneMeter({ pct, segments, clipping }: PhoneMeterProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { segmentNodes } = useLiveMeter({
    containerRef,
    segments,
    initialLevel: pct,
    clipping,
    segmentClass: SEGMENT_CLASS,
  });
  return (
    <div ref={containerRef} className="mx-static-meter" aria-hidden="true">
      {segmentNodes}
    </div>
  );
}
