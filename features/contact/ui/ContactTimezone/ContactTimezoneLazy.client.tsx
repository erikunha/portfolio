'use client';

import { lazy, type ReactNode, useRef, useState } from 'react';
import { LazyIsland } from '@/components/LazyIsland';
import type { ContactContent } from '@/content/contact';
import { useInView } from '@/lib/hooks/use-in-view.client';

const PRELOAD_MARGIN_PX = 400;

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
  copy: ContactContent['timezone'];
}) {
  const hostRef = useRef<HTMLFieldSetElement>(null);
  const near = useInView(hostRef, { rootMargin: `${PRELOAD_MARGIN_PX}px`, once: true });
  const [[Live, attempt], setLoad] = useState<[typeof FirstPanel, number]>([FirstPanel, 0]);
  const [landed, setLanded] = useState(0);

  const retry = () => {
    hostRef.current?.focus({ preventScroll: true });
    setLoad([lazyPanel(), attempt + 1]);
  };
  const still = (
    <>
      <p className="ctz-hours">{copy.erikHours}</p>
      {children}
    </>
  );
  const failure = (sentence: string, exit: ReactNode) => (
    <div className="ctz-failed">
      <p role="alert">{sentence}</p>
      {exit}
      {still}
    </div>
  );

  return (
    <fieldset className="ctz-host" ref={hostRef} tabIndex={-1} aria-label={copy.title}>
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
          failed={failure(
            copy.failed,
            <button type="button" className="eb-reload" onClick={retry}>
              {copy.retry}
            </button>,
          )}
          stale={failure(
            copy.stale,
            <a className="eb-reload" href={window.location.pathname}>
              {copy.reload}
            </a>,
          )}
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
