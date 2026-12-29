import { MS_PER_SECOND } from '@/lib/time/time';
import { aim, type Camera, camera, type Lens } from './camera';
import type { CardShow } from './card';
import { anchorOf } from './card';
import type { Engine, Shot } from './gl';
import { BUILD_SECONDS, type Building, type City, ease } from './layout';
import type { Play } from './loop';
import type { Picker, Pointer } from './pick';
import type { Tally } from './tally';

const TOUR_DELAY_SECONDS = 1.6;
const TOUR_SECONDS = 5;
const TOUR_FADE_RATE = 2.5;
const TOUR_MARGIN = 0.05;
const SAME_REPOSITORY = 1_000_000;
const REPOSITORY_VISIT = 1000;

export type FrameSetup = {
  canvas: HTMLCanvasElement;
  city: City;
  stage: { lens: Lens; width: number; floor: number };
  gpu: Engine;
  pick: Picker;
  showCard: CardShow;
  input: Pointer;
  play: Play;
  count: Tally;
  pilot?: Pilot | undefined;
};

export type Pilot = {
  steer: (cam: Camera, shot: Shot) => void;
  framed?: ((cam: Camera, shot: Shot) => void) | undefined;
  holds?: (() => boolean) | undefined;
  seek?: ((building: Building, stage: Stage) => void) | undefined;
};

export type Stage = FrameSetup['stage'];

export function inPicture(stage: Stage, view: Camera, building: Building, margin = TOUR_MARGIN) {
  const { x, y } = anchorOf(stage.lens, view, building);
  const side = stage.width * margin;
  return x > side && x < stage.width - side && y > stage.floor * margin && y < stage.floor;
}

type Near = readonly (string | undefined)[];

function ranking({ city }: FrameSetup) {
  const tallest = [...city.done].sort((a, b) => b.floors - a.floors);
  const visits = new Map<Building | string, number>();
  const visitsTo = (key: Building | string) => visits.get(key) ?? 0;
  const cost = (one: Building, near: Near) =>
    Number(near.includes(one.pull.repo)) * SAME_REPOSITORY +
    visitsTo(one.pull.repo) * REPOSITORY_VISIT +
    visitsTo(one);
  const waiting = (left: Building | null, near: Near) =>
    tallest.filter((one) => one !== left).sort((a, b) => cost(a, near) - cost(b, near));
  const seen = (building: Building) => {
    for (const key of [building, building.pull.repo]) visits.set(key, visitsTo(key) + 1);
  };
  return [waiting, seen] as const;
}

function tourer(setup: FrameSetup, cam: Camera) {
  const { city, stage, input } = setup;
  const round = city.wip.length + new Set(city.done.map(({ pull }) => pull.repo)).size;
  const [waitingFor, seen] = ranking(setup);
  const ahead = camera();
  let stop = -1;
  let visiting: Building | null = null;
  let left: Building | null = null;

  const pickStop = (site: Building | undefined, stays: (one: Building) => boolean) => {
    const near = [left?.pull.repo, city.wip[(stop + 1) % round]?.pull.repo];
    return site && stays(site) ? site : (waitingFor(left, near).find(stays) ?? site ?? null);
  };
  const shown = () => (visiting && inPicture(stage, cam, visiting) ? visiting : null);

  return (after: number, camSeconds: number): Building | null => {
    const turn = Math.floor(Math.max(0, after - TOUR_DELAY_SECONDS) / TOUR_SECONDS);
    if (turn === stop && shown()) return visiting;
    if (turn !== stop) left = visiting;
    stop = turn;
    const rest = TOUR_DELAY_SECONDS + (turn + 1) * TOUR_SECONDS - after;
    aim(ahead, camSeconds + rest, city.facing + input.drag, input.tilt);
    const stays = (one: Building) => inPicture(stage, cam, one) && inPicture(stage, ahead, one);
    visiting = pickStop(city.wip[turn % round], stays);
    if (visiting) seen(visiting);
    return visiting;
  };
}

function pointing({ canvas, input }: FrameSetup) {
  let cursor = '';
  return () => {
    const held = input.down ? 'grabbing' : null;
    const want = held ?? (input.hot ? 'pointer' : 'grab');
    if (want !== cursor) {
      cursor = want;
      canvas.style.cursor = want;
    }
  };
}

function teller({ city, showCard, input, play }: FrameSetup, shot: Shot) {
  return (after: number, who: Building | null, built: number) => {
    const pinned = city.all[play.step] ?? null;
    const chosen = input.hot ?? pinned;
    const touring = after > TOUR_DELAY_SECONDS ? who : null;
    const turn = Math.max(0, after - TOUR_DELAY_SECONDS) % TOUR_SECONDS;
    const fade = chosen || !play.on ? 1 : ease(turn * TOUR_FADE_RATE);
    showCard(chosen ?? touring, fade, shot.cam, Boolean(pinned) && !input.hot);
    const started = Math.round(built);
    const latest = started
      ? (city.all[city.wip.length + city.merged.length - started] ?? null)
      : null;
    shot.lead = pinned ?? who ?? latest;
  };
}

const firstShot = (cam: Camera): Shot => ({
  seconds: 0,
  cam,
  hot: null,
  lead: null,
  lit: [0, 0],
  dimmed: 0,
  unshaded: 0,
});

export function framePainter(setup: FrameSetup) {
  const { city, gpu, pick, input, play, count, pilot } = setup;
  const cam = camera();
  const shot = firstShot(cam);
  const toured = tourer(setup, cam);
  const point = pointing(setup);
  const tell = teller(setup, shot);
  let paused = 0;
  input.aim = () => pick(input, cam, shot.seconds);

  const look = (camSeconds: number) => {
    pilot?.steer(cam, shot);
    input.tilt = aim(cam, camSeconds, city.facing + input.drag, input.tilt);
    pilot?.framed?.(cam, shot);
  };

  return (): void => {
    const seconds = play.clock / MS_PER_SECOND;
    const resting = Boolean(input.hot) && !input.down;
    const step = seconds - play.previous;
    const pinned = city.all[play.step] ?? null;
    if (!play.on || input.taken || resting || pinned) play.held += seconds - play.previous;
    play.previous = seconds;
    const progress = Math.min(1, seconds / BUILD_SECONDS);
    shot.seconds = seconds;
    const built = city.merged.length * (1 - (1 - progress) ** 2);
    look(seconds - play.held);
    input.hot = pick(input, cam, seconds);
    shot.hot = input.hot;
    point();
    const held = progress >= 1 && Boolean(pilot?.holds?.());
    if (held || input.hot || pinned) paused += step;
    const after = seconds - BUILD_SECONDS - paused;
    const who = progress >= 1 && !held ? toured(after, seconds - play.held) : null;
    tell(after, who, built);
    count(Math.round(built));
    gpu.draw(shot);
  };
}
