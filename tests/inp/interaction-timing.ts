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
