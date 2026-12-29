'use client';

import { lazy, useRef } from 'react';
import { LazyIsland } from '@/components/LazyIsland';
import { useInView } from '@/lib/hooks/use-in-view.client';

import type { CityCanvasProps } from './CityCanvas.client';

const PRELOAD_MARGIN_PX = 400;

const CityCanvas = lazy(() =>
  import('./CityCanvas.client').then((module) => ({ default: module.CityCanvas })),
);

export function CityCanvasLazy(props: CityCanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const near = useInView(host, { rootMargin: `${PRELOAD_MARGIN_PX}px`, once: true });
  return (
    <div ref={host} className="size-full">
      {near ? (
        <LazyIsland loading={null} failed={<span data-city="none" />} locale={props.locale}>
          <CityCanvas {...props} />
        </LazyIsland>
      ) : null}
    </div>
  );
}
