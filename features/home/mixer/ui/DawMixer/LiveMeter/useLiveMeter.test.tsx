import { screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { PhoneMeter } from '@/features/home/mixer/ui/DawMixer/PhoneMeter/PhoneMeter.client';
import { VuMeter } from '@/features/home/mixer/ui/DawMixer/VuMeter/VuMeter.client';
import { applyMotion } from '@/lib/motion/motion';
import {
  type IntersectionObserverStub,
  installIntersectionObserver,
} from '@/tests/support/intersection-observer';
import { METER_STEP_MS } from './meter-walk';
import { METER_HOLD_MS } from './useLiveMeter.client';

const SEGMENTS = 12;
const LEVEL_PCT = 75;
const FILLED_AT_LEVEL = 9;
const LOWEST_FILLED = 2;

const litSquares = (meter: Element, litClass: string) =>
  [...meter.children].filter((square) => square.classList.contains(litClass)).length;

let observers: IntersectionObserverStub;
let mounted: MountedClient | undefined;

const advance = (steps: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(steps * METER_STEP_MS);
  });

const enterView = (element: Element, inView = true) =>
  act(async () => observers.intersectAll(element, inView));

async function mountDesktop() {
  mounted = await mountClient(
    <VuMeter segments={SEGMENTS} initialLevel={LEVEL_PCT} channelName="CH" label="VU meter" />,
  );
  const meter = screen.getByRole('slider', { name: 'CH VU meter' });
  return { meter, filled: () => litSquares(meter, 'vuSegFilled') };
}

beforeEach(() => {
  vi.useFakeTimers();
  observers = installIntersectionObserver();
  applyMotion(true, false);
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  delete document.body.dataset.motion;
});

describe('the live meter', () => {
  it('falls to a random low, then climbs back, one square per step', async () => {
    const { meter, filled } = await mountDesktop();
    await enterView(meter);
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValue(0.999);
    await advance(1);
    expect(filled()).toBe(FILLED_AT_LEVEL - 1);
    await advance(FILLED_AT_LEVEL - LOWEST_FILLED - 1);
    expect(filled()).toBe(LOWEST_FILLED);
    await advance(FILLED_AT_LEVEL - LOWEST_FILLED);
    expect(filled()).toBe(FILLED_AT_LEVEL);
  });

  it('reports the channel level to assistive technology, not the moving squares', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { meter } = await mountDesktop();
    await enterView(meter);
    await advance(4);
    expect(meter.getAttribute('aria-valuenow')).toBe(String(LEVEL_PCT));
  });

  it('stands still outside the viewport', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { meter, filled } = await mountDesktop();
    await advance(4);
    expect(filled()).toBe(FILLED_AT_LEVEL);
    await enterView(meter);
    await advance(2);
    const whenItLeft = filled();
    await enterView(meter, false);
    await advance(4);
    expect(filled()).toBe(whenItLeft);
  });

  it('rests at the channel level while the MOTION switch is off, and resumes with it', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { meter, filled } = await mountDesktop();
    await enterView(meter);
    await advance(3);
    await act(async () => applyMotion(false, false));
    expect(filled()).toBe(FILLED_AT_LEVEL);
    await advance(4);
    expect(filled()).toBe(FILLED_AT_LEVEL);
    await act(async () => applyMotion(true, false));
    await advance(2);
    expect(filled()).toBeLessThan(FILLED_AT_LEVEL);
  });

  it('holds the level a visitor sets before it moves again', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { meter, filled } = await mountDesktop();
    await enterView(meter);
    await act(async () => {
      meter.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    });
    expect(filled()).toBe(SEGMENTS);
    await advance(Math.floor(METER_HOLD_MS / METER_STEP_MS) - 1);
    expect(filled()).toBe(SEGMENTS);
    await advance(5);
    expect(filled()).toBeLessThan(SEGMENTS);
  });

  it('moves the phone meter too', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mounted = await mountClient(
      <PhoneMeter pct={LEVEL_PCT} segments={SEGMENTS} clipping={false} />,
    );
    const meter = mounted.container.firstElementChild as HTMLElement;
    expect(meter.getAttribute('aria-hidden')).toBe('true');
    expect(litSquares(meter, 'meter-fill')).toBe(FILLED_AT_LEVEL);
    await enterView(meter);
    await advance(3);
    expect(litSquares(meter, 'meter-fill')).toBe(FILLED_AT_LEVEL - 3);
  });
});
