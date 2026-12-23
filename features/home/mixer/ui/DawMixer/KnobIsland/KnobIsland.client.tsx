'use client';

import { type CSSProperties, type PointerEvent, useRef } from 'react';
import { useDragSlider } from '@/features/home/mixer/ui/DawMixer/useDragSlider.client';

const MIN_ANGLE = -150;
const MAX_ANGLE = 150;
const KEY_STEP_DEGREES = 5;
const DRAG_DEGREES_PER_PIXEL = 1.5;
const TAP_STEP_DEGREES = 15;
const TAP_SLOP_PX = 4;
const HALF = 2;
const ANGLE_PROPERTY = '--mx-knob-angle';

function clamp(v: number) {
  return Math.max(MIN_ANGLE, Math.min(MAX_ANGLE, v));
}

function formatValueText(angle: number, degreesUnit: string) {
  return `${angle > 0 ? '+' : ''}${angle} ${degreesUnit}`;
}

interface KnobProps {
  initialAngle: number;
  label: string;
  channelName: string;
  degreesUnit: string;
  hint?: string;
}

function useKnobInput(initialAngle: number, degreesUnit: string) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dialRef = useRef<HTMLDivElement>(null);
  const liveAngle = useRef(initialAngle);
  const pressedAt = useRef({ x: 0, y: 0 });

  const turnTo = (newAngle: number) => {
    liveAngle.current = newAngle;
    const el = containerRef.current;
    if (!el) return;
    const rounded = Math.round(newAngle);
    el.setAttribute('aria-valuenow', String(rounded));
    el.setAttribute('aria-valuetext', formatValueText(rounded, degreesUnit));
    el.style.setProperty(ANGLE_PROPERTY, `${newAngle}deg`);
  };

  const handlers = useDragSlider({
    read: () => liveAngle.current,
    apply: turnTo,
    valueAt: (event, origin) =>
      clamp(origin.value + (origin.clientY - event.clientY) * DRAG_DEGREES_PER_PIXEL),
    applyOnDown: false,
    keys: { min: MIN_ANGLE, max: MAX_ANGLE, step: KEY_STEP_DEGREES },
    normalizeKey: Math.round,
  });

  const stepFromTap = (event: PointerEvent<HTMLDivElement>) => {
    const moved = Math.hypot(
      event.clientX - pressedAt.current.x,
      event.clientY - pressedAt.current.y,
    );
    const dial = dialRef.current?.getBoundingClientRect();
    if (moved > TAP_SLOP_PX || !dial) return;
    const upperHalf = event.clientY < dial.top + dial.height / HALF;
    turnTo(
      Math.round(clamp(liveAngle.current + (upperHalf ? TAP_STEP_DEGREES : -TAP_STEP_DEGREES))),
    );
  };

  const inputProps = {
    ...handlers,
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      pressedAt.current = { x: event.clientX, y: event.clientY };
      handlers.onPointerDown(event);
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      handlers.onPointerUp(event);
      stepFromTap(event);
    },
  };

  return { containerRef, dialRef, inputProps };
}

export function KnobIsland({ initialAngle, label, channelName, degreesUnit, hint }: KnobProps) {
  const { containerRef, dialRef, inputProps } = useKnobInput(initialAngle, degreesUnit);

  return (
    <div
      ref={containerRef}
      className="knob-container"
      style={{ [ANGLE_PROPERTY]: `${initialAngle}deg` } as CSSProperties}
      role="slider"
      aria-label={`${channelName} ${label}`}
      aria-valuenow={initialAngle}
      aria-valuemin={MIN_ANGLE}
      aria-valuemax={MAX_ANGLE}
      aria-valuetext={formatValueText(initialAngle, degreesUnit)}
      tabIndex={0}
      title={hint}
      {...inputProps}
    >
      <div ref={dialRef} className="mx-dial" aria-hidden="true" />
      <div className="text-xs text-signal-400 text-center tracking-xl font-mono">{label}</div>
    </div>
  );
}
