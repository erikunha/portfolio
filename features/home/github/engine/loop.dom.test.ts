import { afterEach, expect, it, vi } from 'vitest';
import { frameLoop, type Play } from './loop';

afterEach(() => {
  vi.unstubAllGlobals();
});

function clockAfter(gaps: readonly number[]): number {
  let draw: FrameRequestCallback = () => undefined;
  vi.stubGlobal('requestAnimationFrame', (next: FrameRequestCallback) => {
    draw = next;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  const play: Play = {
    clock: 0,
    held: 0,
    previous: 0,
    step: -1,
    on: true,
    seen: true,
    begun: true,
  };
  const drawing = { live: () => true, late: () => undefined };
  frameLoop(play, { down: false }, () => undefined, drawing).gate();
  let now = 1000;
  draw(now);
  for (const gap of gaps) {
    now += gap;
    draw(now);
  }
  return play.clock;
}

it('keeps the city on real time when each frame takes a third of a second', () => {
  expect(clockAfter([300, 300, 300, 300])).toBe(1200);
});

it('does not jump over the construction after one long stop', () => {
  expect(clockAfter([8000])).toBeLessThan(1000);
});
