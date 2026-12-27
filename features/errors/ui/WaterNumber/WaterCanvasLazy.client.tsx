'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { motionInEffect } from '@/lib/motion/motion';
import { subscribeMotion } from '@/lib/motion/motion-change';

const offOnServer = (): boolean => false;

export function WaterCanvasLazy({ broken }: { broken: boolean }) {
  const on = useSyncExternalStore(subscribeMotion, motionInEffect, offOnServer);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!on || !canvas) return;
    let stop: (() => void) | undefined;
    let left = false;
    import('./water-scene.client')
      .then((scene) => {
        if (!left) stop = scene.startWater(canvas, broken);
      })
      .catch(() => undefined);
    return () => {
      left = true;
      stop?.();
    };
  }, [on, broken]);
  return on ? <canvas ref={ref} className="water-number__canvas" /> : null;
}
