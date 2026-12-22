import { describe, expect, it } from 'vitest';
import {
  type EventRecord,
  type InteractionSnapshot,
  measureInteractionWindow,
} from '../tests/inp/interaction-timing';

const start: InteractionSnapshot = { count: 7, timeOrigin: 42, time: 100 };
const end = (count: number): InteractionSnapshot => ({ ...start, count: count + 7, time: 200 });
const event = (
  interactionId: number,
  duration: number,
  startTime = 150,
  name = 'keydown',
): EventRecord => ({ interactionId, duration, startTime, name });

const nineFastOneSlow = [
  ...Array.from({ length: 9 }, (_, index) => event(index + 1, 24)),
  event(10, 216),
];

const observed = (milliseconds: number) => ({ kind: 'observed', milliseconds });

describe('ranking against the native interaction count', () => {
  it('counts the inputs below the reporting floor in the population', () => {
    expect(measureInteractionWindow(nineFastOneSlow, start, end(50), 50)).toMatchObject({
      nativeCount: 50,
      interactions: { length: 10 },
      reading: observed(24),
    });
  });

  it('drops one of the slowest for every 50 native interactions', () => {
    const twoSlow = [...nineFastOneSlow, event(11, 200)];
    const readings = [49, 50, 99, 100].map(
      (count) => measureInteractionWindow(twoSlow, start, end(count), 10).reading,
    );

    expect(readings).toEqual([observed(216), observed(200), observed(200), observed(24)]);
  });

  it('reports the floor as an upper bound when the selected rank was never reported', () => {
    for (const records of [[], [event(1, 216)]]) {
      expect(measureInteractionWindow(records, start, end(50), 50)).toMatchObject({
        nativeCount: 50,
        interactions: { length: records.length },
        reading: { kind: 'upper-bound', milliseconds: 16 },
      });
    }
    expect(measureInteractionWindow([], start, end(10), 10).reading).toEqual({
      kind: 'upper-bound',
      milliseconds: 16,
    });
    expect(measureInteractionWindow([event(1, 16)], start, end(1), 1).reading).toEqual(
      observed(16),
    );
  });

  it('excludes records that start outside the measured window', () => {
    const records = [
      event(1, 24, 100),
      event(2, 32, 199),
      event(1, 312, 99, 'keyup'),
      event(3, 320, 200),
      event(4, 328, 201),
    ];

    expect(measureInteractionWindow(records, start, end(2), 1)).toEqual({
      nativeCount: 2,
      interactions: [
        { interactionId: 1, duration: 24, events: ['keydown'] },
        { interactionId: 2, duration: 32, events: ['keydown'] },
      ],
      reading: observed(32),
    });
  });
});

const SNAPSHOTS = 'invalid native Event Timing snapshots';
const records = [event(1, 216), event(2, 24)];
type Rejection = {
  label: string;
  from?: InteractionSnapshot | null;
  to?: InteractionSnapshot | null;
  minimum?: number;
  seen?: EventRecord[];
  droppedEntries?: number;
  reason: string;
};

const rejections: Rejection[] = [
  { label: 'observer unavailable at start', from: null, reason: SNAPSHOTS },
  { label: 'observer unavailable at end', to: null, reason: SNAPSHOTS },
  {
    label: 'counter unavailable at start',
    from: { ...start, count: undefined },
    reason: SNAPSHOTS,
  },
  { label: 'counter unavailable at end', to: { ...end(50), count: undefined }, reason: SNAPSHOTS },
  { label: 'negative initial counter', from: { ...start, count: -7 }, reason: SNAPSHOTS },
  { label: 'fractional initial counter', from: { ...start, count: 7.5 }, reason: SNAPSHOTS },
  {
    label: 'counter that is not a number',
    to: { ...end(50), count: Number.NaN },
    reason: SNAPSHOTS,
  },
  { label: 'counter rolls back', to: end(-1), reason: SNAPSHOTS },
  { label: 'different document', to: { ...end(50), timeOrigin: 43 }, reason: SNAPSHOTS },
  {
    label: 'infinite time origin',
    from: { ...start, timeOrigin: Number.POSITIVE_INFINITY },
    to: { ...end(50), timeOrigin: Number.POSITIVE_INFINITY },
    reason: SNAPSHOTS,
  },
  { label: 'clock goes backwards', to: { ...end(50), time: 99 }, reason: SNAPSHOTS },
  { label: 'clock has no elapsed time', to: { ...end(50), time: 100 }, reason: SNAPSHOTS },
  {
    label: 'infinite clock',
    to: { ...end(50), time: Number.POSITIVE_INFINITY },
    reason: SNAPSHOTS,
  },
  {
    label: 'no native inputs',
    to: end(0),
    seen: [],
    minimum: 1,
    reason: 'got 0 native and 0 observed',
  },
  {
    label: 'too few native inputs',
    to: end(9),
    minimum: 10,
    reason: 'expected at least 10 native interactions',
  },
  {
    label: 'more observed interactions than native ones',
    to: end(1),
    minimum: 1,
    reason: 'got 1 native and 2 observed',
  },
  {
    label: 'observer dropped entries',
    droppedEntries: 1,
    reason: 'Event Timing dropped 1 entries',
  },
];

describe('a run that cannot be judged', () => {
  it.each(rejections)('is invalid: $label', (rejection) => {
    const { reading } = measureInteractionWindow(
      rejection.seen ?? records,
      rejection.from === undefined ? start : rejection.from,
      rejection.to === undefined ? end(50) : rejection.to,
      rejection.minimum ?? 50,
      rejection.droppedEntries,
    );

    expect(reading).toEqual({ kind: 'invalid', reason: expect.stringContaining(rejection.reason) });
  });
});
