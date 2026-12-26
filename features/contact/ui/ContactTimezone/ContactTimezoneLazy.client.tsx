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
  const hostRef = useRef<HTMLDivElement>(null);
  const near = useInView(hostRef, { rootMargin: `${PRELOAD_MARGIN_PX}px`, once: true });
  const [{ Live, attempt }, setLoad] = useState({ Live: FirstPanel, attempt: 0 });

  const retry = () => {
    hostRef.current?.focus({ preventScroll: true });
    setLoad({ Live: lazyPanel(), attempt: attempt + 1 });
  };
  const still = (
    <>
      <p className="ctz-hours">{copy.erikHours}</p>
      {children}
    </>
  );

  return (
    <div className="ctz-host" ref={hostRef} tabIndex={-1}>
      {near ? (
        <LazyIsland
          key={attempt}
          loading={still}
          failed={
            <div className="ctz-failed">
              <div className="ctz-notice">
                <p role="alert">{copy.failed}</p>
                <button type="button" className="eb-reload" onClick={retry}>
                  {copy.retry}
                </button>
              </div>
              {still}
            </div>
          }
        >
          <Live copy={copy} />
        </LazyIsland>
      ) : (
        still
      )}
    </div>
  );
}
