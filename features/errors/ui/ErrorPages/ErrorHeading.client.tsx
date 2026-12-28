'use client';

import { type ReactNode, useEffect, useRef } from 'react';
import { scrollToStart } from '@/lib/dom/scroll-align';

export function ErrorHeading({
  children,
  describedBy,
}: {
  children: ReactNode;
  describedBy?: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    return () => {
      const addressed = document.getElementById(window.location.hash.slice(1));
      if (!addressed) return;
      scrollToStart(addressed, 'auto');
      addressed.focus({ preventScroll: true });
    };
  }, []);
  return (
    <h1 ref={ref} className="err-h1" tabIndex={-1} aria-describedby={describedBy}>
      {children}
    </h1>
  );
}
