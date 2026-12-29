import { describe, expect, it } from 'vitest';
import { advance, type Flight, type Pose } from './flight';

const pose = (change: Partial<Pose> = {}): Pose => ({
  turn: 0,
  tilt: 0,
  zoom: 1,
  x: 0,
  z: 0,
  ...change,
});

const flight = (change: Partial<Flight>): Flight => ({
  pose: pose(),
  speed: { turn: 0, tilt: 0, zoom: 0, x: 0, z: 0 },
  goal: null,
  limits: { radius: 1000, lowest: -1, highest: 1 },
  ...change,
});

function poseAfter(flying: Flight, seconds: number, frames: number): Pose {
  for (let frame = 0; frame < frames; frame++) advance(flying, seconds / frames);
  return flying.pose;
}

const SMOOTH = 30;
const SLOW = 3;

describe('the camera on a device that draws few frames', () => {
  it('is as near its goal as on a fast one after the same time', () => {
    const goal = pose({ turn: 1 });
    const fast = poseAfter(flight({ goal }), 0.6, SMOOTH).turn;
    const slow = poseAfter(flight({ goal: pose({ turn: 1 }) }), 0.6, SLOW).turn;
    expect(fast).toBeGreaterThan(0.9);
    expect(slow).toBeCloseTo(fast);
  });

  it('coasts as far as on a fast one after the finger leaves', () => {
    const speed = { turn: 2, tilt: 0, zoom: 0, x: 0, z: 0 };
    const fast = poseAfter(flight({ speed: { ...speed } }), 0.6, SMOOTH).turn;
    const slow = poseAfter(flight({ speed: { ...speed } }), 0.6, SLOW).turn;
    expect(fast).toBeGreaterThan(0.3);
    expect(slow).toBeCloseTo(fast);
  });
});
