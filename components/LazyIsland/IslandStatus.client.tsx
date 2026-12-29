'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { UnavailableBox } from '@/components/ErrorBoundary';
import { errorsClientContent, type IslandName } from '@/content/errors-client';
import type { SiteLocale } from '@/content/site-locale';
import { GATE_STATUS, type IslandGate } from '@/lib/dom/island-gate';

const onServer = () => GATE_STATUS.Idle;

export function IslandStatus({
  gate,
  hostId,
  name,
  locale,
}: {
  gate: IslandGate;
  hostId: string;
  name: IslandName;
  locale: SiteLocale;
}) {
  const status = useSyncExternalStore(gate.subscribe, gate.status, onServer);
  const [slot, setSlot] = useState<Element | null>(null);
  useEffect(() => {
    setSlot(document.getElementById(hostId)?.querySelector('.island-slot') ?? null);
  }, [hostId]);
  const copy = errorsClientContent[locale];
  const retrying = status === GATE_STATUS.Retrying;
  const stuck = status === GATE_STATUS.Stuck;
  const notices = (
    <>
      <p className="island-line" aria-live="polite">
        {status === GATE_STATUS.Waiting ? copy.waitingForNetwork : null}
        {status === GATE_STATUS.Slow ? copy.stillLoading[name] : null}
      </p>
      {status === GATE_STATUS.Failed || retrying || stuck ? (
        <UnavailableBox
          locale={locale}
          title={copy.notLoaded[name]}
          detail={gate.kept() && !stuck ? copy.typedKept : undefined}
          retry={stuck ? undefined : gate.retry}
          retrying={retrying}
        />
      ) : null}
    </>
  );
  const placed = slot === null ? notices : createPortal(notices, slot);
  return (
    <>
      {placed}
      <p className="sr-only" aria-live="polite">
        {status === GATE_STATUS.Ready ? copy.readyAnnouncement : null}
      </p>
    </>
  );
}
