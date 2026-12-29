const CLOSE = { least: 0.42, most: 1.05, unitsPerZoom: 420, base: 0.34 } as const;
const STREET_PITCH = -0.62;

export type Target = { x: number; z: number; zoom: number; heading: number; pitch: number };

export type Spread = { x: number; z: number; spread: number; top: number };

export function spreadOf(all: readonly { x: number; z: number; floors: number }[]): Spread {
  const x = all.reduce((sum, one) => sum + one.x, 0) / all.length;
  const z = all.reduce((sum, one) => sum + one.z, 0) / all.length;
  return {
    x,
    z,
    spread: Math.max(...all.map((one) => Math.hypot(one.x - x, one.z - z))),
    top: Math.max(...all.map((one) => one.floors)),
  };
}

export const targetOf = ({ x, z, spread }: Pick<Spread, 'x' | 'z' | 'spread'>): Target => ({
  x,
  z,
  zoom: Math.min(CLOSE.most, Math.max(CLOSE.least, CLOSE.base + spread / CLOSE.unitsPerZoom)),
  heading: Math.atan2(-x, -z),
  pitch: STREET_PITCH,
});
