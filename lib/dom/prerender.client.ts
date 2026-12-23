'use client';

import { type ReactNode, useSyncExternalStore } from 'react';

const PRERENDERING_CHANGE = 'prerenderingchange';

type PrerenderDocument = Document & { prerendering?: boolean };

export function isPrerendering(): boolean {
  return (document as PrerenderDocument).prerendering === true;
}

function isActivated(): boolean {
  return !isPrerendering();
}

function isActivatedOnServer(): boolean {
  return false;
}

function subscribeActivation(notify: () => void): () => void {
  document.addEventListener(PRERENDERING_CHANGE, notify, { once: true });
  return () => document.removeEventListener(PRERENDERING_CHANGE, notify);
}

export function activationStartMs(): number {
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return navigation?.activationStart ?? 0;
}

export function afterActivation(run: () => void): () => void {
  if (isActivated()) {
    run();
    return () => undefined;
  }
  return subscribeActivation(run);
}

export function AfterActivation({ children }: { children: ReactNode }): ReactNode {
  const activated = useSyncExternalStore(subscribeActivation, isActivated, isActivatedOnServer);
  return activated ? children : null;
}
