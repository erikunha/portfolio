const FULL_RATE = 1;
const HALF_RATE = 2;
const QUARTER_RATE = 4;
const EIGHTH_RATE = 8;
const SIXTEENTH_RATE = 16;
const THIRTY_SECOND_RATE = 32;

export const FRAME_GOVERNOR_RATE_DIVISORS: readonly number[] = [
  FULL_RATE,
  HALF_RATE,
  QUARTER_RATE,
  EIGHTH_RATE,
  SIXTEENTH_RATE,
  THIRTY_SECOND_RATE,
];
let currentLevel = 0;
export function setFrameGovernorLevel(level: number): void {
  currentLevel = level;
}
export function getFrameGovernorTickMultiplier(): number {
  return FRAME_GOVERNOR_RATE_DIVISORS[currentLevel] ?? 1;
}
