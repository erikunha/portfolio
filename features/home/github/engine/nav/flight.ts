const TURN = Math.PI * 2;
export const ZOOM = { near: 0.36, far: 2.8, walkPerStep: 620, homeward: 0.8 } as const;
const INERTIA_DECAY = 4.5;
const EASE_RATE = 4.5;
const SETTLED = 0.002;
const SETTLED_UNITS = 0.6;

export type Pose = { turn: number; tilt: number; zoom: number; x: number; z: number };

export type Limits = { radius: number; lowest: number; highest: number };

export type Flight = {
  pose: Pose;
  speed: Pose;
  goal: Pose | null;
  limits: Limits;
};

const still = (): Pose => ({ turn: 0, tilt: 0, zoom: 0, x: 0, z: 0 });
const rest = (): Pose => ({ turn: 0, tilt: 0, zoom: 1, x: 0, z: 0 });

export const flight = (limits: Limits): Flight => ({
  pose: rest(),
  speed: still(),
  goal: null,
  limits,
});

const within = (least: number, most: number, value: number) =>
  Math.min(most, Math.max(least, value));

const shortest = (angle: number): number => angle - Math.round(angle / TURN) * TURN;

function keepInside(pose: Pose, { radius, lowest, highest }: Limits): Pose {
  const far = Math.hypot(pose.x, pose.z);
  if (far > radius) {
    pose.x *= radius / far;
    pose.z *= radius / far;
  }
  pose.tilt = within(lowest, highest, pose.tilt);
  pose.zoom = within(ZOOM.near, ZOOM.far, pose.zoom);
  return pose;
}

export function interrupt(flying: Flight): void {
  flying.goal = null;
  Object.assign(flying.speed, still());
}

export function turn(flying: Flight, across: number, down: number): void {
  flying.pose.turn += across;
  flying.pose.tilt += down;
  keepInside(flying.pose, flying.limits);
}

export function slide(flying: Flight, right: number, forward: number, heading: number): void {
  const { pose } = flying;
  pose.x += right * Math.cos(heading) + forward * Math.sin(heading);
  pose.z += forward * Math.cos(heading) - right * Math.sin(heading);
  keepInside(pose, flying.limits);
}

export function approach(flying: Flight, amount: number, heading: number): void {
  const { pose } = flying;
  const wanted = pose.zoom * Math.exp(-amount);
  if (wanted < ZOOM.near)
    slide(flying, 0, Math.log(ZOOM.near / wanted) * ZOOM.walkPerStep, heading);
  if (amount < 0) {
    const kept = Math.exp(amount * ZOOM.homeward);
    pose.x *= kept;
    pose.z *= kept;
  }
  pose.zoom = wanted;
  keepInside(pose, flying.limits);
}

export function flyTo(flying: Flight, goal: Partial<Pose>, instant: boolean): void {
  interrupt(flying);
  const next = keepInside({ ...flying.pose, ...goal }, flying.limits);
  next.turn = flying.pose.turn + shortest(next.turn - flying.pose.turn);
  if (instant) Object.assign(flying.pose, next);
  else flying.goal = next;
}

export const home = (flying: Flight, instant: boolean): void => flyTo(flying, rest(), instant);

export const atHome = ({ pose }: Flight): boolean =>
  Math.abs(shortest(pose.turn)) < SETTLED &&
  Math.abs(pose.tilt) < SETTLED &&
  Math.abs(pose.zoom - 1) < SETTLED &&
  Math.hypot(pose.x, pose.z) < SETTLED_UNITS;

const FIELDS = ['turn', 'tilt', 'zoom', 'x', 'z'] as const;

function near(pose: Pose, goal: Pose): boolean {
  return FIELDS.every(
    (field) =>
      Math.abs(goal[field] - pose[field]) <
      (field === 'x' || field === 'z' ? SETTLED_UNITS : SETTLED),
  );
}

export function advance(flying: Flight, seconds: number): boolean {
  const { pose, speed, goal } = flying;
  if (goal) {
    const share = 1 - Math.exp(-seconds * EASE_RATE);
    for (const field of FIELDS) pose[field] += (goal[field] - pose[field]) * share;
    if (near(pose, goal)) {
      Object.assign(pose, goal);
      flying.goal = null;
    }
    return true;
  }
  const kept = Math.exp(-seconds * INERTIA_DECAY);
  let moving = false;
  for (const field of FIELDS) {
    if (Math.abs(speed[field]) < SETTLED) {
      speed[field] = 0;
      continue;
    }
    pose[field] += (speed[field] * (1 - kept)) / INERTIA_DECAY;
    speed[field] *= kept;
    moving = true;
  }
  if (moving) keepInside(pose, flying.limits);
  return moving;
}
