export const FRAME_GOVERNOR_RATE_DIVISORS: readonly number[] = [1, 2, 4, 8, 16, 32];
let currentLevel = 0;
export function setFrameGovernorLevel(level: number): void {
  currentLevel = level;
}
export function getFrameGovernorTickMultiplier(): number {
  return FRAME_GOVERNOR_RATE_DIVISORS[currentLevel] ?? 1;
}
