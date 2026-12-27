import { MAIN_CONTENT_ID } from '@/components/PageMain';
import { HOME_SECTION_ID } from '@/lib/dom/section-spy';
import { motionInEffect } from '@/lib/motion/motion';

const PENDING_CORRECTION_TIMEOUT_MS = 3000;
const AIM_TOLERANCE_PX = 2;
const USER_SCROLL_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

let pendingCorrection: AbortController | null = null;

function scrollBehavior(): ScrollBehavior {
  return motionInEffect() ? 'smooth' : 'auto';
}

export function jumpTarget(id: string): HTMLElement | null {
  return document.getElementById(id === HOME_SECTION_ID ? MAIN_CONTENT_ID : id);
}

function aimedScrollY(target: HTMLElement): number {
  const padding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
  const margin = Number.parseFloat(getComputedStyle(target).scrollMarginTop);
  return window.scrollY + target.getBoundingClientRect().top - (padding || 0) - (margin || 0);
}

function correctWhenSettled(target: HTMLElement, aim: number) {
  const correction = new AbortController();
  pendingCorrection = correction;
  const { signal } = correction;
  const cancel = () => correction.abort();
  window.addEventListener(
    'scrollend',
    () => {
      cancel();
      if (Math.abs(window.scrollY - aim) <= AIM_TOLERANCE_PX) {
        target.scrollIntoView({ block: 'start' });
      }
    },
    { once: true, signal },
  );
  for (const type of USER_SCROLL_EVENTS) {
    window.addEventListener(type, cancel, { once: true, passive: true, signal });
  }
  const timeout = window.setTimeout(cancel, PENDING_CORRECTION_TIMEOUT_MS);
  signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true });
}

export function jumpToSection(id: string): boolean {
  const target = jumpTarget(id);
  if (!target) return false;
  pendingCorrection?.abort();
  pendingCorrection = null;
  const behavior = scrollBehavior();
  if (id === HOME_SECTION_ID) window.scrollTo({ top: 0, behavior });
  else {
    const aim = aimedScrollY(target);
    target.scrollIntoView({ behavior, block: 'start' });
    correctWhenSettled(target, aim);
  }
  target.focus({ preventScroll: true });
  window.history.replaceState(
    null,
    '',
    id === HOME_SECTION_ID ? window.location.pathname + window.location.search : `#${id}`,
  );
  return true;
}
