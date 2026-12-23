import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HeroClientContent } from '@/content/schemas';
import type {
  BootClasses,
  LinePart,
} from '@/features/home/hero/ui/HeroBootAnimation/boot-animation';

let boot: typeof import('@/features/home/hero/ui/HeroBootAnimation/boot-animation');
let buildLine: typeof boot.buildLine;
let buildStaticCmdLine: typeof boot.buildStaticCmdLine;
let buildStaticDialogLine: typeof boot.buildStaticDialogLine;

beforeEach(async () => {
  boot = await import('@/features/home/hero/ui/HeroBootAnimation/boot-animation');
  ({ buildLine, buildStaticCmdLine, buildStaticDialogLine } = boot);
});

const cls: BootClasses = {
  bootOk: 'ok',
  bootEnc: 'enc',
  bootWelcome: 'welcome',
  bootPrompt: 'prompt',
  bootCmd: 'cmd',
  bootMatrixPrefix: 'prefix',
  bootMatrixOut: 'out',
  bootCursor: 'cursor',
  bootLine: 'line',
  shake: 'shake',
  shake2: 'shake2',
};

describe('buildLine', () => {
  it('creates a <span> with className from cls.bootLine', () => {
    const el = buildLine(['hello'], cls);
    expect(el.tagName).toBe('SPAN');
    expect(el.className).toBe('line');
  });

  it('sets data-testid="boot-line"', () => {
    const el = buildLine(['text'], cls);
    expect(el.dataset.testid).toBe('boot-line');
  });

  it('appends a text node for string parts', () => {
    const el = buildLine(['hello world'], cls);
    expect(el.childNodes[0]?.nodeType).toBe(Node.TEXT_NODE);
    expect(el.textContent).toBe('hello world');
  });

  it('appends a <span> with correct className and text for Span parts', () => {
    const parts: LinePart[] = [{ cls: 'bootOk', text: 'OK' }];
    const el = buildLine(parts, cls);
    const child = el.firstElementChild;
    expect(child?.tagName).toBe('SPAN');
    expect(child?.className).toBe('ok');
    expect(child?.textContent).toBe('OK');
  });

  it('handles mixed string and Span parts in order', () => {
    const parts: LinePart[] = ['Starting... ', { cls: 'bootOk', text: 'OK' }];
    const el = buildLine(parts, cls);
    expect(el.childNodes).toHaveLength(2);
    expect(el.childNodes[0]?.nodeType).toBe(Node.TEXT_NODE);
    expect(el.childNodes[1]?.nodeName).toBe('SPAN');
  });
});

describe('buildStaticCmdLine', () => {
  it('renders the prompt and command spans inside a boot-line span', () => {
    const el = buildStaticCmdLine(cls);
    expect(el.className).toBe('line');
    const spans = el.querySelectorAll('span');
    const classNames = Array.from(spans).map((s) => s.className);
    expect(classNames).toContain('prompt');
    expect(classNames).toContain('cmd');
  });

  it('prompt span contains the expected shell prompt text', () => {
    const el = buildStaticCmdLine(cls);
    const promptSpan = el.querySelector('.prompt');
    expect(promptSpan?.textContent).toBe('erik@portfolio:~$');
  });

  it('cmd span contains the expected command text', () => {
    const el = buildStaticCmdLine(cls);
    const cmdSpan = el.querySelector('.cmd');
    expect(cmdSpan?.textContent).toBe('run bio.exe --verbose');
  });
});

describe('buildStaticDialogLine', () => {
  it('renders prefix and output spans with correct text', () => {
    const el = buildStaticDialogLine('Wake up, Neo...', cls);
    const prefixSpan = el.querySelector('.prefix');
    const outSpan = el.querySelector('.out');
    expect(prefixSpan?.textContent).toBe('>');
    expect(outSpan?.textContent).toBe('Wake up, Neo...');
  });

  it('is wrapped in a boot-line span', () => {
    const el = buildStaticDialogLine('test', cls);
    expect(el.className).toBe('line');
  });
});

const PROMPT = '<span class="prompt">erik@portfolio:~$</span> ';
const COMMAND = '<span class="cmd">run bio.exe --verbose</span>';
const lineTexts = (host: Element) => [...host.children].map((line) => line.innerHTML);

describe('the reserved boot slots', () => {
  const copy = {
    bootSequenceLine: 'seq',
    bootSteps: [{ label: 'disk', status: 'ok' }],
    bootStatus: { ok: 'OK', encrypted: 'ENC' },
    bootWelcome: 'hi',
    bootDialogDesktop: ['ab', 'abcd', 'wxyz'],
  } as unknown as HeroClientContent;

  it('mirror the final lines, sized by the first of the longest phrases', () => {
    const host = document.createElement('div');
    host.append(...boot.buildBootSlots(copy, cls, 'slot'));

    expect(lineTexts(host)).toEqual([
      'seq',
      '&nbsp;',
      'disk <span class="ok">OK</span>',
      '<span class="welcome">hi</span>',
      '&nbsp;',
      `${PROMPT}${COMMAND}<span class="cursor"></span>`,
      '&nbsp;',
      '<span class="prefix">&gt;</span>abcd<span class="cursor"></span>',
    ]);
    const ids = boot.bootSlotSpecs(copy).map((spec) => spec.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('a boot run', () => {
  const timing = {
    startMs: 20,
    lineMs: 100,
    lineJitter: 50,
    cmdMs: 10,
    cmdJitter: 0,
    typeMs: 10,
    holdMs: 60_000,
    backMs: 10,
    interMs: 10,
  };
  const script = { specs: [['one'], ['two']], dialog: ['yes'] };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('spaces the lines by the line delay plus its share of jitter', async () => {
    const host = document.createElement('div');
    boot.runBoot(host, script, cls, timing);

    await vi.advanceTimersByTimeAsync(timing.startMs + 124);
    expect(lineTexts(host)).toEqual(['one']);
    await vi.advanceTimersByTimeAsync(1);
    expect(lineTexts(host)).toEqual(['one', 'two']);
  });

  it('types the command behind a cursor, then answers on a dialog line that keeps one', async () => {
    const host = document.createElement('div');
    boot.runBoot(host, script, cls, timing);

    await vi.advanceTimersByTimeAsync(timing.startMs + 250 + 350);
    expect(host.lastElementChild?.innerHTML.startsWith(PROMPT)).toBe(true);
    expect(host.lastElementChild?.lastElementChild?.className).toBe('cursor');

    await vi.advanceTimersByTimeAsync(5000);
    expect(lineTexts(host).slice(0, -1)).toEqual(['one', 'two', `${PROMPT}${COMMAND}`, '&nbsp;']);
    const answer = [...(host.lastElementChild?.children ?? [])];
    expect(answer.map((part) => [part.className, part.textContent])).toEqual([
      ['prefix', '>'],
      ['out', 'yes'],
      ['cursor', ''],
    ]);
  });

  it('accepts a pause before the typing has started and holds the dialog back', async () => {
    const host = document.createElement('div');
    const run = boot.runBoot(host, script, cls, timing);

    expect(() => run.pauseDialog()).not.toThrow();
    await vi.advanceTimersByTimeAsync(5000);
    expect(host.textContent).not.toContain('yes');
  });
});

describe('the system failure beat', () => {
  const shakes = { shake: 'shake', shake2: 'shake2' };
  let shown: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    vi.useFakeTimers();
    shown = vi.fn<() => void>();
    window.addEventListener('hero:sysfail:show', shown);
  });
  afterEach(() => {
    window.removeEventListener('hero:sysfail:show', shown);
    vi.useRealTimers();
    document.documentElement.classList.remove('sysfail-on');
  });

  function heroAt(top: number, bottom: number): HTMLElement {
    const section = document.createElement('section');
    section.getBoundingClientRect = () => new DOMRect(0, top, 10, bottom - top);
    return section.appendChild(document.createElement('div'));
  }

  it.each([
    ['whose bottom edge touches the top of the window', -100, 0, 1],
    ['whose top edge touches the bottom of the window', window.innerHeight, 9000, 1],
    ['wholly above the window', -100, -1, 0],
    ['wholly below the window', window.innerHeight + 1, 9000, 0],
  ])('counts a hero %s as %d..%d px, showing %d time', (_, top, bottom, times) => {
    boot.buildDesktopOnFirstLoop(heroAt(top, bottom), { current: null }, shakes)();

    expect(shown).toHaveBeenCalledTimes(times);
  });

  it('runs to its end with no section and no controller', () => {
    const beat = boot.buildDesktopOnFirstLoop(
      document.createElement('div'),
      { current: null },
      shakes,
    );

    expect(() => {
      beat();
      beat.settle();
    }).not.toThrow();
    expect(shown).toHaveBeenCalledOnce();
  });

  it('has nothing left to settle once it ended by itself', async () => {
    const ended = vi.fn();
    window.addEventListener('sysfail:end', ended);
    const beat = boot.buildDesktopOnFirstLoop(heroAt(0, 100), { current: null }, shakes);

    beat();
    await vi.advanceTimersByTimeAsync(10_000);
    beat.settle();

    expect(ended).toHaveBeenCalledOnce();
    window.removeEventListener('sysfail:end', ended);
  });
});
