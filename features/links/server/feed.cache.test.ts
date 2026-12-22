import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));

const DEADLINE_MS = 12_000;

async function loadFeed(apiKey: string | undefined) {
  vi.stubEnv('E2E_LINKS_FEED_FIXTURE', '');
  vi.doMock('@/lib/env', () => ({ env: { YOUTUBE_API_KEY: apiKey } }));
  return import('@/features/links/server/feed');
}

function hangingFetch() {
  const started: Array<{ url: string; signal: AbortSignal }> = [];
  const fetchMock = vi.fn(
    (input: string, init?: { signal?: AbortSignal }) =>
      new Promise<Response>((_, reject) => {
        const signal = init?.signal as AbortSignal;
        started.push({ url: input, signal });
        if (signal.aborted) {
          reject(signal.reason);
          return;
        }
        signal.addEventListener('abort', () => reject(signal.reason));
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return started;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.doUnmock('@/lib/env');
});

describe('getChannelFeed failure caching', () => {
  const SHORT_REVALIDATE_S = 120;

  it('shortens the cache life of an empty result so a transient outage does not stick for an hour', async () => {
    hangingFetch();
    const { getChannelFeed } = await loadFeed('key');
    const { cacheLife } = await import('next/cache');
    vi.mocked(cacheLife).mockClear();
    vi.useFakeTimers();
    const pending = getChannelFeed();
    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    const feed = await pending;

    expect(feed.latest).toBeNull();
    const profiles = vi.mocked(cacheLife).mock.calls.map(([profile]) => profile) as Array<{
      revalidate?: number;
    }>;
    expect(
      profiles.some(
        (profile) => (profile.revalidate ?? Number.POSITIVE_INFINITY) <= SHORT_REVALIDATE_S,
      ),
      'an empty feed must be retried within minutes, not after the one-hour revalidate',
    ).toBe(true);
  });
});

describe('getChannelFeed cold path', () => {
  it('asks for the channel stats and the uploads at the same time', async () => {
    const started = hangingFetch();
    const { getChannelFeed } = await loadFeed('key');
    vi.useFakeTimers();
    const pending = getChannelFeed();
    await vi.advanceTimersByTimeAsync(0);

    const urls = started.map((call) => call.url);
    expect(urls.some((url) => url.includes('/channels'))).toBe(true);
    expect(urls.some((url) => url.includes('/playlistItems'))).toBe(true);

    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    await pending;
  });

  it('gives every upstream call one shared deadline and resolves empty when it passes', async () => {
    const started = hangingFetch();
    const { getChannelFeed, EMPTY_FEED } = await loadFeed('key');
    vi.useFakeTimers();
    const pending = getChannelFeed();
    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    const feed = await pending;

    expect(feed.latest).toBeNull();
    expect(feed.history).toEqual(EMPTY_FEED.history);
    expect(started.length).toBeGreaterThan(0);
    for (const call of started) expect(call.signal.aborted).toBe(true);
  });
});

type Routes = {
  uploads?: (url: URL) => Response;
  videos?: () => Response;
  channels?: () => Response;
  rss?: () => Response;
};

const upload = (id: string) => ({
  snippet: { title: id, publishedAt: '2026-10-01T00:00:00Z', resourceId: { videoId: id } },
  status: { privacyStatus: 'public' },
});

const uploadsOf = (ids: string[], nextPageToken?: string) => (): Response =>
  Response.json({ items: ids.map(upload), nextPageToken });

const rssOf = (paths: string[]) => (): Response =>
  new Response(
    `<feed>${paths
      .map(
        (path) =>
          `<entry><yt:videoId>${path.split('/').at(-1)}</yt:videoId><title>t</title><published>2026-10-01</published><link rel="alternate" href="https://www.youtube.com/${path}"/></entry>`,
      )
      .join('')}</feed>`,
  );

async function readFeed(routes: Routes) {
  const requested: URL[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input);
      requested.push(url);
      if (url.pathname.endsWith('/playlistItems'))
        return routes.uploads?.(url) ?? Response.json({});
      if (url.pathname.endsWith('/videos.xml')) return routes.rss?.() ?? rssOf([])();
      if (url.pathname.endsWith('/videos'))
        return routes.videos?.() ?? Response.json({ items: [] });
      return routes.channels?.() ?? Response.json({});
    }),
  );
  vi.resetModules();
  const { getChannelFeed } = await loadFeed('key');
  const feed = await getChannelFeed();
  const calls = (suffix: string) => requested.filter((url) => url.pathname.endsWith(suffix));
  return { feed, calls };
}

describe('getChannelFeed upstream responses', () => {
  it.each([
    [
      { subscriberCount: '12', videoCount: '3' },
      { subscriberCount: 12, videoCount: 3 },
    ],
    [{ subscriberCount: 'hidden', videoCount: '3' }, { videoCount: 3 }],
    [{ subscriberCount: '12' }, { subscriberCount: 12 }],
  ])('reports channel statistics %o as %o', async (statistics, stats) => {
    const { feed } = await readFeed({
      channels: () => Response.json({ items: [{ statistics }] }),
    });
    expect(feed.stats).toStrictEqual(stats);
  });

  it('enriches every upload in one request and leaves out what the API does not know', async () => {
    const { feed, calls } = await readFeed({
      uploads: uploadsOf(['full', 'bare', 'live']),
      videos: () =>
        Response.json({
          items: [
            {
              id: 'full',
              contentDetails: { duration: 'PT10M' },
              statistics: { viewCount: '7' },
            },
            { id: 'bare' },
            { id: 'live', contentDetails: { duration: 'P0D' } },
          ],
        }),
    });
    expect(calls('/videos').map((url) => url.searchParams.get('id'))).toEqual(['full,bare,live']);
    expect(feed.latest).toMatchObject({ duration: '10:00', viewCount: 7 });
    expect(feed.history.map((video) => video.id)).toEqual(['bare', 'live']);
    for (const video of feed.history) {
      expect(video).not.toHaveProperty('duration');
      expect(video).not.toHaveProperty('viewCount');
    }
  });

  it('keeps the latest video and five more', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const { feed } = await readFeed({ uploads: uploadsOf(ids) });
    expect([feed.latest?.id, ...feed.history.map((video) => video.id)]).toEqual(ids.slice(0, 6));
  });

  it.each([
    ['', 1],
    ['next page', 4],
  ])('follows the page token "%s" for %d requests at most', async (token, requests) => {
    const { calls } = await readFeed({ uploads: uploadsOf(['a'], token) });
    const tokens = calls('/playlistItems').map((url) => url.searchParams.get('pageToken'));
    expect(tokens).toEqual([null, ...Array(requests - 1).fill(token)]);
  });

  it.each([
    [
      'answers with an error status',
      () => Response.json({ items: [upload('x')] }, { status: 500 }),
    ],
    ['answers with text that is not JSON', () => new Response('<html>')],
  ])('falls back to RSS when the uploads playlist %s', async (_label, uploads) => {
    const { feed } = await readFeed({ uploads, rss: rssOf(['watch/r']) });
    expect(feed.latest?.id).toBe('r');
  });

  it('ignores the body of an RSS error response', async () => {
    const { feed } = await readFeed({
      rss: () => new Response(rssOf(['watch/x'])().body, { status: 500 }),
    });
    expect(feed.latest).toBeNull();
  });

  it('spends no lookup on RSS entries already known to be Shorts', async () => {
    const mixed = await readFeed({ rss: rssOf(['shorts/s', 'watch/r']) });
    expect(mixed.calls('/videos').map((url) => url.searchParams.get('id'))).toEqual(['r']);

    const onlyShorts = await readFeed({ rss: rssOf(['shorts/s']) });
    expect(onlyShorts.calls('/videos')).toEqual([]);
  });

  it.each([
    ['nothing anywhere', {}],
    ['an empty uploads page', { uploads: uploadsOf([]) }],
  ])('asks for no video details when there is %s', async (_label, routes) => {
    const { calls } = await readFeed(routes);
    expect(calls('/videos')).toEqual([]);
  });

  const privateItem = { ...upload('p'), status: { privacyStatus: 'private' } };

  it.each([
    ['empty', []],
    ['all private', [privateItem]],
  ])('reads page 2 when page 1 is %s and has a next page token', async (_label, items) => {
    const { feed, calls } = await readFeed({
      uploads: (url) =>
        url.searchParams.has('pageToken')
          ? uploadsOf(['second'])()
          : Response.json({ items, nextPageToken: 'p2' }),
    });
    expect(calls('/playlistItems')).toHaveLength(2);
    expect(feed.latest?.id).toBe('second');
  });

  const apiError = () => Response.json({ error: { code: 403, message: 'quotaExceeded' } });

  it.each([
    ['the playlist', { uploads: apiError }],
    ['the video details', { uploads: uploadsOf(['unchecked'], 'p2'), videos: apiError }],
  ])(
    'falls back to RSS when a 200 response from %s carries an error body',
    async (_label, routes) => {
      const { feed, calls } = await readFeed({ ...routes, rss: rssOf(['watch/r']) });
      expect(calls('/playlistItems')).toHaveLength(1);
      expect([feed.latest?.id, ...feed.history.map((video) => video.id)]).toEqual(['r']);
    },
  );

  it('keeps a filled feed cached for an hour to spare the API quota', async () => {
    await readFeed({ uploads: uploadsOf(['a']) });
    const { cacheLife } = await import('next/cache');
    expect(vi.mocked(cacheLife).mock.lastCall?.[0]).toMatchObject({ revalidate: 3_600 });
  });

  it('leaves no deadline timer behind', async () => {
    vi.useFakeTimers();
    await readFeed({ uploads: uploadsOf(['a']) });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('serves the fixture without calling YouTube when the fixture switch is set', async () => {
    const requests = hangingFetch();
    vi.resetModules();
    const { getChannelFeed } = await loadFeed('key');
    vi.stubEnv('E2E_LINKS_FEED_FIXTURE', 'tests/e2e/fixtures/links-feed.json');
    vi.stubEnv('VERCEL', '');
    expect((await getChannelFeed()).latest?.id).toBeTruthy();
    expect(requests).toEqual([]);
  });
});
