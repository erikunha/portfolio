import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessibleChanges,
  accessibleText,
  recordMutations,
} from '@/__tests__/helpers/accessibility-tree';
import type { MountedClient } from '@/__tests__/helpers/render';
import { renderShell, submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';
import { installMatchMedia } from '@/tests/support/match-media';

const MODULE_WARMUP_TIMEOUT_MS = 30_000;
const QUESTION = 'what are your strengths?';
const PARTIAL = 'alphamark bravomark. charliemark deltamark echomark foxtrotmark golfmark';
const FAILURE = 'upstream broke';
const CARET = '█';
const PART_WAY_MS = 200;
const FRAME_MS = 20;
const ALL_TYPED_MS = 8_000;
const ui = shellUi[SITE_LOCALE.en];

beforeAll(async () => {
  await Promise.all([import('./InteractiveShell.client'), import('react-dom/client')]);
}, MODULE_WARMUP_TIMEOUT_MS);

type Stream = {
  push: (text: string) => Promise<void>;
  close: () => Promise<void>;
  fail: () => Promise<void>;
};

describe('an answer that ends while it is still being typed, with MOTION on', () => {
  let mounted: MountedClient;

  beforeEach(() => {
    installMatchMedia(() => false);
  });

  afterEach(() => {
    mounted?.unmount();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const advance = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
  const shell = () => within(mounted.container);
  const log = () => shell().getByRole('log', { name: ui.outputLabel });

  async function typePartWay() {
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body)),
    );
    mounted = await renderShell();
    vi.useFakeTimers();
    await typeCommand(mounted.container, QUESTION);
    await submitCommand(mounted.container);
    const settle = async (action: () => void) => {
      await act(async () => action());
      await advance(FRAME_MS);
    };
    const stream: Stream = {
      push: (text) => settle(() => controller?.enqueue(new TextEncoder().encode(text))),
      close: () => settle(() => controller?.close()),
      fail: () => settle(() => controller?.error(new TypeError('lost'))),
    };
    await stream.push(PARTIAL);
    await advance(PART_WAY_MS);
    const typed = shell().getByText(CARET).parentElement?.textContent ?? '';
    expect(typed).toContain('alpha');
    expect(typed).not.toContain(PARTIAL);
    return { stream, watch: recordMutations(log()) };
  }

  const stopByPill = () =>
    act(async () => shell().getByRole('button', { name: ui.stopLabel }).click());

  const ENDINGS = [
    { ending: 'the stop button', end: () => stopByPill(), message: ui.stoppedPartial },
    {
      ending: 'Escape',
      end: () =>
        act(async () => {
          shell()
            .getByRole('textbox')
            .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }),
      message: ui.stoppedPartial,
    },
    {
      ending: 'an error sentinel',
      end: async (stream: Stream) => {
        await stream.push(`${STREAM_ERR_SENTINEL}${FAILURE}`);
        await stream.close();
      },
      message: FAILURE,
    },
    {
      ending: 'a lost connection',
      end: (stream: Stream) => stream.fail(),
      message: ui.networkError,
    },
  ];

  it.each(ENDINGS)(
    'ended by $ending, the whole partial text is drawn and read exactly once',
    async ({ end, message }) => {
      const { stream, watch } = await typePartWay();
      await end(stream);
      expect(shell().queryByText(CARET)).toBeNull();
      await advance(ALL_TYPED_MS);
      watch.stop();

      const entries = accessibleChanges(watch.records).filter((text) => text.includes('alphamark'));
      expect(entries).toEqual([`${ui.aiLabel}: ${PARTIAL}`]);
      expect(accessibleText(log())).toContain(message);
      expect(accessibleText(log())).not.toContain(STREAM_ERR_SENTINEL);
      expect((log().textContent ?? '').split(PARTIAL)).toHaveLength(2);
      expect(accessibleText(log()).split(PARTIAL)).toHaveLength(2);
      expect(
        shell().getByText(PARTIAL, { exact: false, selector: '.shell-line' }),
      ).not.toHaveAttribute('data-held');
    },
  );
});
