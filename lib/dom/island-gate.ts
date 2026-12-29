import { reportClientError } from '@/lib/errors/report-client-error.client';
import { requestChunkRecovery } from '@/lib/errors/request-chunk-recovery.client';
import { focusUnlessElsewhere } from './focus-unless-elsewhere';
import { observeInView, PRELOAD_MARGIN_PX, WHEN_UNSUPPORTED } from './in-view';
import { typedField } from './typed-text';

const FOCUS_EVENT = 'focusin';
const BLUR_EVENT = 'blur';
const INTENT_EVENTS = ['pointerdown', 'keydown', 'input', 'click', 'submit'] as const;
const SUBMIT_EVENT = 'submit';
const SLOW_NOTICE_MS = 1000;
const POINTER_EVENT = 'pointerdown';
const MOVE_EVENTS = ['scroll', 'wheel', 'touchstart'] as const;
const ON_SCREEN_PX = 0;
const CLICK_EVENT = 'click';
const KEYBOARD_CLICK_DETAIL = 0;
const VIEWPORT_TOP = 0;
const KEY_EVENT = 'keydown';
const ONLINE_EVENT = 'online';
const HASH_EVENT = 'hashchange';
const HELD_CONTROL = 'button[type="button"]:not(.eb-reload)';
const REPORT_PREFIX = '[OnDemandIsland]';
const retryFocus = new WeakMap<Element, HTMLElement>();

export const GATE_STATUS = {
  Idle: 'idle',
  Waiting: 'waiting',
  Slow: 'slow',
  Failed: 'failed',
  Retrying: 'retrying',
  Stuck: 'stuck',
  Ready: 'ready',
} as const;

type GateStatus = (typeof GATE_STATUS)[keyof typeof GATE_STATUS];

function createGateStatus() {
  let used = false;
  let status: GateStatus = GATE_STATUS.Idle;
  let resume: () => void = () => undefined;
  let told = false;
  let kept = false;
  let done = false;
  let notice: number | undefined;
  const listeners = new Set<() => void>();
  const read = (): GateStatus =>
    status === GATE_STATUS.Waiting && !used ? GATE_STATUS.Idle : status;
  const show = (next: GateStatus) => {
    status = next;
    told ||= read() !== GATE_STATUS.Idle;
    for (const listener of listeners) listener();
  };
  const quiet = () => {
    done = true;
    window.clearTimeout(notice);
  };
  const stillLoading = () => {
    if (status === GATE_STATUS.Idle) show(GATE_STATUS.Slow);
  };
  return {
    show,
    read,
    quiet,
    kept: () => kept,
    act: () => {
      if (!done) notice ??= window.setTimeout(stillLoading, SLOW_NOTICE_MS);
    },
    arrived: () => {
      quiet();
      show(told ? GATE_STATUS.Ready : GATE_STATUS.Idle);
    },
    askAgain: (next: GateStatus, typed: boolean) =>
      new Promise<void>((resolve) => {
        kept = typed;
        resume = resolve;
        show(next);
      }),
    resume: () => {
      if (status !== GATE_STATUS.Failed) return false;
      show(GATE_STATUS.Retrying);
      resume();
      return true;
    },
    use: () => {
      if (used) return;
      used = true;
      show(status);
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

type Surroundings = {
  state: ReturnType<typeof createGateStatus>;
  section: () => HTMLElement | undefined;
};

async function arrive<T>(
  importModule: () => Promise<T>,
  around: Surroundings,
  retried = false,
): Promise<T> {
  const { state } = around;
  if (!navigator.onLine) {
    state.show(GATE_STATUS.Waiting);
    await new Promise((resolve) => {
      window.addEventListener(ONLINE_EVENT, resolve, { once: true });
    });
  }
  try {
    const module = await importModule();
    state.arrived();
    return module;
  } catch (error) {
    if (!navigator.onLine) return arrive(importModule, around, retried);
    const section = around.section();
    if (!section) {
      state.quiet();
      state.show(GATE_STATUS.Idle);
      throw error;
    }
    reportClientError(REPORT_PREFIX, error);
    requestChunkRecovery(error, undefined, retried || undefined);
    const typed = typedField(section) !== undefined;
    await state.askAgain(retried ? GATE_STATUS.Stuck : GATE_STATUS.Failed, typed);
    return arrive(importModule, around, true);
  }
}

export function createIslandGate() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  let host: HTMLElement | undefined;
  let bare = false;
  const state = createGateStatus();
  const section = () => (bare ? undefined : host);
  return {
    open: () => open(),
    openWithoutMarkup: () => {
      bare = true;
      open();
    },
    attach: (element: HTMLElement) => {
      host = element;
    },
    use: state.use,
    act: state.act,
    retry: () => {
      if (!host || !state.resume()) return;
      requestChunkRecovery(null, undefined, true);
      const field = typedField(host);
      const bounds = field?.getBoundingClientRect();
      const preventScroll =
        !bounds || (bounds.top >= VIEWPORT_TOP && bounds.bottom <= window.innerHeight);
      const target = field ?? host;
      focusUnlessElsewhere(target, host.parentElement, { preventScroll });
      if (document.activeElement === target) {
        field?.scrollIntoView({ block: 'nearest' });
        retryFocus.set(host, target);
      }
    },
    status: state.read,
    kept: state.kept,
    subscribe: state.subscribe,
    load<T>(importModule: () => Promise<T>): Promise<T> {
      if (typeof window === 'undefined') return importModule();
      return opened.then(() => arrive(importModule, { state, section }));
    },
  };
}

export type IslandGate = ReturnType<typeof createIslandGate>;

function openWhenWithin(host: Element, marginPx: number, open: () => void): () => void {
  return observeInView(
    host,
    (entries, stop) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      stop();
      open();
    },
    { rootMargin: `${marginPx}px`, whenUnsupported: WHEN_UNSUPPORTED.Intersecting },
  );
}

function repeat(
  host: Element,
  event: Event,
  control: HTMLElement,
  {
    initial,
    previousKey,
    restored,
  }: {
    initial: Element | null;
    previousKey: HTMLElement | undefined;
    restored: HTMLElement | undefined;
  },
): void {
  const activation =
    event instanceof MouseEvent &&
    event.detail === KEYBOARD_CLICK_DETAIL &&
    previousKey === control;
  if (!(event instanceof KeyboardEvent) && !activation) {
    control.click();
    return;
  }
  if (initial !== control && initial !== restored) return;
  const active = document.activeElement === restored ? control : document.activeElement;
  if (!(active instanceof HTMLElement) || !host.contains(active) || !active.matches(HELD_CONTROL))
    return;
  if (event instanceof KeyboardEvent) active.dispatchEvent(new KeyboardEvent(KEY_EVENT, event));
  else active.click();
}

function watchApproach(host: Element, open: () => void) {
  const moving = new AbortController();
  const stopOnScreen = openWhenWithin(host, ON_SCREEN_PX, open);
  let stopAhead: () => void = () => undefined;
  function lookAhead() {
    moving.abort();
    stopAhead = openWhenWithin(host, PRELOAD_MARGIN_PX, open);
  }
  if (window.scrollY > 0) lookAhead();
  else {
    const options = { capture: true, passive: true, signal: moving.signal };
    for (const type of MOVE_EVENTS) window.addEventListener(type, lookAhead, options);
  }

  return () => {
    moving.abort();
    stopOnScreen();
    stopAhead();
  };
}

type HeldEvents = Map<Event, { control: HTMLElement; draft: string | undefined }>;

function replayHeld(host: Element, held: HeldEvents, restoredFocus: HTMLElement | undefined) {
  let restored = restoredFocus;
  const lost = [...held];
  held.clear();
  if (lost.length === 0) return;
  const leave = () => {
    restored = undefined;
  };
  restored?.addEventListener(BLUR_EVENT, leave, { once: true });
  window.setTimeout(() => {
    restored?.removeEventListener(BLUR_EVENT, leave);
    const now = typedField(host)?.value;
    const current = lost.filter(([, then]) => then.draft === now);
    const initial = document.activeElement;
    let previousKey: HTMLElement | undefined;
    for (const [event, { control }] of current) {
      repeat(host, event, control, { initial, previousKey, restored });
      previousKey = event instanceof KeyboardEvent ? control : undefined;
    }
  });
}

export function watchForUse(
  host: Element,
  open: () => void,
  used: () => void = () => undefined,
  acted: () => void = () => undefined,
) {
  const held: HeldEvents = new Map();
  const onIntent = (event: Event) => {
    const { target } = event;
    if (!(target instanceof Element) || !host.contains(target)) return;
    open();
    if (event.type !== POINTER_EVENT) used();
    if (event.type === SUBMIT_EVENT) acted();
    if (event.type !== CLICK_EVENT && event.type !== KEY_EVENT) return;
    const control = target.closest<HTMLElement>(HELD_CONTROL);
    if (!control) return;
    held.set(event, { control, draft: typedField(host)?.value });
    if (event.type === CLICK_EVENT) acted();
  };
  const onFocus = (event: Event) => {
    retryFocus.delete(host);
    const { target } = event;
    if (target instanceof Element && host.contains(target) && target.matches(HELD_CONTROL)) {
      for (const [pending, { control }] of held) {
        if (
          control !== target &&
          pending instanceof UIEvent &&
          pending.detail === KEYBOARD_CLICK_DETAIL
        )
          held.delete(pending);
      }
    }
    onIntent(event);
  };
  const onDelivered = (event: Event) => held.delete(event);
  const watching = new AbortController();
  const { signal } = watching;
  window.addEventListener(FOCUS_EVENT, onFocus, { capture: true, signal });
  for (const type of INTENT_EVENTS) {
    window.addEventListener(type, onIntent, { capture: true, signal });
  }
  window.addEventListener(CLICK_EVENT, onDelivered, { signal });
  window.addEventListener(KEY_EVENT, onDelivered, { signal });
  window.addEventListener(HASH_EVENT, open, { signal });
  const stopApproach = watchApproach(host, open);
  const release = () => {
    retryFocus.delete(host);
    watching.abort();
    stopApproach();
  };

  return {
    release,
    replay: () => {
      const restored = retryFocus.get(host);
      release();
      replayHeld(host, held, restored);
    },
  };
}
