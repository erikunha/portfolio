export const METER_FLOOR_SEGMENTS = 2;
export const METER_STEP_MS = 90;

export function pickMeterTarget(ceiling: number, random: number): number {
  const floor = Math.min(METER_FLOOR_SEGMENTS, ceiling);
  return floor + Math.floor(random * (ceiling - floor + 1));
}

export function nextFilledCount(current: number, target: number): number {
  return current + Math.sign(target - current);
}
