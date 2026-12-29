import { MS_PER_MINUTE } from '@/lib/time/time';

const ACTIVITY = [
  'pointerdown',
  'pointermove',
  'pointerup',
  'pointercancel',
  'wheel',
  'gesturechange',
  'keydown',
  'focusin',
  'input',
  'click',
];

const PROTECTED =
  ':has(input[type="range"]:focus, .city-open:focus-visible, .city-back:focus-visible)';

export function watchIdle(
  section: HTMLElement,
  signal: AbortSignal,
  resume: (protectedFocus: () => boolean) => boolean,
) {
  let until = Infinity;
  const protectedFocus = () => section.matches(PROTECTED);
  const active = () => {
    until = performance.now() + MS_PER_MINUTE;
  };
  for (const type of ACTIVITY) {
    section.addEventListener(type, active, { capture: true, passive: true, signal });
  }
  return () => {
    if (until === 0) return false;
    if (performance.now() < until || protectedFocus()) return true;
    if (signal.aborted || !resume(protectedFocus)) return true;
    until = 0;
    return false;
  };
}
