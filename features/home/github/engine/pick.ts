import { GITHUB_URL } from '@/content/social-urls';
import type { Camera, Lens } from './camera';
import { type Building, type City, FLOOR_HEIGHT, risen } from './layout';

const CRANE_REACH = 8;
const CRANE_MAST = 42;
const OUTSIDE = -1;

type Angle = { drag: number; tilt: number; taken: boolean };

export type Pointer = Angle & {
  x: number;
  y: number;
  down: boolean;
  moved: number;
  hot: Building | null;
  was: Building | null;
  aim: () => Building | null;
  flying?: boolean;
};

export const pullUrl = ({ pull: { repo, number } }: Building): string => {
  const base = repo.includes('/') ? new URL('/', GITHUB_URL).href + repo : `${GITHUB_URL}/${repo}`;
  return `${base}/pull/${number}`;
};

export const visit = (building: Building | undefined | null): void => {
  if (building) window.open(pullUrl(building), '_blank', 'noopener');
};

export function idle(): Pointer {
  const state: Pointer = {
    x: OUTSIDE,
    y: OUTSIDE,
    drag: 0,
    tilt: 0,
    taken: false,
    down: false,
    moved: 0,
    hot: null,
    was: null,
    aim: () => state.hot,
  };
  return state;
}

export type Ray = {
  eyeX: number;
  eyeY: number;
  eyeZ: number;
  x: number;
  y: number;
  z: number;
};

export function aimRay(ray: Ray, at: { x: number; y: number }, view: Lens, cam: Camera): void {
  const screenX = (at.x - view.centreX) / view.focal;
  const screenY = (view.centreY - at.y) / view.focal;
  const forward = cam.cosPitch - screenY * cam.sinPitch;
  ray.x = screenX * cam.cosHeading + forward * cam.sinHeading;
  ray.y = screenY * cam.cosPitch + cam.sinPitch;
  ray.z = forward * cam.cosHeading - screenX * cam.sinHeading;
  const far = view.distance * cam.zoom;
  ray.eyeX = cam.x - far * cam.cosPitch * cam.sinHeading;
  ray.eyeY = view.targetY - far * cam.sinPitch;
  ray.eyeZ = cam.z - far * cam.cosPitch * cam.cosHeading;
}

function distanceTo(building: Building, up: number, ray: Ray): number {
  const { open } = building.pull;
  const half = building.width / 2;
  let from = (building.x - half - ray.eyeX) / ray.x;
  let to = (building.x + half + (open ? CRANE_REACH : 0) - ray.eyeX) / ray.x;
  let near = Math.max(0, Math.min(from, to));
  let far = Math.max(from, to);
  from = -ray.eyeY / ray.y;
  to = ((building.floors * FLOOR_HEIGHT + (open ? CRANE_MAST : 0)) * up - ray.eyeY) / ray.y;
  near = Math.max(near, Math.min(from, to));
  far = Math.min(far, Math.max(from, to));
  from = (building.z - half - ray.eyeZ) / ray.z;
  to = (building.z + half - ray.eyeZ) / ray.z;
  near = Math.max(near, Math.min(from, to));
  far = Math.min(far, Math.max(from, to));
  return near <= far ? near : Number.POSITIVE_INFINITY;
}

export type Picker = (
  at: { x: number; y: number },
  cam: Camera,
  seconds: number,
) => Building | null;

export function picker(city: City, view: Lens): Picker {
  const ray: Ray = { eyeX: 0, eyeY: 0, eyeZ: 0, x: 0, y: 0, z: 0 };
  let locked: Building | null = null;
  let lockedX = 0;
  let lockedY = 0;
  return (at, cam, seconds) => {
    if (at.x < 0) {
      locked = null;
      return null;
    }
    aimRay(ray, at, view, cam);
    const candidates = locked && lockedX === at.x && lockedY === at.y ? [locked] : city.all;
    let hit: Building | null = null;
    let best = Number.POSITIVE_INFINITY;
    for (const building of candidates) {
      const up = risen(building, seconds);
      if (up <= 0) continue;
      const distance = distanceTo(building, up, ray);
      if (distance < best) {
        best = distance;
        hit = building;
      }
    }
    locked = hit;
    lockedX = at.x;
    lockedY = at.y;
    return hit;
  };
}
