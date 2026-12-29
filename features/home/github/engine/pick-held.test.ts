import { expect, it } from 'vitest';
import { pulls } from '@/tests/support/city-pulls';
import { aim, camera, lens, project } from './camera';
import { FLOOR_HEIGHT, layout } from './layout';
import { picker } from './pick';

it('checks only the held building until the pointer leaves or the building is out of view', () => {
  const city = layout(pulls(120, 1), false);
  const view = lens(800, 350, false);
  const cam = camera();
  const seconds = 30;
  aim(cam, seconds, 0);
  const [open] = city.wip;
  if (!open) throw new Error('no open building');
  const at = { x: 0, y: 0 };
  project(view, cam, [open.x, (open.floors * FLOOR_HEIGHT) / 2, open.z], at);
  let reads = 0;
  const all = city.all.map((building) =>
    building === open
      ? open
      : {
          ...building,
          get pull() {
            reads++;
            return building.pull;
          },
        },
  );
  const pick = picker({ ...city, all }, view);
  expect(pick(at, cam, seconds)).toBe(open);
  expect(reads).toBeGreaterThan(0);
  reads = 0;
  expect(pick(at, cam, seconds)).toBe(open);
  expect(reads).toBe(0);
  expect(pick(at, { ...cam, x: cam.x + 10000 }, seconds)).toBeNull();
  expect(pick(at, cam, seconds)).toBe(open);
  expect(reads).toBeGreaterThan(0);
  expect(pick({ x: -1, y: -1 }, cam, seconds)).toBeNull();
  reads = 0;
  expect(pick(at, cam, seconds)).toBe(open);
  expect(reads).toBeGreaterThan(0);
});
