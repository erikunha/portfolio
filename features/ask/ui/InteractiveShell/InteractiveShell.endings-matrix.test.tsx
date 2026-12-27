import { within } from '@testing-library/react';
import { Activity, act, StrictMode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessibleChanges,
  accessibleText,
  recordMutations,
} from '@/__tests__/helpers/accessibility-tree';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import { serverErrorCore } from '@/content/server-error-core';
import {
  fillShellState,
  SHELL_LIMITS,
  SHELL_STATE_TOKEN,
  type ShellUi,
  shellStates,
  shellUi,
} from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { RETRY_AFTER_HEADER, STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';
import { MS_PER_SECOND } from '@/lib/time/time';
import { installMatchMedia } from '@/tests/support/match-media';

const MODULE_WARMUP_TIMEOUT_MS = 30_000;
const QUESTION = 'what are your strengths?';
const HEAD = 'alphamark bravomark. charliemark deltamark echomark foxtrotmark ';
const TAIL = 'golfmark hotelmark. indiamark julietmark kilomark';
const ANSWER = `${HEAD}${TAIL}`;
const NEXT_ANSWER = 'limamark mikemark';
const FAILURE = 'upstream broke';
const CARET = '█';
const FRAME_MS = 20;
const PART_WAY_MS = 200;
const ALL_TYPED_MS = SHELL_LIMITS.requestTimeoutMs / 3;
const LIMIT_WAIT_S = 3;
const ui = shellUi[SITE_LOCALE.en];
const states = shellStates[SITE_LOCALE.en];
const blame = serverErrorCore[SITE_LOCALE.en].message;
const timedOut = fillShellState(states.timeoutBody, {
  seconds: String(SHELL_LIMITS.requestTimeoutMs / MS_PER_SECOND),
});
const defect = new TypeError('our own code is broken');
const [thinking = ''] = states.thinkingElapsed.split(SHELL_STATE_TOKEN.seconds);

const armed: { copy: keyof ShellUi | null; drawing: boolean } = { copy: null, drawing: false };
const faultyCopy = new Proxy(ui, {
  get: (copy, key) => {
    if (key === armed.copy) {
      armed.copy = null;
      throw defect;
    }
    return Reflect.get(copy, key);
  },
});

function disarm() {
  armed.copy = null;
  armed.drawing = false;
}

let loaded: typeof import('./InteractiveShell.client');

beforeAll(async () => {
  [loaded] = await Promise.all([import('./InteractiveShell.client'), import('react-dom/client')]);
}, MODULE_WARMUP_TIMEOUT_MS);

const Moment = {
  Unanswered: 'before the server answers',
  Silent: 'before the first letter',
  Arriving: 'while text arrives',
  Typing: 'while the end is still being typed',
  After: 'after the end',
} as const;
type Moment = (typeof Moment)[keyof typeof Moment];

type Outcome =
  | { kind: 'answered'; text: string; completionSaid: boolean }
  | { kind: 'ended'; partial: string; words: string; line: string }
  | { kind: 'gone' };

const answered = (text = ANSWER): Outcome => ({
  kind: 'answered',
  text,
  completionSaid: text !== '',
});
const ended = (words: string, partial = '', line = words): Outcome => ({
  kind: 'ended',
  partial,
  words,
  line,
});
const failed = (words: string, partial = ''): Outcome =>
  ended(words, partial, `${ui.errorPrefix} ${words}`);
const gaveUp = (partial: string): Outcome => {
  const words = partial ? `${timedOut} ${states.incomplete}` : timedOut;
  return ended(
    words,
    partial,
    `${states.stderrCommand} ${states.timeoutName} ${words} ${states.retry}`,
  );
};

const receivedAt = (moment: Moment) =>
  ({
    [Moment.Unanswered]: '',
    [Moment.Silent]: '',
    [Moment.Arriving]: HEAD,
    [Moment.Typing]: ANSWER,
    [Moment.After]: ANSWER,
  })[moment];

const isOver = (moment: Moment) => moment === Moment.Typing || moment === Moment.After;

type Reply = { signal: AbortSignal; headers: boolean; closed: boolean };
type Wire = Reply & {
  respond: (body?: string) => void;
  reply: (response: Response) => void;
  push: (text: string) => void;
  close: () => void;
  cut: () => void;
};

function openWire(
  signal: AbortSignal,
  resolve: (response: Response) => void,
  reject: (error: unknown) => void,
): Wire {
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start: (opened) => {
      controller = opened;
    },
  });
  const wire: Wire = {
    signal,
    headers: false,
    closed: false,
    respond: (text) => {
      wire.headers = true;
      if (text !== undefined) {
        wire.push(text);
        wire.close();
      }
      resolve(new Response(body));
    },
    reply: (response) => {
      wire.headers = true;
      wire.closed = true;
      resolve(response);
    },
    push: (text) => {
      if (!wire.closed) controller?.enqueue(new TextEncoder().encode(text));
    },
    close: () => {
      if (wire.closed) return;
      wire.closed = true;
      controller?.close();
    },
    cut: () => {
      const lost = new TypeError('network error');
      if (!wire.headers) reject(lost);
      if (wire.closed) return;
      wire.closed = true;
      controller?.error(lost);
    },
  };
  signal.addEventListener('abort', () => {
    const aborted = new DOMException('aborted', 'AbortError');
    reject(aborted);
    if (wire.closed) return;
    wire.closed = true;
    controller?.error(aborted);
  });
  return wire;
}

type Ending = {
  name: string;
  moments?: Moment[];
  keepsStreamOpenWhileTyping: boolean;
  expected: (moment: Moment) => Outcome;
  happen: (moment: Moment, stage: Stage) => Promise<void>;
  reports?: (moment: Moment) => 'none' | 'once' | 'some';
};

type Stage = ReturnType<typeof createStage>;

function createStage(strict: boolean) {
  const wires: Wire[] = [];
  const thrown: unknown[] = [];
  const reportError = vi.fn((error: unknown) => {
    thrown.push(error);
  });
  let mounted: MountedClient | undefined;
  let watches: ReturnType<typeof recordMutations>[] = [];

  const tree = (mode: 'visible' | 'hidden') => {
    const shell = (
      <Activity mode={mode}>
        <loaded.InteractiveShell
          locale={SITE_LOCALE.en}
          ui={faultyCopy}
          chrome={shellChrome[SITE_LOCALE.en]}
        />
      </Activity>
    );
    return strict ? <StrictMode>{shell}</StrictMode> : shell;
  };

  const container = () => (mounted as MountedClient).container;
  const view = () => within(container());
  const log = () => view().getByRole('log', { name: ui.outputLabel });
  const advance = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

  async function mount() {
    vi.useRealTimers();
    mounted = await mountClient(tree('visible'));
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) =>
      window.setTimeout(() => {
        try {
          draw(performance.now());
        } catch (error) {
          reportError(error);
        }
      }, FRAME_MS),
    );
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  }

  async function submit(command: string) {
    await typeCommand(container(), command);
    await submitCommand(container());
    await advance(0);
  }

  return {
    wires,
    thrown,
    reportError,
    log,
    view,
    advance,
    mount,
    submit,
    wire: () => wires[0] as Wire,
    input: () => view().getByRole<HTMLInputElement>('textbox', { name: ui.inputLabel }),
    typedLine: () => view().queryByText(CARET),
    result: () => accessibleText(log()).split(`${ui.prompt} ${QUESTION}`).at(-1),
    listen: () => {
      watches = [recordMutations(log()), recordMutations(view().getByRole('status'))];
    },
    heard: () =>
      watches.flatMap((watch) => {
        watch.stop();
        return accessibleChanges(watch.records);
      }),
    act: (action: () => void) =>
      act(async () => {
        action();
        await vi.advanceTimersByTimeAsync(FRAME_MS);
      }),
    hideAndShow: async () => {
      const root = (mounted as MountedClient).root;
      await act(async () => root.render(tree('hidden')));
      await advance(FRAME_MS);
      await act(async () => root.render(tree('visible')));
      await advance(FRAME_MS);
    },
    pressEscape: () =>
      act(async () => {
        view()
          .getByRole('textbox', { name: ui.inputLabel })
          .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      }),
    unmount: () => {
      mounted?.unmount();
      mounted = undefined;
    },
  };
}

async function reach(moment: Moment, ending: Ending, stage: Stage) {
  await stage.submit(QUESTION);
  if (moment === Moment.Unanswered) return;
  await stage.act(() => stage.wire().respond());
  if (moment === Moment.Silent) return;
  await stage.act(() => stage.wire().push(HEAD));
  await stage.advance(PART_WAY_MS);
  expect(stage.typedLine()).not.toBeNull();
  if (moment === Moment.Arriving) return;
  await stage.act(() => stage.wire().push(TAIL));
  if (moment === Moment.Typing) {
    if (!ending.keepsStreamOpenWhileTyping) await stage.act(() => stage.wire().close());
    expect(stage.typedLine()).not.toBeNull();
    return;
  }
  await stage.act(() => stage.wire().close());
  await stage.advance(ALL_TYPED_MS);
  expect(stage.typedLine()).toBeNull();
}

const errorFrame = `${STREAM_ERR_SENTINEL}${FAILURE}`;

async function deliverRest(moment: Moment, stage: Stage, ending = '') {
  if (moment === Moment.Unanswered) {
    await stage.act(() => stage.wire().respond(`${ANSWER}${ending}`));
    return;
  }
  await stage.act(() => {
    if (moment === Moment.Silent) stage.wire().push(ANSWER);
    if (moment === Moment.Arriving) stage.wire().push(TAIL);
    stage.wire().push(ending);
    stage.wire().close();
  });
}

const stoppedAt = (moment: Moment): Outcome => {
  if (isOver(moment)) return answered();
  const partial = receivedAt(moment);
  return ended(partial ? ui.stoppedPartial : ui.stoppedBefore, partial);
};

const replyOf = (name: string, response: () => Response, outcome: Outcome): Ending => ({
  name,
  moments: [Moment.Unanswered],
  keepsStreamOpenWhileTyping: false,
  expected: () => outcome,
  happen: async (_moment, stage) => stage.act(() => stage.wire().reply(response())),
});

const limited = `${fillShellState(states.slowDown, { left: `${LIMIT_WAIT_S} ${states.secondsUnit}` })}. ${states.localCommands}`;
const hint = `${states.tryPrefix} ${states.tryCommand} ${states.trySuffix} ${ui.email}`;
const unanswered = ended(
  ui.bodyUnavailable,
  '',
  `${ui.errorPrefix} ${ui.bodyUnavailable} ${states.retry}${hint}`,
);
const cutShort = (partial: string): Outcome =>
  ended(FAILURE, partial, `${ui.errorPrefix} ${FAILURE} ${states.retry}`);

const ENDINGS: Ending[] = [
  replyOf(
    'a limit reply',
    () =>
      Response.json(
        { error: FAILURE },
        {
          status: HTTP_STATUS.tooManyRequests,
          headers: { [RETRY_AFTER_HEADER]: String(LIMIT_WAIT_S) },
        },
      ),
    ended(limited),
  ),
  replyOf(
    'a refused request whose body is not JSON',
    () => new Response('<html>broke</html>', { status: HTTP_STATUS.internalServerError }),
    ended(
      ui.serverError,
      '',
      `${states.stderrCommand} ${HTTP_STATUS.internalServerError} ${ui.serverError}${hint}`,
    ),
  ),
  replyOf(
    'an empty body',
    () => new Response(null),
    ended(ui.bodyUnavailable, '', `${ui.errorPrefix} ${ui.bodyUnavailable} ${states.retry}`),
  ),
  {
    name: 'the network going offline',
    keepsStreamOpenWhileTyping: true,
    expected: (moment) =>
      moment === Moment.After ? answered() : failed(ui.offline, receivedAt(moment)),
    happen: async (_moment, stage) => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await stage.act(() => stage.wire().cut());
    },
  },
  {
    name: 'a complete answer',
    keepsStreamOpenWhileTyping: true,
    expected: (moment) => answered(moment === Moment.Silent ? '' : ANSWER),
    happen: async (moment, stage) => {
      if (moment === Moment.Unanswered) await stage.act(() => stage.wire().respond(ANSWER));
      else {
        await stage.act(() => {
          if (moment === Moment.Arriving) stage.wire().push(TAIL);
          stage.wire().close();
        });
      }
    },
  },
  {
    name: 'an error frame',
    keepsStreamOpenWhileTyping: true,
    expected: (moment) => {
      if (moment === Moment.After) return answered();
      const partial = receivedAt(moment);
      return partial ? cutShort(partial) : unanswered;
    },
    happen: async (moment, stage) => {
      if (moment === Moment.Unanswered) await stage.act(() => stage.wire().respond(errorFrame));
      else {
        await stage.act(() => {
          stage.wire().push(errorFrame);
          stage.wire().close();
        });
      }
    },
  },
  {
    name: 'a network cut',
    keepsStreamOpenWhileTyping: true,
    expected: (moment) =>
      moment === Moment.After ? answered() : failed(ui.networkError, receivedAt(moment)),
    happen: async (_moment, stage) => stage.act(() => stage.wire().cut()),
  },
  {
    name: 'the timeout',
    keepsStreamOpenWhileTyping: false,
    expected: (moment) => (isOver(moment) ? answered() : gaveUp(receivedAt(moment))),
    happen: async (_moment, stage) => {
      await stage.advance(SHELL_LIMITS.requestTimeoutMs);
    },
  },
  {
    name: 'a stop',
    keepsStreamOpenWhileTyping: false,
    expected: stoppedAt,
    happen: async (_moment, stage) => stage.pressEscape(),
  },
  {
    name: 'being hidden and shown again',
    keepsStreamOpenWhileTyping: false,
    expected: stoppedAt,
    happen: async (_moment, stage) => stage.hideAndShow(),
  },
  {
    name: 'an unmount',
    keepsStreamOpenWhileTyping: false,
    expected: () => ({ kind: 'gone' }),
    happen: async (_moment, stage) => stage.unmount(),
  },
  {
    name: 'a defect in a callback while the result is written',
    keepsStreamOpenWhileTyping: true,
    expected: (moment) => (moment === Moment.After ? answered() : failed(blame)),
    happen: async (moment, stage) => {
      armed.copy = 'errorPrefix';
      if (moment !== Moment.After) await deliverRest(moment, stage, errorFrame);
    },
    reports: (moment) => (moment === Moment.After ? 'none' : 'once'),
  },
  {
    name: 'a defect in a callback after the result is written',
    keepsStreamOpenWhileTyping: true,
    expected: (moment) =>
      moment === Moment.After
        ? answered()
        : { kind: 'answered', text: ANSWER, completionSaid: false },
    happen: async (moment, stage) => {
      armed.copy = 'complete';
      if (moment !== Moment.After) await deliverRest(moment, stage);
    },
    reports: (moment) => (moment === Moment.After ? 'none' : 'once'),
  },
  {
    name: 'a defect in a callback while a hidden question is settled',
    keepsStreamOpenWhileTyping: false,
    expected: (moment) => (isOver(moment) ? answered() : failed(blame)),
    happen: async (moment, stage) => {
      armed.copy = receivedAt(moment) ? 'stoppedPartial' : 'stoppedBefore';
      await stage.hideAndShow();
    },
    reports: (moment) => (isOver(moment) ? 'none' : 'once'),
  },
  {
    name: 'a defect while drawing',
    keepsStreamOpenWhileTyping: false,
    expected: () => answered(),
    happen: async (moment, stage) => {
      const sine = Math.sin;
      vi.spyOn(Math, 'sin').mockImplementation((angle) => {
        if (armed.drawing) throw defect;
        return sine(angle);
      });
      armed.drawing = true;
      if (!isOver(moment)) await deliverRest(moment, stage);
    },
    reports: (moment) => (moment === Moment.After ? 'none' : 'some'),
  },
];

const CELLS = ENDINGS.flatMap((ending) =>
  (ending.moments ?? Object.values(Moment)).map((moment) => ({
    name: ending.name,
    moment,
    ending,
  })),
);

function expectSettled(outcome: Exclude<Outcome, { kind: 'gone' }>, stage: Stage, heard: string[]) {
  const said = (words: string) => heard.filter((text) => text.includes(words));
  expect(vi.getTimerCount()).toBe(0);
  if (outcome.kind === 'answered') {
    expect(stage.result()).toBe(outcome.text ? `${ui.aiLabel}: ${outcome.text}` : ui.empty);
    expect(said(outcome.text || ui.empty)).toHaveLength(1);
    expect(said(ui.complete)).toEqual(outcome.completionSaid ? [ui.complete] : []);
    expect(stage.input().value).toBe(outcome.text ? '' : QUESTION);
    return;
  }
  const partial = outcome.partial ? `${ui.aiLabel}: ${outcome.partial.trimEnd()}` : '';
  expect(stage.result()).toBe(`${partial}${outcome.line}`);
  expect(said(outcome.words)).toHaveLength(1);
  expect(said(ui.complete)).toEqual([]);
  expect(stage.input().value).toBe(QUESTION);
}

function expectAtRest(stage: Stage) {
  expect(stage.typedLine()).toBeNull();
  for (const line of stage.log().children) expect(line).not.toHaveAttribute('data-held');
  expect(stage.view().queryByText(thinking, { exact: false, selector: 'span' })).toBeNull();
  expect(stage.view().queryByRole('button', { name: ui.stopLabel })).toBeNull();
  expect(stage.log()).toHaveAttribute('aria-busy', 'false');
}

async function expectNextAnswered(stage: Stage) {
  disarm();
  const before = stage.wires.length;
  await stage.submit(QUESTION);
  expect(stage.wires).toHaveLength(before + 1);
  const next = stage.wires[before] as Wire;
  await stage.act(() => next.respond(NEXT_ANSWER));
  await stage.advance(ALL_TYPED_MS);
  expect(stage.result()).toBe(`${ui.aiLabel}: ${NEXT_ANSWER}`);
  expect(next.signal.aborted).toBe(true);
  expectAtRest(stage);
}

describe.each([
  { mode: 'as built', strict: false },
  { mode: 'in Strict Mode', strict: true },
])('every ending of a question at every moment, $mode', ({ strict }) => {
  let stage: Stage;

  beforeEach(async () => {
    installMatchMedia(() => false);
    stage = createStage(strict);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((resolve, reject) => {
            stage.wires.push(openWire(init.signal as AbortSignal, resolve, reject));
          }),
      ),
    );
    vi.stubGlobal('reportError', stage.reportError);
    await stage.mount();
  });

  afterEach(() => {
    stage.unmount();
    disarm();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(CELLS)('$name $moment', async ({ moment, ending }) => {
    stage.listen();
    await reach(moment, ending, stage);

    await ending.happen(moment, stage);
    const outcome = ending.expected(moment);
    if (outcome.kind === 'gone') expect(vi.getTimerCount()).toBe(0);
    await stage.advance(ALL_TYPED_MS);

    expect(stage.wire().signal.aborted).toBe(true);
    const reports = ending.reports?.(moment) ?? 'none';
    if (reports === 'some') expect(stage.thrown.length).toBeGreaterThan(0);
    else expect(stage.thrown).toEqual(reports === 'once' ? [defect] : []);
    if (outcome.kind === 'gone') {
      const heard = stage.heard();
      expect(heard.filter((text) => text.includes(ui.stoppedBefore))).toEqual([]);
      expect(heard.filter((text) => text.includes(ui.stoppedPartial))).toEqual([]);
      await stage.mount();
    } else {
      await stage.act(() => stage.input().focus());
      expectSettled(outcome, stage, stage.heard());
      expectAtRest(stage);
    }
    await expectNextAnswered(stage);
  });

  it.each([
    { name: 'as the question is opened', step: 'thinking' },
    { name: 'as the first letter is shown', step: 'started' },
  ] as const)('a defect in a callback $name', async ({ step }) => {
    stage.listen();
    armed.copy = step;

    await stage.submit(QUESTION);
    if (stage.wires.length > 0) await stage.act(() => stage.wire().respond(ANSWER));
    await stage.advance(ALL_TYPED_MS);

    expect(stage.thrown).toEqual([defect]);
    for (const wire of stage.wires) expect(wire.signal.aborted).toBe(true);
    expect(stage.result()).toContain(`${ui.errorPrefix} ${blame}`);
    expect(stage.heard().filter((text) => text.includes(blame))).toHaveLength(1);
    expect(stage.input().value).toBe(QUESTION);
    expectAtRest(stage);
    await expectNextAnswered(stage);
  });
});
