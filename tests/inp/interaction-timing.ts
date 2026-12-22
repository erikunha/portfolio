export const INP_GOOD_MS = 200;
export const INP_PERCENTILE = 0.98;
export const EVENT_TIMING_THRESHOLD_MS = 16;

export type EventRecord = {
  interactionId: number;
  name: string;
  duration: number;
  startTime: number;
};

export type Interaction = {
  interactionId: number;
  duration: number;
  events: string[];
};

export function groupInteractions(records: readonly EventRecord[]): Interaction[] {
  const byId = new Map<number, Interaction>();
  for (const record of records) {
    if (record.interactionId <= 0) continue;
    const seen = byId.get(record.interactionId);
    if (seen === undefined) {
      byId.set(record.interactionId, {
        interactionId: record.interactionId,
        duration: record.duration,
        events: [record.name],
      });
      continue;
    }
    seen.duration = Math.max(seen.duration, record.duration);
    if (!seen.events.includes(record.name)) seen.events.push(record.name);
  }
  return [...byId.values()].sort((a, b) => a.interactionId - b.interactionId);
}

export function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil(fraction * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] as number;
}

export function inp(interactions: readonly Interaction[]): number {
  return percentile(
    interactions.map((interaction) => interaction.duration),
    INP_PERCENTILE,
  );
}

export const INP_INTERACTIONS_PER_OUTLIER = 50;
export const READING_KIND = {
  observed: 'observed',
  upperBound: 'upper-bound',
  invalid: 'invalid',
} as const;

export type InteractionSnapshot = {
  count: number | undefined;
  timeOrigin: number;
  time: number;
};

export type InteractionMeasurement = {
  nativeCount: number | null;
  interactions: Interaction[];
  reading:
    | { kind: typeof READING_KIND.observed | typeof READING_KIND.upperBound; milliseconds: number }
    | { kind: typeof READING_KIND.invalid; reason: string };
};

function validSnapshot(
  snapshot: InteractionSnapshot | null,
): snapshot is InteractionSnapshot & { count: number } {
  return (
    snapshot !== null &&
    snapshot.count !== undefined &&
    Number.isSafeInteger(snapshot.count) &&
    snapshot.count >= 0 &&
    Number.isFinite(snapshot.timeOrigin) &&
    Number.isFinite(snapshot.time)
  );
}

export function measureInteractionWindow(
  records: readonly EventRecord[],
  start: InteractionSnapshot | null,
  end: InteractionSnapshot | null,
  minimum: number,
  droppedEntries = 0,
): InteractionMeasurement {
  if (
    !validSnapshot(start) ||
    !validSnapshot(end) ||
    start.timeOrigin !== end.timeOrigin ||
    start.time >= end.time ||
    start.count > end.count
  ) {
    return {
      nativeCount: null,
      interactions: [],
      reading: { kind: READING_KIND.invalid, reason: 'invalid native Event Timing snapshots' },
    };
  }

  const nativeCount = end.count - start.count;
  const interactions = groupInteractions(
    records.filter((record) => record.startTime >= start.time && record.startTime < end.time),
  );
  const population = { nativeCount, interactions };

  if (droppedEntries > 0) {
    return {
      ...population,
      reading: {
        kind: READING_KIND.invalid,
        reason: `Event Timing dropped ${droppedEntries} entries`,
      },
    };
  }
  if (nativeCount < minimum || interactions.length > nativeCount) {
    return {
      ...population,
      reading: {
        kind: READING_KIND.invalid,
        reason: `expected at least ${minimum} native interactions and no more observed than native, got ${nativeCount} native and ${interactions.length} observed`,
      },
    };
  }

  const slowestFirst = interactions.map(({ duration }) => duration).sort((a, b) => b - a);
  const selected = slowestFirst[Math.floor(nativeCount / INP_INTERACTIONS_PER_OUTLIER)];
  return {
    ...population,
    reading:
      selected === undefined
        ? { kind: READING_KIND.upperBound, milliseconds: EVENT_TIMING_THRESHOLD_MS }
        : { kind: READING_KIND.observed, milliseconds: selected },
  };
}
