'use client';

import { ErrorBoundary } from '@/components/ErrorBoundary';
import { MatrixRainLazy } from '@/components/responsive/MatrixRain';
import {
  RAIN_DESKTOP_PROFILE,
  RAIN_MOBILE_PROFILE,
} from '@/components/responsive/MatrixRain/rain-tokens';
import { useBreakpoint } from '@/lib/hooks/use-breakpoint.client';
import { TypeReveal } from '../TypeReveal';

export function GlobalMotion() {
  const { isMobile } = useBreakpoint();

  const rain = isMobile ? RAIN_MOBILE_PROFILE : RAIN_DESKTOP_PROFILE;

  return (
    <>
      <ErrorBoundary fallback={null}>
        <MatrixRainLazy
          fontSize={rain.fontSize}
          speed={rain.speed}
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 'var(--z-rain)',
            opacity: rain.opacity,
          }}
        />
      </ErrorBoundary>
      <TypeReveal />
    </>
  );
}
