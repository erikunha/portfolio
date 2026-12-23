export const METER_FLOOR_SEGMENTS = 2;
export const METER_STEP_MS = 90;

export function pickMeterTarget(ceiling: number, random: number): number {
  const floor = Math.min(METER_FLOOR_SEGMENTS, ceiling);
  return floor + Math.floor(random * (ceiling - floor + 1));
}

export function nextFilledCount(current: number, target: number): number {
  return current + Math.sign(target - current);
}

export interface MeterWalkConfig {
  ceiling: () => number;
  held: () => boolean;
  paint: (filled: number) => void;
}

export interface MeterWalk {
  start: () => void;
  stop: () => void;
}

export function createMeterWalk({ ceiling, held, paint }: MeterWalkConfig): MeterWalk {
  let timer: ReturnType<typeof setInterval> | undefined;
  let filled = ceiling();
  let target = filled;

  const step = () => {
    const top = ceiling();
    if (held()) {
      filled = top;
      return;
    }
    if (filled === target || target > top) target = pickMeterTarget(top, Math.random());
    filled = nextFilledCount(filled, target);
    paint(filled);
  };

  return {
    start: () => {
      timer ??= setInterval(step, METER_STEP_MS);
    },
    stop: () => {
      clearInterval(timer);
      timer = undefined;
    },
  };
}
