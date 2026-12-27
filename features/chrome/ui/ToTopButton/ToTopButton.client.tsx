'use client';

import { useEffect, useState } from 'react';
import { useSectionNavigation } from '@/features/chrome/ui/SectionNavigation';
import { motionInEffect } from '@/lib/motion/motion';
import { nextToTopState, type ToTopState } from './scroll-direction';

export function ToTopButton() {
  const { copy } = useSectionNavigation();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let state: ToTopState = { visible: false, anchor: window.scrollY };
    let wasBelowTop = window.scrollY > 0;
    const onScroll = () => {
      state = nextToTopState(state, window.scrollY);
      setVisible(state.visible);
      wasBelowTop ||= window.scrollY > 0;
      if (wasBelowTop && window.scrollY === 0) {
        wasBelowTop = false;
        if (window.location.hash) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <button
      className={visible ? 'btn to-top-btn to-top-show' : 'btn to-top-btn'}
      data-variant="secondary"
      aria-label={copy.backToTopLabel}
      inert={!visible}
      onClick={() => window.scrollTo({ top: 0, behavior: motionInEffect() ? 'smooth' : 'auto' })}
      type="button"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        width="16"
        height="16"
        stroke="currentColor"
        fill="none"
        strokeWidth="2"
      >
        <path d="M6 14l6-6 6 6" />
      </svg>
    </button>
  );
}
