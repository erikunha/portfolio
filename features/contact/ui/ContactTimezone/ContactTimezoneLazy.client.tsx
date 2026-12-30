'use client';

import { lazy, type ReactNode, useRef, useState } from 'react';
import { LazyIsland } from '@/components/LazyIsland';
import type { TimezonePanelCopy } from '@/content/contact';
import { PRELOAD_MARGIN_PX } from '@/lib/dom/in-view';
import { requestChunkRecovery } from '@/lib/errors/request-chunk-recovery.client';
import { useInView } from '@/lib/hooks/use-in-view.client';

function lazyPanel() {
  return lazy(() =>
    import('./ContactTimezone.client').then((module) => ({ default: module.ContactTimezone })),
  );
}

const FirstPanel = lazyPanel();

export function ContactTimezoneLazy({
  children,
  copy,
}: {
  children: ReactNode;
  copy: TimezonePanelCopy;
}) {
  const hostRef = useRef<HTMLFieldSetElement>(null);
  const near = useInView(hostRef, { rootMargin: `${PRELOAD_MARGIN_PX}px`, once: true });
  const [[Live, attempt], setLoad] = useState<[typeof FirstPanel, number]>([FirstPanel, 0]);
  const [landed, setLanded] = useState(0);

  const retry = () => {
    requestChunkRecovery(null, undefined, true);
    hostRef.current?.focus({ preventScroll: true });
    setLoad([lazyPanel(), attempt + 1]);
  };
  const still = (
    <>
      {children}
      <p className="ctz-hours">{copy.erikHours}</p>
    </>
  );
  const failure = (sentence: string, label: string, act: () => void) => (
    <div className="ctz-failed">
      <p role="alert">{sentence}</p>
      <button type="button" className="eb-reload" onClick={act}>
        {label}
      </button>
      {still}
    </div>
  );

  return (
    <fieldset className="ctz-host" ref={hostRef} tabIndex={-1} aria-label={copy.panelLabel}>
      {attempt > 0 && (
        <p role="status" className="sr-only">
          {landed === attempt && copy.loaded}
        </p>
      )}
      {near ? (
        <LazyIsland
          key={attempt}
          asked={attempt > 0}
          loading={still}
          failed={failure(copy.failed, copy.retry, retry)}
          stale={failure(copy.stale, copy.reload, () => window.location.reload())}
        >
          <Live copy={copy} />
          {attempt > 0 && <i hidden ref={() => setLanded(attempt)} />}
        </LazyIsland>
      ) : (
        still
      )}
    </fieldset>
  );
}
