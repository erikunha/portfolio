'use client';

import { useEffect } from 'react';
import { SYSFAIL_END, SYSFAIL_START } from '@/lib/dom/events';
import { reportClientError } from '@/lib/errors/report-client-error.client';

const GOVERNOR_LOAD_ERROR_PREFIX = '[CRTOverlay] frame governor failed to load:';

export function CRTOverlay() {
  useEffect(() => {
    let release: (() => void) | undefined;
    let unmounted = false;
    import('@/features/motion/ui/CRTOverlay/frame-governor')
      .then(({ acquireFrameGovernor }) => {
        if (!unmounted) release = acquireFrameGovernor({ start: SYSFAIL_START, end: SYSFAIL_END });
      })
      .catch((error: unknown) => {
        reportClientError(
          GOVERNOR_LOAD_ERROR_PREFIX,
          error instanceof Error ? error : new Error(String(error)),
        );
      });
    return () => {
      unmounted = true;
      release?.();
    };
  }, []);

  return (
    <>
      <div className="crt-vignette" data-testid="crt-vignette" aria-hidden />
      <div className="crt-scanlines" data-testid="crt-overlay" aria-hidden />
      <div className="crt-mask" data-testid="crt-mask" aria-hidden />
      <div className="crt-noise" data-testid="crt-noise" aria-hidden />
      <div className="crt-flicker" data-testid="crt-flicker" aria-hidden />
      <div className="crt-scan-beam" data-testid="crt-scan-beam" aria-hidden />
    </>
  );
}
