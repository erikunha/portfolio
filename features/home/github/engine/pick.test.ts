import { describe, expect, it } from 'vitest';
import { pulls } from '@/tests/support/city-pulls';
import { aim, camera, type Lens, lens } from './camera';
import { type Building, FLOOR_HEIGHT, layout } from './layout';
import { picker } from './pick';

const SECONDS = 30;
const IN_FRONT = 60;
const COVER_FLOORS = 12;
const city = layout(pulls(120, 1), false);
const view = lens(800, 350, false);
const cam = camera();
aim(cam, SECONDS, 0);

function onScreen({ x, z, floors }: Building, { focal, distance, targetY, ...centre }: Lens) {
  const rise = floors * FLOOR_HEIGHT * 0.5 - targetY;
  const depth = x * cam.sinHeading + z * cam.cosHeading;
  const scale = focal / (distance + rise * cam.sinPitch + depth * cam.cosPitch);
  const across = x * cam.cosHeading - z * cam.sinHeading;
  const lifted = rise * cam.cosPitch - depth * cam.sinPitch;
  return { x: centre.centreX + across * scale, y: centre.centreY - lifted * scale };
}

describe('city picking', () => {
  it('finds the open building under the pointer', () => {
    const [open] = city.wip;
    if (!open) throw new Error('no open building');
    expect(picker(city, view)(onScreen(open, view), cam, SECONDS)).toBe(open);
  });

  it('gives a merged building that covers an open site, not the site behind it', () => {
    const [open] = city.wip;
    const [newest] = city.done;
    if (!(open && newest)) throw new Error('no building');
    const inFront: Building = {
      ...newest,
      order: 0,
      x: open.x - cam.sinHeading * IN_FRONT,
      z: open.z - cam.cosHeading * IN_FRONT,
      floors: COVER_FLOORS,
    };
    const covered = { ...city, all: [open, inFront] };
    const at = onScreen(inFront, view);
    expect(picker({ ...covered, all: [open] }, view)(at, cam, SECONDS)).toBe(open);
    expect(picker(covered, view)(at, cam, SECONDS)).toBe(inFront);
  });

  it('finds nothing in the sky or outside the stage', () => {
    const pick = picker(city, view);
    expect(pick({ x: 400, y: 1 }, cam, SECONDS)).toBeNull();
    expect(pick({ x: -1, y: -1 }, cam, SECONDS)).toBeNull();
  });

  it.each([-9, 9])('still finds a building after a tilt of %s to the limit', (asked) => {
    const [open] = city.wip;
    if (!open) throw new Error('no open building');
    aim(cam, SECONDS, 0, asked);
    expect(picker({ ...city, all: [open] }, view)(onScreen(open, view), cam, SECONDS)).toBe(open);
    aim(cam, SECONDS, 0);
  });

  it('cannot pick a building that has not risen', () => {
    const [newest] = city.done;
    if (!newest) throw new Error('no building');
    expect(picker(city, view)(onScreen(newest, view), cam, 0)).toBeNull();
  });
});
