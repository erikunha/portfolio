'use client';

import { isAutomatedBrowser } from '@/features/measured/wire/automation';
import { AUTOMATED_LOAD_BODY, VITALS_ENDPOINT } from '@/features/measured/wire/metrics';

const IDLE_TIMEOUT_MS = 4000;
const IDLE_FALLBACK_MS = 2000;
const PAYLOAD_TYPE = 'application/json';

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
};

let started = false;

function whenIdle(task: () => void): void {
  const win = window as IdleWindow;
  if (win.requestIdleCallback) win.requestIdleCallback(task, { timeout: IDLE_TIMEOUT_MS });
  else setTimeout(task, IDLE_FALLBACK_MS);
}

function afterLoad(task: () => void): void {
  if (document.readyState === 'complete') task();
  else window.addEventListener('load', task, { once: true });
}

function sendAutomatedLoadCount(): void {
  navigator.sendBeacon(
    VITALS_ENDPOINT,
    new Blob([JSON.stringify(AUTOMATED_LOAD_BODY)], { type: PAYLOAD_TYPE }),
  );
}

export function startVitalsReporting(): void {
  if (started || typeof window === 'undefined') return;
  if (typeof navigator.sendBeacon !== 'function') return;
  if (isAutomatedBrowser(navigator)) {
    started = true;
    afterLoad(() => whenIdle(sendAutomatedLoadCount));
    return;
  }
  if (!('PerformanceObserver' in window)) return;
  started = true;
  afterLoad(() =>
    whenIdle(() => {
      void import('@/features/measured/ui/collect.client').then(({ collectVitals }) =>
        collectVitals(),
      );
    }),
  );
}
