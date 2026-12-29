import { SHELL_PROMPT } from '@/content/brand';
import type { HeroClientContent } from '@/content/schemas';
import {
  type BootTiming,
  type TypeThenLoop,
  typeThenLoop,
} from '@/features/home/hero/model/boot-timing';
import { HERO_SYSFAIL_HIDE, HERO_SYSFAIL_SHOW, SYSFAIL_END, SYSFAIL_START } from '@/lib/dom/events';
import { createPauseControl } from '@/lib/motion/pause-control';

type BootClassKey =
  | 'bootOk'
  | 'bootEnc'
  | 'bootWelcome'
  | 'bootPrompt'
  | 'bootCmd'
  | 'bootMatrixPrefix'
  | 'bootMatrixOut'
  | 'bootCursor'
  | 'bootLine'
  | 'shake'
  | 'shake2';

export type BootClasses = Record<BootClassKey, string>;

type Span = { cls: BootClassKey; text: string };
export type LinePart = string | Span;

export const BLANK_BOOT_LINE = '\u00a0';

export function desktopBootLines(copy: HeroClientContent): LinePart[][] {
  return [
    [copy.bootSequenceLine],
    [BLANK_BOOT_LINE],
    ...copy.bootSteps.map((step): LinePart[] =>
      step.status === 'ok'
        ? [`${step.label} `, { cls: 'bootOk', text: copy.bootStatus.ok }]
        : [`${step.label} `, { cls: 'bootEnc', text: copy.bootStatus.encrypted }],
    ),
    [{ cls: 'bootWelcome', text: copy.bootWelcome }],
    [BLANK_BOOT_LINE],
  ];
}

const BOOT_PROMPT = SHELL_PROMPT;
const BOOT_MATRIX_PREFIX = '>';
const BOOT_PHASE_GAP_MS = 350;
const BOOT_COMMAND = 'run bio.exe --verbose';
const BOOT_CURSOR: Span = { cls: 'bootCursor', text: '' };
export const BOOT_SLOT_ATTR = 'data-boot-slot';

export type BootSlotSpec = { id: string; parts: LinePart[] };

function longest(phrases: readonly string[]): string {
  return phrases.reduce((a, b) => (b.length > a.length ? b : a), '');
}

export function bootSlotSpecs(copy: HeroClientContent): BootSlotSpec[] {
  const parts: LinePart[][] = [
    ...desktopBootLines(copy),
    [
      { cls: 'bootPrompt', text: BOOT_PROMPT },
      ' ',
      { cls: 'bootCmd', text: BOOT_COMMAND },
      BOOT_CURSOR,
    ],
    [BLANK_BOOT_LINE],
    [
      { cls: 'bootMatrixPrefix', text: BOOT_MATRIX_PREFIX },
      longest(copy.bootDialogDesktop),
      BOOT_CURSOR,
    ],
  ];
  return parts.map((line, position) => ({ id: `slot-${position}`, parts: line }));
}

export function buildBootSlots(
  copy: HeroClientContent,
  cls: BootClasses,
  slotClass: string,
): HTMLElement[] {
  return bootSlotSpecs(copy).map(({ parts }) => {
    const slot = buildLine(parts, cls);
    slot.className = slotClass;
    slot.removeAttribute('data-testid');
    slot.setAttribute(BOOT_SLOT_ATTR, '');
    return slot;
  });
}

export function placeBootLine(container: HTMLElement, placed: HTMLElement | HTMLElement[]): void {
  const lines = [placed].flat();
  const slots = container.querySelectorAll(`[${BOOT_SLOT_ATTR}]`);
  lines.forEach((line, i) => {
    if (slots[i]) line.style.minHeight = `${slots[i].getBoundingClientRect().height}px`;
  });
  lines.forEach((line, i) => {
    if (slots[i]) slots[i].replaceWith(line);
    else container.append(line);
  });
}

const SYSFAIL_SHAKE_FRAME_1_MS = 40;
const SYSFAIL_SHAKE_FRAME_2_MS = 80;
const SYSFAIL_VISIBLE_MS = 5000;
const SYSFAIL_FADE_TAIL_MS = 300;

export function buildLine(parts: LinePart[], cls: BootClasses): HTMLElement {
  const line = document.createElement('span');
  line.className = cls.bootLine;
  line.dataset.testid = 'boot-line';
  for (const p of parts) {
    if (typeof p === 'string') {
      line.append(p);
    } else {
      const s = document.createElement('span');
      s.className = cls[p.cls];
      s.textContent = p.text;
      line.append(s);
    }
  }
  return line;
}

export function buildStaticCmdLine(cls: BootClasses): HTMLElement {
  return buildLine(
    [{ cls: 'bootPrompt', text: BOOT_PROMPT }, ' ', { cls: 'bootCmd', text: BOOT_COMMAND }],
    cls,
  );
}

export function buildStaticDialogLine(text: string, cls: BootClasses): HTMLElement {
  return buildLine(
    [
      { cls: 'bootMatrixPrefix', text: BOOT_MATRIX_PREFIX },
      { cls: 'bootMatrixOut', text: text },
    ],
    cls,
  );
}

export type BootCtrl = {
  cancel: () => void;
  pauseDialog: (reason?: string) => void;
  resumeDialog: (reason?: string) => void;
};

function buildCursor(cls: BootClasses): HTMLElement {
  const cursor = document.createElement('span');
  cursor.className = cls.bootCursor;
  cursor.dataset.testid = 'boot-cursor';
  return cursor;
}

function placeCommandLine(container: HTMLElement, cls: BootClasses) {
  const cmdEl = document.createElement('span');
  cmdEl.className = cls.bootCmd;
  const cursor = buildCursor(cls);
  const line = buildLine([{ cls: 'bootPrompt', text: BOOT_PROMPT }, ' '], cls);
  line.append(cmdEl, cursor);
  placeBootLine(container, line);
  return { cmdEl, cursor };
}

function placeDialogLine(container: HTMLElement, cls: BootClasses): HTMLSpanElement {
  const out = document.createElement('span');
  out.className = cls.bootMatrixOut;
  const cursor = buildCursor(cls);
  const line = buildLine([{ cls: 'bootMatrixPrefix', text: BOOT_MATRIX_PREFIX }], cls);
  line.append(out, cursor);
  placeBootLine(container, line);
  return out;
}

type BootRunOptions = BootTiming & {
  lineMs: number;
  lineJitter: number;
  startMs: number;
  onFirstLoop?: () => void;
};

type CommandTyping = {
  container: HTMLElement;
  dialog: string[];
  cls: BootClasses;
  opts: BootRunOptions;
  startPaused: () => boolean;
};

function typeCommand({ container, dialog, cls, opts, startPaused }: CommandTyping): TypeThenLoop {
  const { cmdEl, cursor } = placeCommandLine(container, cls);
  let out: HTMLSpanElement | undefined;
  let firedOnce = false;
  return typeThenLoop({
    command: BOOT_COMMAND,
    dialog,
    timing: opts,
    handoffMs: BOOT_PHASE_GAP_MS,
    onCommandText: (text) => {
      cmdEl.textContent = text;
    },
    onCommandDone: () => {
      cursor.remove();
      placeBootLine(container, buildLine([BLANK_BOOT_LINE], cls));
    },
    onDialogStart: () => {
      out = placeDialogLine(container, cls);
    },
    onDialogText: (text) => {
      if (out) out.textContent = text;
    },
    onWrap: () => {
      if (firedOnce) return;
      firedOnce = true;
      opts.onFirstLoop?.();
    },
    startPaused,
  });
}

interface BootScript {
  specs: LinePart[][];
  dialog: string[];
}

export function runBoot(
  container: HTMLElement,
  { specs, dialog }: BootScript,
  cls: BootClasses,
  opts: BootRunOptions,
): BootCtrl {
  let cancelled = false;
  let typing: TypeThenLoop | undefined;
  const dialogPause = createPauseControl((paused) => {
    if (paused) typing?.pause();
    else typing?.resume();
  });
  const timers: ReturnType<typeof setTimeout>[] = [];

  function later(fn: () => void, ms: number) {
    if (cancelled) return;
    timers.push(setTimeout(fn, ms));
  }

  function revealLines(idx: number) {
    if (cancelled) return;
    if (idx >= specs.length) {
      later(typeCmd, BOOT_PHASE_GAP_MS);
      return;
    }
    const spec = specs[idx];
    if (!spec) return;
    placeBootLine(container, buildLine(spec, cls));
    later(() => revealLines(idx + 1), opts.lineMs + Math.random() * opts.lineJitter);
  }

  function typeCmd() {
    if (cancelled) return;
    typing = typeCommand({ container, dialog, cls, opts, startPaused: dialogPause.isPaused });
  }

  later(() => revealLines(0), opts.startMs);

  return {
    cancel: () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      typing?.cancel();
    },
    pauseDialog: dialogPause.pause,
    resumeDialog: dialogPause.resume,
  };
}

export type SysfailBeat = (() => void) & { settle: () => void };

function createTimeoutSet() {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  return {
    later(fn: () => void, ms: number) {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fn();
      }, ms);
      timers.add(timer);
    },
    clear() {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    },
  };
}

function isOutOfView(section: Element): boolean {
  const r = section.getBoundingClientRect();
  return r.bottom < 0 || r.top > window.innerHeight;
}

function hidePlate() {
  window.dispatchEvent(new CustomEvent(HERO_SYSFAIL_HIDE));
  document.documentElement.classList.remove('sysfail-on');
}

export function buildDesktopOnFirstLoop(
  el: HTMLElement,
  ctrlRef: { current: BootCtrl | null },
  cls: Pick<BootClasses, 'shake' | 'shake2'>,
): SysfailBeat {
  const timeouts = createTimeoutSet();
  let shaken: Element | null = null;
  let active = false;

  function release() {
    active = false;
    window.dispatchEvent(new CustomEvent(SYSFAIL_END));
    ctrlRef.current?.resumeDialog();
  }

  function shake(section: Element) {
    shaken = section;
    section.classList.add(cls.shake);
    timeouts.later(
      () => section.classList.replace(cls.shake, cls.shake2),
      SYSFAIL_SHAKE_FRAME_1_MS,
    );
    timeouts.later(() => section.classList.remove(cls.shake, cls.shake2), SYSFAIL_SHAKE_FRAME_2_MS);
  }

  const beat = () => {
    const section = el.closest('section');
    if (section && isOutOfView(section)) return;

    active = true;
    if (section) shake(section);

    window.dispatchEvent(new CustomEvent(SYSFAIL_START));
    document.documentElement.classList.add('sysfail-on');
    ctrlRef.current?.pauseDialog();

    window.dispatchEvent(new CustomEvent(HERO_SYSFAIL_SHOW));

    timeouts.later(() => {
      hidePlate();
      timeouts.later(release, SYSFAIL_FADE_TAIL_MS);
    }, SYSFAIL_VISIBLE_MS);
  };

  beat.settle = () => {
    if (!active) return;
    timeouts.clear();
    shaken?.classList.remove(cls.shake, cls.shake2);
    hidePlate();
    release();
  };

  return beat;
}
