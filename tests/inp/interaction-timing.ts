// Pure arithmetic for the lab INP guard. It runs in Node (the spec and the Vitest unit test),
// never in the page, so a wrong percentile cannot hide behind a browser.

// The web-vitals "good" INP threshold (web.dev/articles/inp). The gate is strictly below it.
export const INP_GOOD_MS = 200;
// INP reports the 98th percentile of a page's interactions once it has 50 or more, and the
// slowest one below that: web-vitals drops one interaction per 50 and reports the next worst.
export const INP_PERCENTILE = 0.98;
// Chromium's lower bound for the Event Timing durationThreshold. Below it nothing is reported.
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

// One interaction (a tap, a key press) fires several events that share an interactionId:
// pointerdown and pointerup and click, or keydown and keyup. INP charges the longest of them.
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

// Nearest-rank percentile. With fewer than 50 values the 98th percentile is the maximum, which
// is exactly how INP behaves on a page with few interactions.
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
