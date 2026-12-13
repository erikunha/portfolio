import type { Page } from '@playwright/test';

const CHUNKED_ASK_KEY = '__chunkedAsk';
const CHUNKED_REQUEST_ID_PREFIX = 'chunked-request-id';

export type ChunkedAsk = {
  push: (text: string) => Promise<void>;
  end: () => Promise<void>;
  requests: () => Promise<number>;
  aborted: () => Promise<number>;
};

type ChunkedAskStream = { controller: ReadableStreamDefaultController<Uint8Array>; open: boolean };
type ChunkedAskHandle = { streams: ChunkedAskStream[]; aborted: number };

export async function installChunkedAsk(
  page: Page,
  options: { requestId?: string } = {},
): Promise<ChunkedAsk> {
  await page.addInitScript(
    ([key, idPrefix, fixedId]) => {
      const handle: ChunkedAskHandle = { streams: [], aborted: 0 };
      (window as unknown as Record<string, ChunkedAskHandle>)[key] = handle;
      const realFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (!url.includes('/api/ask')) return realFetch(input, init);
        const index = handle.streams.length;
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            handle.streams.push({ controller, open: true });
          },
        });
        init?.signal?.addEventListener('abort', () => {
          const stream = handle.streams[index];
          if (!stream?.open) return;
          stream.open = false;
          handle.aborted += 1;
          stream.controller.error(new DOMException('aborted', 'AbortError'));
        });
        return Promise.resolve(
          new Response(body, {
            status: 200,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'X-Request-Id': fixedId || `${idPrefix}-${index + 1}`,
            },
          }),
        );
      };
    },
    [CHUNKED_ASK_KEY, CHUNKED_REQUEST_ID_PREFIX, options.requestId ?? ''] as const,
  );

  return {
    push: (text) =>
      page.evaluate(
        ([key, chunk]) => {
          const handle = (window as unknown as Record<string, ChunkedAskHandle>)[key];
          const stream = handle?.streams.at(-1);
          if (stream?.open) stream.controller.enqueue(new TextEncoder().encode(chunk));
        },
        [CHUNKED_ASK_KEY, text] as const,
      ),
    end: () =>
      page.evaluate((key) => {
        const stream = (window as unknown as Record<string, ChunkedAskHandle>)[key]?.streams.at(-1);
        if (!stream?.open) return;
        stream.open = false;
        stream.controller.close();
      }, CHUNKED_ASK_KEY),
    requests: () =>
      page.evaluate(
        (key) => (window as unknown as Record<string, ChunkedAskHandle>)[key]?.streams.length ?? 0,
        CHUNKED_ASK_KEY,
      ),
    aborted: () =>
      page.evaluate(
        (key) => (window as unknown as Record<string, ChunkedAskHandle>)[key]?.aborted ?? 0,
        CHUNKED_ASK_KEY,
      ),
  };
}
