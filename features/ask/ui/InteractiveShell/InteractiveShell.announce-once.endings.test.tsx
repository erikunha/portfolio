import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessibleChanges,
  accessibleText,
  heldStream,
  recordMutations,
} from '@/__tests__/helpers/accessibility-tree';
import { flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { renderShell, submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import { serverErrorCore } from '@/content/server-error-core';
import { fillShellState, SHELL_LIMITS, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { RETRY_AFTER_HEADER, STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';
import { MOTION_BODY_STATE } from '@/lib/motion/motion-change';
import { MS_PER_SECOND } from '@/lib/time/time';

const MODULE_WARMUP_TIMEOUT_MS = 30_000;
const QUESTION = 'what are your strengths?';
const PARTIAL = 'partialmark so far';
const FAILURE = 'upstream broke';
const RETRY_SECONDS = '30';
const ui = shellUi[SITE_LOCALE.en];
const states = shellStates[SITE_LOCALE.en];
const timeoutSeconds = String(SHELL_LIMITS.requestTimeoutMs / MS_PER_SECOND);

beforeAll(async () => {
  await Promise.all([import('./InteractiveShell.client'), import('react-dom/client')]);
}, MODULE_WARMUP_TIMEOUT_MS);

type Regions = { log: HTMLElement; status: HTMLElement };

describe('the words that end a question reach assistive tech once', () => {
  let mounted: MountedClient;

  beforeEach(() => {
    document.body.dataset.motion = MOTION_BODY_STATE.reduce;
    vi.stubGlobal('reportError', vi.fn());
  });

  afterEach(() => {
    delete document.body.dataset.motion;
    mounted?.unmount();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const reply = (response: () => Response | Promise<Response>) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url === '/api/ask' ? response() : new Response(null))),
    );

  async function mountAndType(): Promise<Regions> {
    mounted = await renderShell();
    const view = within(mounted.container);
    await typeCommand(mounted.container, QUESTION);
    return {
      log: view.getByRole('log', { name: ui.outputLabel }),
      status: view.getByRole('status'),
    };
  }

  async function ask(): Promise<void> {
    await submitCommand(mounted.container);
    await flushMicrotasks();
  }

  async function stop(): Promise<void> {
    const button = within(mounted.container).getByRole('button', { name: ui.stopLabel });
    await act(async () => button.click());
  }

  async function expectSaidOnce({ log, status }: Regions, words: string, end: () => Promise<void>) {
    const watches = [recordMutations(log), recordMutations(status)];
    await end();
    await flushMicrotasks();
    const said = watches.flatMap((watch) => {
      watch.stop();
      return accessibleChanges(watch.records);
    });
    expect(said.filter((text) => text.includes(words))).toHaveLength(1);
    expect(`${accessibleText(log)} ${accessibleText(status)}`.split(words)).toHaveLength(2);
  }

  it.each<[string, () => Response | Promise<Response>, string]>([
    ['a refusal by the server', () => Response.json({ error: FAILURE }, { status: 500 }), FAILURE],
    [
      'a rate limit',
      () =>
        Response.json(
          { error: FAILURE },
          { status: 429, headers: { [RETRY_AFTER_HEADER]: RETRY_SECONDS } },
        ),
      states.localCommands,
    ],
    ['an answer with no body', () => new Response(null), ui.bodyUnavailable],
    [
      'a failed connection',
      () => Promise.reject(new TypeError('Failed to fetch')),
      ui.networkError,
    ],
    [
      'a failure the server reports',
      () => new Response(`${PARTIAL}${STREAM_ERR_SENTINEL}${FAILURE}`),
      FAILURE,
    ],
    [
      'the server gives up with no text',
      () => new Response(`${STREAM_ERR_SENTINEL}${FAILURE}`),
      ui.bodyUnavailable,
    ],
  ])('after %s', async (_name, response, words) => {
    reply(response);
    const regions = await mountAndType();

    await expectSaidOnce(regions, words, ask);
  });

  it('after our own code fails', async () => {
    vi.stubGlobal(
      'TextDecoder',
      class {
        decode(): string {
          throw new TypeError('decode is broken');
        }
      },
    );
    reply(() => new Response('an answer'));
    const regions = await mountAndType();

    await expectSaidOnce(regions, serverErrorCore[SITE_LOCALE.en].message, ask);
  });

  it('after a stop before any text', async () => {
    reply(() => new Response(heldStream().body));
    const regions = await mountAndType();
    await ask();

    await expectSaidOnce(regions, ui.stoppedBefore, stop);
  });

  it('after a stop part way through the answer', async () => {
    const stream = heldStream();
    reply(() => new Response(stream.body));
    const regions = await mountAndType();
    await ask();
    await stream.push(PARTIAL);

    await expectSaidOnce(regions, ui.stoppedPartial, stop);
  });

  it('after the request times out', async () => {
    reply(() => new Response(heldStream().body));
    const regions = await mountAndType();
    vi.useFakeTimers();
    await submitCommand(mounted.container);
    const words = fillShellState(states.timeoutBody, { seconds: timeoutSeconds });
    const watches = [recordMutations(regions.log), recordMutations(regions.status)];

    await act(async () => vi.advanceTimersByTimeAsync(SHELL_LIMITS.requestTimeoutMs));

    const said = watches.flatMap((watch) => {
      watch.stop();
      return accessibleChanges(watch.records);
    });
    expect(said.filter((text) => text.includes(words))).toHaveLength(1);
  });

  it('after a complete answer, which arrives whole and is said to be complete', async () => {
    const stream = heldStream();
    reply(() => new Response(stream.body));
    const { log, status } = await mountAndType();
    await ask();
    await stream.push(PARTIAL);
    const watches = [recordMutations(log), recordMutations(status)];

    await stream.close();

    const said = watches.flatMap((watch) => {
      watch.stop();
      return accessibleChanges(watch.records);
    });
    expect(said.filter((text) => text.includes(PARTIAL))).toEqual([`${ui.aiLabel}: ${PARTIAL}`]);
    expect(said.filter((text) => text.includes(ui.complete))).toEqual([ui.complete]);
  });
});
