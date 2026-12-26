'use client';

import { type ComponentProps, lazy, Suspense, useSyncExternalStore } from 'react';

const MatrixRain = lazy(() =>
  import('./MatrixRain.client').then((m) => ({ default: m.MatrixRain })),
);

const subscribeNothing = (): (() => void) => () => undefined;
const isClient = (): boolean => true;
const isClientOnServer = (): boolean => false;

export function MatrixRainLazy(props: ComponentProps<typeof MatrixRain>) {
  const hydrated = useSyncExternalStore(subscribeNothing, isClient, isClientOnServer);
  return hydrated ? (
    <Suspense fallback={null}>
      <MatrixRain {...props} />
    </Suspense>
  ) : null;
}
