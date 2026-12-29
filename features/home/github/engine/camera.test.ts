import { describe, expect, it } from 'vitest';
import { aim, camera, lens } from './camera';

describe('city camera', () => {
  it('turns with time and with the drag', () => {
    const still = camera();
    const later = camera();
    const dragged = camera();
    aim(still, 0, 0);
    aim(later, 10, 0);
    aim(dragged, 0, 1);
    expect(later.heading).toBeGreaterThan(still.heading);
    expect(dragged.heading - still.heading).toBeCloseTo(1);
    expect(still.cosHeading ** 2 + still.sinHeading ** 2).toBeCloseTo(1);
  });

  it('looks further down once the city stands', () => {
    const start = camera();
    const built = camera();
    aim(start, 0, 0);
    aim(built, 20, 0);
    expect(built.sinPitch).toBeLessThan(start.sinPitch);
  });

  it('takes its own gentle time to look down, past the end of the build', () => {
    const pitchAt = (seconds: number) => {
      const view = camera();
      aim(view, seconds, 0);
      return view.sinPitch;
    };
    expect(pitchAt(1.8)).toBeGreaterThan(pitchAt(3.6));
    expect(pitchAt(3.6)).toBe(pitchAt(20));
  });

  it.each([
    ['almost from above', -9, -1.45],
    ['near the street', 9, -0.02],
  ])('stops %s however far the drag goes, and says how much it took', (_, asked, pitch) => {
    const view = camera();
    const taken = aim(view, 0, 0, asked);
    expect(view.sinPitch).toBeCloseTo(Math.sin(pitch));
    const same = camera();
    aim(same, 0, 0, taken);
    expect(same.sinPitch).toBeCloseTo(view.sinPitch);
    expect(Math.abs(taken)).toBeLessThan(Math.abs(asked));
  });

  it('adds the tilt to the opening drop', () => {
    const start = camera();
    const tilted = camera();
    aim(start, 0, 0);
    expect(aim(tilted, 0, 0, -0.3)).toBeCloseTo(-0.3);
    expect(Math.asin(tilted.sinPitch)).toBeCloseTo(Math.asin(start.sinPitch) - 0.3);
  });

  it('frames the city right of centre beside the text, and scales with the stage height', () => {
    expect(lens(800, 350, false)).toMatchObject({ centreX: 480, centreY: 175 });
    expect(lens(1600, 700, false).focal).toBe(2 * lens(800, 350, false).focal);
  });
});
