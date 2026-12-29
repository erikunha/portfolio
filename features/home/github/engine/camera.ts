import { ease } from './layout';

const CAMERA_SECONDS = 3.6;
const WIDE_BOARD_FOCAL = 900;
const WIDE_BOARD_HEIGHT = 755;
const NARROW_BOARD_FOCAL = 560;
const NARROW_BOARD_HEIGHT = 677;
const WIDE = {
  focal: WIDE_BOARD_FOCAL / WIDE_BOARD_HEIGHT,
  widest: 0.68,
  distance: 1080,
  centreX: 0.6,
  centreY: 0.5,
} as const;
const NARROW = {
  focal: NARROW_BOARD_FOCAL / NARROW_BOARD_HEIGHT,
  widest: 2,
  distance: 1100,
  centreX: 0.5,
  centreY: 0.47,
} as const;
const TARGET_HEIGHT = 60;
const START_HEADING = 0.35;
const HEADING_PER_SECOND = 0.05;
const START_PITCH = -0.62;
const PITCH_DROP = 0.1;
const LOWEST_PITCH = -0.02;
const HIGHEST_PITCH = -1.45;

export type Lens = {
  focal: number;
  distance: number;
  targetY: number;
  centreX: number;
  centreY: number;
};

export type Camera = {
  heading: number;
  cosHeading: number;
  sinHeading: number;
  cosPitch: number;
  sinPitch: number;
  x: number;
  z: number;
  zoom: number;
};

export const lens = (width: number, height: number, narrow: boolean): Lens => {
  const frame = narrow ? NARROW : WIDE;
  return {
    focal: Math.min(height * frame.focal, width * frame.widest),
    distance: frame.distance,
    targetY: TARGET_HEIGHT,
    centreX: width * frame.centreX,
    centreY: height * frame.centreY,
  };
};

export const camera = (): Camera => ({
  heading: 0,
  cosHeading: 1,
  sinHeading: 0,
  cosPitch: 1,
  sinPitch: 0,
  x: 0,
  z: 0,
  zoom: 1,
});

export function project(
  view: Lens,
  cam: Camera,
  [x, y, z]: readonly [number, number, number],
  out: { x: number; y: number },
): number {
  const east = x - cam.x;
  const north = z - cam.z;
  const rise = y - view.targetY;
  const depth = east * cam.sinHeading + north * cam.cosHeading;
  const reach = view.distance * cam.zoom + rise * cam.sinPitch + depth * cam.cosPitch;
  const scale = view.focal / reach;
  out.x = view.centreX + (east * cam.cosHeading - north * cam.sinHeading) * scale;
  out.y = view.centreY - (rise * cam.cosPitch - depth * cam.sinPitch) * scale;
  return reach;
}

export function aim(view: Camera, seconds: number, drag: number, tilt = 0): number {
  const heading = START_HEADING + seconds * HEADING_PER_SECOND + drag;
  const dropped = START_PITCH - PITCH_DROP * ease(seconds / CAMERA_SECONDS);
  const pitch = Math.min(LOWEST_PITCH, Math.max(HIGHEST_PITCH, dropped + tilt));
  view.heading = heading;
  view.cosHeading = Math.cos(heading);
  view.sinHeading = Math.sin(heading);
  view.cosPitch = Math.cos(pitch);
  view.sinPitch = Math.sin(pitch);
  return pitch - dropped;
}
