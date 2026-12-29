'use client';

import { usePathname } from 'next/navigation';
import { type ComponentProps, useCallback, useEffect, useRef } from 'react';
import type { IslandName } from '@/content/errors-client';
import { localeOfPath } from '@/content/site-locale';
import { type IslandGate, watchForUse } from '@/lib/dom/island-gate';
import { readMotion } from '@/lib/motion/motion';
import { subscribeMotion } from '@/lib/motion/motion-change';
import { IslandStatus } from './IslandStatus.client';
import { LazyIsland } from './LazyIsland.client';

function OnMount({ run }: { run: () => void }) {
  useEffect(run, [run]);
  return null;
}

export function OnDemandIsland({
  gate,
  hostId,
  name,
  loading,
  children,
  ...island
}: ComponentProps<typeof LazyIsland> & { gate: IslandGate; hostId: string; name: IslandName }) {
  const pathLocale = localeOfPath(usePathname());
  const committed = useRef(false);
  const watch = useRef<ReturnType<typeof watchForUse>>(null);

  useEffect(() => {
    if (committed.current) return undefined;
    const host = document.getElementById(hostId);
    if (host) gate.attach(host);
    if (!host || !readMotion()) gate.open();
    if (!host) return undefined;
    const current = watchForUse(host, gate.open, gate.use, gate.act);
    watch.current = current;
    const unsubscribe = subscribeMotion((on) => {
      if (!on) gate.open();
    });
    return () => {
      current.release();
      unsubscribe();
    };
  }, [gate, hostId]);

  const onCommit = useCallback(() => {
    committed.current = true;
    watch.current?.replay();
  }, []);

  return (
    <div className="lazy-island">
      <LazyIsland
        {...island}
        loading={
          <>
            <OnMount run={gate.openWithoutMarkup} />
            {loading}
          </>
        }
      >
        {children}
        <OnMount run={onCommit} />
      </LazyIsland>
      <IslandStatus gate={gate} hostId={hostId} name={name} locale={island.locale ?? pathLocale} />
    </div>
  );
}
