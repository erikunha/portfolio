'use client';

import { type RefObject, useEffect, useRef } from 'react';
import { observeInView } from '@/lib/dom/in-view';
import { MeterSegment, meterSegmentState } from '@/lib/format/meter';
import { MOTION_BODY_STATE } from '@/lib/motion/motion-change';
import { METER_STEP_MS, nextFilledCount, pickMeterTarget } from './meter-walk';

export const METER_HOLD_STEPS = 16;
const FULL_PERCENT = 100;
const SEGMENT_CLASS = {
  [MeterSegment.Red]: 'vuSegRed',
  [MeterSegment.Filled]: 'vuSegFilled',
  [MeterSegment.Empty]: 'vuSegEmpty',
} as const;

interface MeterProps {
  pct: number;
  segments: number;
  clipping: boolean;
}

const classAt = (index: number, pct: number, segments: number, clipping: boolean) =>
  SEGMENT_CLASS[meterSegmentState(index, pct, segments, clipping)];

export function paintMeter(container: HTMLElement, { pct, segments, clipping }: MeterProps) {
  [...container.children].forEach((square, index) => {
    square.className = classAt(index, pct, segments, clipping);
  });
}

export function MeterSquares({ pct, segments, clipping }: MeterProps) {
  return Array.from({ length: segments }, (_, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length row of identical spans that never reorders, so the index is their only identity
    <span key={index} className={classAt(index, pct, segments, clipping)} />
  ));
}

export function useLiveMeter(
  containerRef: RefObject<HTMLElement | null>,
  { pct, segments, clipping }: MeterProps,
) {
  const level = useRef(pct);
  const holdSteps = useRef(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    const top = () => Math.round((level.current / FULL_PERCENT) * segments);
    let filled = top();
    let target = filled;

    const step = () => {
      const ceiling = top();
      if (holdSteps.current-- > 0 || document.body.dataset.motion === MOTION_BODY_STATE.reduce) {
        filled = ceiling;
        target = ceiling;
      } else {
        if (filled === target) target = pickMeterTarget(ceiling, Math.random());
        filled = nextFilledCount(filled, target);
      }
      paintMeter(container, { pct: (filled / segments) * FULL_PERCENT, segments, clipping });
    };
    const stopObserving = observeInView(container, (entries) => {
      clearInterval(timer);
      if (entries.at(-1)?.isIntersecting) timer = setInterval(step, METER_STEP_MS);
    });
    return () => {
      stopObserving();
      clearInterval(timer);
    };
  }, [containerRef, segments, clipping]);

  return { level, holdSteps };
}

export function PhoneMeter(props: MeterProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  useLiveMeter(containerRef, props);
  return (
    <div ref={containerRef} className="mx-static-meter" aria-hidden="true">
      <MeterSquares {...props} />
    </div>
  );
}
