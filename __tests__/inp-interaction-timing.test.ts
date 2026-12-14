import { describe, expect, it } from 'vitest';
import {
  EVENT_TIMING_THRESHOLD_MS,
  groupInteractions,
  INP_GOOD_MS,
  INP_PERCENTILE,
  inp,
  percentile,
} from '../tests/inp/interaction-timing';

const event = (interactionId: number, name: string, duration: number) => ({
  interactionId,
  name,
  duration,
  startTime: 0,
});

// The rule web-vitals applies: sort the interaction durations from slowest to fastest and drop
// one interaction for every 50 the page made.
function webVitalsInp(durations: readonly number[]): number {
  const slowestFirst = [...durations].sort((a, b) => b - a);
  return slowestFirst[Math.min(slowestFirst.length - 1, Math.floor(slowestFirst.length / 50))] ?? 0;
}

describe('groupInteractions', () => {
  it('charges an interaction the longest of the events that share its id', () => {
    const grouped = groupInteractions([
      event(7, 'pointerdown', 24),
      event(7, 'pointerup', 96),
      event(7, 'click', 40),
      event(8, 'keydown', 32),
    ]);
    expect(grouped).toEqual([
      { interactionId: 7, duration: 96, events: ['pointerdown', 'pointerup', 'click'] },
      { interactionId: 8, duration: 32, events: ['keydown'] },
    ]);
  });

  it('ignores events with no interaction id, such as hover and scroll-adjacent events', () => {
    expect(groupInteractions([event(0, 'mouseover', 500), event(3, 'click', 40)])).toEqual([
      { interactionId: 3, duration: 40, events: ['click'] },
    ]);
  });

  it('keeps each event name once and returns the interactions in id order', () => {
    const grouped = groupInteractions([
      event(9, 'keydown', 10),
      event(2, 'keydown', 20),
      event(9, 'keydown', 30),
    ]);
    expect(grouped.map((entry) => entry.interactionId)).toEqual([2, 9]);
    expect(grouped[1]).toMatchObject({ duration: 30, events: ['keydown'] });
  });
});

describe('the 98th percentile', () => {
  it('is the slowest interaction while the page has fewer than 50', () => {
    expect(percentile([10, 300, 20], INP_PERCENTILE)).toBe(300);
    const forty = [...Array.from({ length: 39 }, () => 40), 280];
    expect(percentile(forty, INP_PERCENTILE)).toBe(280);
  });

  it('drops the single slowest interaction at 50 and judges the next', () => {
    const fifty = [...Array.from({ length: 49 }, () => 40), 400];
    expect(percentile(fifty, INP_PERCENTILE)).toBe(40);
    const twoSlow = [...Array.from({ length: 48 }, () => 40), 250, 400];
    expect(percentile(twoSlow, INP_PERCENTILE)).toBe(250);
  });

  it('matches the web-vitals rule for every interaction count from 1 to 300', () => {
    for (let count = 1; count <= 300; count += 1) {
      const durations = Array.from({ length: count }, (_, index) => ((index * 37) % 211) + 8);
      expect(percentile(durations, INP_PERCENTILE), `${count} interactions`).toBe(
        webVitalsInp(durations),
      );
    }
  });

  it('reports NaN for no interactions, so an unobserved page cannot read as fast', () => {
    expect(Number.isNaN(inp([]))).toBe(true);
  });

  it('puts a 300ms handler over the threshold the gate holds', () => {
    const interactions = groupInteractions([event(1, 'click', 300), event(1, 'pointerup', 16)]);
    expect(inp(interactions)).toBeGreaterThanOrEqual(INP_GOOD_MS);
  });
});

describe('the thresholds', () => {
  it('hold the web-vitals good threshold and the lowest duration Chromium reports', () => {
    expect(INP_GOOD_MS).toBe(200);
    expect(INP_PERCENTILE).toBe(0.98);
    expect(EVENT_TIMING_THRESHOLD_MS).toBe(16);
  });
});
