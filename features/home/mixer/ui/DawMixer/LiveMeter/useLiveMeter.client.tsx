'use client';

import { type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef } from 'react';
import { type MeterSegmentState, meterSegmentState } from '@/lib/format/meter';
import { useInView } from '@/lib/hooks/use-in-view.client';
import { motionInEffect } from '@/lib/motion/motion';
import { subscribeMotion } from '@/lib/motion/motion-change';
import { createMeterWalk } from './meter-walk';

export const METER_HOLD_MS = 1500;
const FULL_PERCENT = 100;

export interface LiveMeterConfig {
  containerRef: RefObject<HTMLElement | null>;
  segments: number;
  initialLevel: number;
  clipping: boolean;
  segmentClass: Readonly<Record<MeterSegmentState, string>>;
}

export interface LiveMeter {
  segmentNodes: ReactNode;
  readLevel: () => number;
  setLevel: (level: number) => void;
}

interface MeterWalkRefs {
  containerRef: RefObject<HTMLElement | null>;
  segments: number;
  level: RefObject<number>;
  heldUntil: RefObject<number>;
  paint: (pct: number) => void;
}

function useMeterWalk({ containerRef, segments, level, heldUntil, paint }: MeterWalkRefs): void {
  const inView = useInView(containerRef);

  useEffect(() => {
    if (!inView) return undefined;
    const walk = createMeterWalk({
      ceiling: () => Math.round((level.current / FULL_PERCENT) * segments),
      held: () => performance.now() < heldUntil.current,
      paint: (filled) => paint((filled / segments) * FULL_PERCENT),
    });
    if (motionInEffect()) walk.start();
    const unsubscribe = subscribeMotion((on) => {
      if (on) {
        walk.start();
        return;
      }
      walk.stop();
      paint(level.current);
    });
    return () => {
      unsubscribe();
      walk.stop();
    };
  }, [inView, segments, level, heldUntil, paint]);
}

export function useLiveMeter({
  containerRef,
  segments,
  initialLevel,
  clipping,
  segmentClass,
}: LiveMeterConfig): LiveMeter {
  const segmentRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const level = useRef(initialLevel);
  const heldUntil = useRef(0);

  const paint = useCallback(
    (pct: number) => {
      segmentRefs.current.forEach((segment, index) => {
        if (segment)
          segment.className = segmentClass[meterSegmentState(index, pct, segments, clipping)];
      });
    },
    [segments, clipping, segmentClass],
  );

  useMeterWalk({ containerRef, segments, level, heldUntil, paint });

  const segmentNodes = useMemo(
    () =>
      Array.from({ length: segments }, (_, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length row of identical spans that never reorders, so the index is their only identity
          key={index}
          ref={(element) => {
            segmentRefs.current[index] = element;
          }}
          className={segmentClass[meterSegmentState(index, initialLevel, segments, clipping)]}
        />
      )),
    [segments, initialLevel, clipping, segmentClass],
  );

  return {
    segmentNodes,
    readLevel: () => level.current,
    setLevel: (next) => {
      level.current = next;
      heldUntil.current = performance.now() + METER_HOLD_MS;
      paint(next);
    },
  };
}
