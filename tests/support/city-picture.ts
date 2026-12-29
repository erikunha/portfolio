import { aim, camera, lens } from '@/features/home/github/engine/camera';
import { anchorOf } from '@/features/home/github/engine/card';
import {
  type Building,
  type City,
  FLOOR_HEIGHT,
  finishedSeconds,
} from '@/features/home/github/engine/layout';

export type Screen = { width: number; height: number; narrow: boolean };
type Point = { x: number; y: number };

const ROOF = 16;
const STEP = 4;

const turn = (o: Point, a: Point, b: Point) =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: readonly Point[]) => {
    const out: Point[] = [];
    for (const point of list) {
      while (out.length > 1 && turn(out.at(-2) as Point, out.at(-1) as Point, point) <= 0) {
        out.pop();
      }
      out.push(point);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

const inside = (shape: readonly Point[], point: Point) =>
  shape.every((from, at) => turn(from, shape[(at + 1) % shape.length] as Point, point) >= 0);

export function opening(city: City, screen: Screen) {
  const view = lens(screen.width, screen.height, screen.narrow);
  const cam = camera();
  aim(cam, finishedSeconds(city.wip.length), city.facing);
  const project = (building: Building, x: number, z: number, height: number) =>
    anchorOf(view, cam, { ...building, x, z, floors: (height - ROOF) / FLOOR_HEIGHT });
  const corners = (building: Building, height: number) =>
    [-1, 1].flatMap((east) =>
      [-1, 1].map((north) =>
        project(
          building,
          building.x + (east * building.width) / 2,
          building.z + (north * building.width) / 2,
          height,
        ),
      ),
    );
  const ground = (building: Building) => corners(building, 0);
  const shapeOf = (building: Building) =>
    hull([...ground(building), ...corners(building, building.floors * FLOOR_HEIGHT)]);
  const depth = ({ x, z }: Building) => x * cam.sinHeading + z * cam.cosHeading;
  const covered = () => {
    const taken = new Set<number>();
    for (const building of city.done) {
      const shape = shapeOf(building);
      const xs = shape.map(({ x }) => x);
      const ys = shape.map(({ y }) => y);
      const [left, right] = [Math.max(0, Math.min(...xs)), Math.min(screen.width, Math.max(...xs))];
      const [top, bottom] = [
        Math.max(0, Math.min(...ys)),
        Math.min(screen.height, Math.max(...ys)),
      ];
      for (let row = Math.ceil(top / STEP); row * STEP < bottom; row++) {
        for (let column = Math.ceil(left / STEP); column * STEP < right; column++) {
          if (inside(shape, { x: column * STEP, y: row * STEP })) {
            taken.add(row * screen.width + column);
          }
        }
      }
    }
    const share = (from: number) => {
      const rows = Math.ceil(screen.height / STEP) - Math.ceil(from / STEP);
      const first = Math.ceil(from / STEP) * screen.width;
      const found = [...taken].filter((key) => key >= first).length;
      return (100 * found) / (rows * Math.ceil(screen.width / STEP));
    };
    return { total: share(0), bottom: share(screen.height / 2) };
  };
  const topsSeen = (buildings: readonly Building[]) => {
    const shapes = city.done.map((other) => ({ at: depth(other), other, shape: shapeOf(other) }));
    const seen = buildings.filter((building) => {
      const top = project(building, building.x, building.z, building.floors * FLOOR_HEIGHT);
      const away = depth(building);
      const onScreen = top.x > 0 && top.x < screen.width && top.y > 0 && top.y < screen.height;
      return (
        onScreen &&
        !shapes.some(
          ({ at, other, shape }) => other !== building && at < away && inside(shape, top),
        )
      );
    });
    return seen.length / Math.max(1, buildings.length);
  };
  return { covered, topsSeen };
}
