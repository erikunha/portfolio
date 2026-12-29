import { MS_PER_SECOND } from '@/lib/time/time';
import { type Camera, project } from '../camera';
import type { Drive, Flown } from '../city';
import { inPicture, type Pilot, type Stage } from '../frame';
import type { Shot } from '../gl';
import type { Building, City } from '../layout';
import { aimRay, idle, type Pointer, type Ray } from '../pick';
import {
  advance,
  approach,
  atHome,
  type Flight,
  flight,
  flyTo,
  home,
  interrupt,
  type Pose,
  slide,
  turn,
  ZOOM,
} from './flight';
import { AWAY, gestures, type Hands } from './gestures';
import type { Target } from './places';

const NOBODY = -1;
const DRAGGED_PIXELS = 6;
const LOWEST_PITCH = -1.35;
const HIGHEST_PITCH = -0.07;
const FALLBACK_PITCH = -0.27;
const DIM_RATE = 6;
const DIM_SETTLED = 0.01;
const AT_BUILDING = { zoom: 0.42, pitch: -0.5 } as const;
const AT_GROUND = { zoom: 0.55, pitch: -0.55 } as const;
const BACKING_STEP = 1.25;

export type Heard = {
  moved: (away: boolean) => void;
  moving: (now: boolean) => void;
  picked: (building: Building | null) => void;
  framed: (scene: Flown, cam: Camera, shot: Shot) => void;
  ready: (scene: Flown) => void;
  holds?: () => boolean;
};

export type Move = {
  turn?: number;
  tilt?: number;
  right?: number;
  forward?: number;
  zoom?: number;
};

export type Light = readonly [from: number, to: number];

export type Navigator = {
  drive: Drive;
  repaint: () => void;
  turn: (across: number, down: number) => void;
  slide: (right: number, forward: number) => void;
  approach: (amount: number) => void;
  home: () => void;
  resume: (protectedFocus: () => boolean) => boolean;
  fly: (target: Partial<Target>) => void;
  light: (range: Light | null) => void;
  show: (move: Move | null) => void;
  keep: () => void;
  city: () => City | null;
  pose: () => Pose | null;
};

type Helm = {
  heard: Heard;
  instant: () => boolean;
  input: Pointer;
  flying: Flight | null;
  returnGuard: (() => boolean) | null;
  scene: Flown | null;
  camera: Camera | null;
  shown: Move | null;
  heading: number;
  base: number;
  last: number;
  lit: Light;
  wanted: number;
};

function take(helm: Helm, change: (one: Flight) => void): void {
  if (!helm.flying) return;
  if (helm.returnGuard) interrupt(helm.flying);
  helm.returnGuard = null;
  helm.input.taken = true;
  change(helm.flying);
  helm.input.flying = true;
  helm.scene?.repaint();
}

function poseOf(helm: Helm, { x, z, zoom, heading, pitch }: Partial<Target>): Partial<Pose> {
  const goal: Partial<Pose> = {};
  if (x !== undefined) goal.x = x;
  if (z !== undefined) goal.z = z;
  if (zoom !== undefined) goal.zoom = zoom;
  if (heading !== undefined) goal.turn = (helm.flying?.pose.turn ?? 0) + heading - helm.heading;
  if (pitch !== undefined) goal.tilt = pitch - helm.base;
  return goal;
}

const fly = (helm: Helm, target: Partial<Target>) =>
  take(helm, (one) => flyTo(one, poseOf(helm, target), helm.instant()));

const movesOf = (helm: Helm) => ({
  slide: (right: number, forward: number) =>
    take(helm, (one) => slide(one, right, forward, helm.heading)),
  approach: (amount: number) => take(helm, (one) => approach(one, amount, helm.heading)),
});

function groundAt({ scene, camera }: Helm, spot: { x: number; y: number }) {
  if (!(scene && camera)) return null;
  const ray: Ray = { eyeX: 0, eyeY: 0, eyeZ: 0, x: 0, y: 0, z: 0 };
  aimRay(ray, spot, scene.view.lens, camera);
  const reach = -ray.eyeY / ray.y;
  return reach > 0 ? { x: ray.eyeX + reach * ray.x, z: ray.eyeZ + reach * ray.z } : null;
}

function standOff(stage: Stage, view: Camera, building: Building): number {
  const there = {
    ...view,
    x: building.x,
    z: building.z,
    cosPitch: Math.cos(AT_BUILDING.pitch),
    sinPitch: Math.sin(AT_BUILDING.pitch),
  };
  let zoom: number = AT_BUILDING.zoom;
  while (zoom < ZOOM.far && !inPicture(stage, { ...there, zoom }, building)) {
    zoom *= BACKING_STEP;
  }
  return zoom;
}

function clearTap({ input, heard }: Helm): void {
  Object.assign(input, AWAY);
  input.hot = null;
  heard.picked(null);
}

function seek(helm: Helm, building: Building, stage: Stage): void {
  clearTap(helm);
  const { camera } = helm;
  if (!camera) return;
  const { x, z } = building;
  const ahead = project(stage.lens, camera, [x, 0, z], { x: 0, y: 0 }) > 0;
  if (ahead && inPicture(stage, camera, building, 0)) return;
  fly(helm, { x, z, zoom: standOff(stage, camera, building), pitch: AT_BUILDING.pitch });
}

function posed({ shown, heading }: Helm, one: Flight): Flight {
  if (!shown) return one;
  const next = { ...one, pose: { ...one.pose } };
  turn(next, shown.turn ?? 0, shown.tilt ?? 0);
  slide(next, shown.right ?? 0, shown.forward ?? 0, heading);
  next.pose.zoom *= shown.zoom ?? 1;
  return next;
}

function place(helm: Helm, cam: Camera, { pose }: Flight): void {
  helm.input.drag = pose.turn;
  helm.input.tilt = pose.tilt;
  cam.x = pose.x;
  cam.z = pose.z;
  cam.zoom = pose.zoom;
  helm.heading = cam.heading;
  helm.base = Math.atan2(cam.sinPitch, cam.cosPitch) - pose.tilt;
}

function move(helm: Helm, one: Flight, scene: Flown): number {
  const { input } = helm;
  const now = performance.now();
  const seconds = helm.last ? (now - helm.last) / MS_PER_SECOND : 0;
  if (helm.returnGuard?.()) interrupt(one);
  if (helm.returnGuard && (!scene.play.on || helm.instant())) {
    helm.last = 0;
    return seconds;
  }
  helm.last = now;
  const moving = advance(one, seconds) || input.down;
  input.flying = moving;
  if (!one.goal) {
    helm.returnGuard = null;
    if (!moving && atHome(one)) input.taken = false;
  }
  return seconds;
}

function teller({ moved, moving }: Heard) {
  let wasAway = false;
  let wasMoving = false;
  return (away: boolean, now: boolean) => {
    if (away !== wasAway) moved(away);
    if (now !== wasMoving) moving(now);
    wasAway = away;
    wasMoving = now;
  };
}

function pilotOf(helm: Helm): Pilot {
  const { heard, input } = helm;
  const tell = teller(heard);
  let dimmed = 0;
  const dim = (shot: Shot, seconds: number) => {
    const { wanted } = helm;
    if (Math.abs(wanted - dimmed) > DIM_SETTLED) input.flying = true;
    dimmed += (wanted - dimmed) * (helm.instant() ? 1 : Math.min(1, seconds * DIM_RATE));
    shot.lit = helm.lit;
    shot.dimmed = dimmed;
  };
  return {
    steer: (cam, shot) => {
      const { flying, scene } = helm;
      if (!(flying && scene)) return;
      helm.camera = cam;
      const seconds = move(helm, flying, scene);
      place(helm, cam, posed(helm, flying));
      dim(shot, seconds);
      shot.unshaded = input.down ? 1 : 0;
      tell(!atHome(flying), input.down && input.moved >= DRAGGED_PIXELS);
    },
    framed: (cam, shot) => {
      if (helm.flying && helm.scene) heard.framed(helm.scene, cam, shot);
    },
    holds: heard.holds,
    seek: (building, stage) => seek(helm, building, stage),
  };
}

function handsOf(helm: Helm, scene: Flown): Hands {
  const { input, heard } = helm;
  const select: Hands['select'] = (building) => {
    scene.play.step = building ? scene.city.all.indexOf(building) : NOBODY;
    heard.picked(building);
  };
  return {
    ...movesOf(helm),
    scene,
    input,
    turn: (across, down) => take(helm, (one) => turn(one, across, down)),
    perPixel: () =>
      (scene.view.lens.distance * (helm.flying?.pose.zoom ?? 1)) / scene.view.lens.focal,
    fling: (across, down) =>
      take(helm, (one) => {
        if (helm.instant()) return;
        one.speed.turn = across;
        one.speed.tilt = down;
      }),
    interrupt: () => helm.flying && interrupt(helm.flying),
    select,
    dive: (spot, building) => {
      const point = building ?? groundAt(helm, spot);
      if (!point) return;
      const near = building ? AT_BUILDING : AT_GROUND;
      fly(helm, { x: point.x, z: point.z, zoom: near.zoom, pitch: near.pitch });
      select(building);
    },
  };
}

function board(helm: Helm, scene: Flown): void {
  const kept = helm.flying;
  helm.scene = scene;
  helm.flying = flight({
    radius: scene.city.radius,
    lowest: LOWEST_PITCH - FALLBACK_PITCH,
    highest: HIGHEST_PITCH - FALLBACK_PITCH,
  });
  if (kept) {
    Object.assign(helm.flying.pose, kept.pose);
    if (helm.returnGuard && kept.goal) home(helm.flying, false);
    clearTap(helm);
  }
  helm.last = 0;
  helm.input.down = false;
  gestures(handsOf(helm, scene));
  helm.heard.ready(scene);
}

function helmOf(heard: Heard, instant: () => boolean): Helm {
  const input = Object.assign(idle(), { flying: false });
  return {
    heard,
    instant,
    input,
    flying: null,
    returnGuard: null,
    scene: null,
    camera: null,
    shown: null,
    heading: 0,
    base: FALLBACK_PITCH,
    last: 0,
    lit: [0, 0],
    wanted: 0,
  };
}

export function navigator(heard: Heard, instant: () => boolean): Navigator {
  const helm = helmOf(heard, instant);
  const { input } = helm;
  const pilot = pilotOf(helm);
  const repaint = () => helm.scene?.repaint();

  return {
    ...movesOf(helm),
    repaint,
    drive: (scene) => {
      board(helm, scene);
      return { input, pilot };
    },
    turn: (across, down) =>
      take(helm, (one) =>
        flyTo(one, { turn: one.pose.turn + across, tilt: one.pose.tilt + down }, instant()),
      ),
    home: () => take(helm, (one) => home(one, instant())),
    resume: (protectedFocus) => {
      const { scene } = helm;
      if (!scene?.play.on || scene.signal.aborted || instant() || input.down) return false;
      clearTap(helm);
      scene.play.step = NOBODY;
      helm.last = performance.now();
      take(helm, (one) => home(one, false));
      helm.returnGuard = protectedFocus;
      return true;
    },
    fly: (target) => fly(helm, target),
    light: (range) => {
      helm.wanted = range ? 1 : 0;
      if (range) helm.lit = range;
      input.flying = true;
      repaint();
    },
    show: (next) => {
      helm.shown = next;
      repaint();
    },
    keep: () => {
      if (!(helm.flying && helm.shown)) return;
      Object.assign(helm.flying.pose, posed(helm, helm.flying).pose);
      helm.shown = null;
      input.taken = true;
      repaint();
    },
    city: () => helm.scene?.city ?? null,
    pose: () => (helm.flying ? { ...helm.flying.pose } : null),
  };
}
