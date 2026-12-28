const PENDING_ALIGNMENT_TIMEOUT_MS = 3000;
const AIM_TOLERANCE_PX = 2;
const SCROLL_IDLE_MS = 150;
const USER_SCROLL_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

let pendingAlignment: AbortController | null = null;

export function cancelPendingAlignment() {
  pendingAlignment?.abort();
  pendingAlignment = null;
}

function aimedScrollY(target: HTMLElement): number {
  const padding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
  const margin = Number.parseFloat(getComputedStyle(target).scrollMarginTop);
  return window.scrollY + target.getBoundingClientRect().top - (padding || 0) - (margin || 0);
}

function onScrollRest(rested: () => void, signal: AbortSignal) {
  window.addEventListener('scrollend', rested, { signal });
  if ('onscrollend' in window) return;
  let idle = 0;
  const wait = () => {
    clearTimeout(idle);
    idle = setTimeout(rested, SCROLL_IDLE_MS) as unknown as number;
  };
  addEventListener('scroll', wait, { passive: true, signal });
  signal.addEventListener('abort', () => clearTimeout(idle), { once: true });
}

function alignAtRest(target: HTMLElement, aim: number) {
  const alignment = new AbortController();
  pendingAlignment = alignment;
  const { signal } = alignment;
  const cancel = () => alignment.abort();
  const isAt = (position: number) => Math.abs(window.scrollY - position) <= AIM_TOLERANCE_PX;
  let mark = aim;
  let rested = false;
  const land = () => {
    target.scrollIntoView({ block: 'start' });
    mark = window.scrollY;
  };
  const settling = new ResizeObserver(() => {
    if (isAt(aimedScrollY(target))) mark = window.scrollY;
    else if (isAt(mark)) land();
    else cancel();
  });
  signal.addEventListener('abort', () => settling.disconnect(), { once: true });
  if (isAt(aim)) settling.observe(document.body);
  onScrollRest(() => {
    if (!isAt(mark)) {
      if (rested) cancel();
      return;
    }
    if (rested) return;
    rested = true;
    land();
    settling.observe(document.body);
  }, signal);
  for (const type of USER_SCROLL_EVENTS) {
    window.addEventListener(type, cancel, { once: true, passive: true, signal });
  }
  const timeout = window.setTimeout(cancel, PENDING_ALIGNMENT_TIMEOUT_MS);
  signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true });
}

export function scrollToStart(target: HTMLElement, behavior: ScrollBehavior) {
  cancelPendingAlignment();
  const aim = aimedScrollY(target);
  target.scrollIntoView({ behavior, block: 'start' });
  alignAtRest(target, aim);
}
