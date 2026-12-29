'use client';

import type { MetricWithAttribution } from 'web-vitals/attribution';
import { onCLS, onINP, onLCP } from 'web-vitals/attribution';
import { VITALS_ENDPOINT } from '@/features/measured/wire/metrics';
import { toWireMetric, type WireMetric, type WirePayload } from '@/features/measured/wire/wire';

const PAYLOAD_TYPE = 'application/json';
const MAX_UPDATE_BEACONS = 2;

function buildPayload(
  metrics: WireMetric[],
  firstOfView: boolean,
  measuredUrl = window.location.href,
): WirePayload {
  // biome-ignore lint/style/noProcessEnv: next.config.ts inlines RELEASE into the client bundle at build, which needs the literal process.env.RELEASE, and the client closure must not import the zod env schema
  const release = process.env.RELEASE;
  return {
    path: new URL(measuredUrl).pathname,
    vw: window.innerWidth,
    ...(release === undefined ? {} : { release }),
    ...(firstOfView ? { firstOfView } : {}),
    metrics,
  };
}

export function collectVitals(): void {
  const pending = new Map<string, WireMetric>();
  const sent = new Map<string, WireMetric>();
  let updates = 0;
  let measuredUrl: string | undefined;

  const record = (metric: MetricWithAttribution): void => {
    const wire = toWireMetric(metric);
    if (!wire) return;
    const last = sent.get(wire.name);
    if (
      last &&
      (updates === MAX_UPDATE_BEACONS || last.id !== wire.id || last.value === wire.value)
    ) {
      pending.delete(wire.name);
      return;
    }
    measuredUrl = metric.navigationURL;
    pending.set(wire.name, wire);
  };

  const flush = (): void => {
    if (pending.size === 0) return;
    const metrics = [...pending.values()];
    const body = new Blob([JSON.stringify(buildPayload(metrics, sent.size === 0, measuredUrl))], {
      type: PAYLOAD_TYPE,
    });
    if (metrics.some(({ name }) => sent.has(name))) updates += 1;
    for (const wire of metrics) sent.set(wire.name, wire);
    pending.clear();
    navigator.sendBeacon(VITALS_ENDPOINT, body);
  };

  onLCP(record);
  onINP(record);
  onCLS(record);

  const flushWhenHidden = (): void => {
    if (document.visibilityState === 'hidden') flush();
  };
  document.addEventListener('visibilitychange', flushWhenHidden);
  window.addEventListener('pagehide', flushWhenHidden);
}
