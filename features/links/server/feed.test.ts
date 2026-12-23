import * as fs from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { z } from 'zod';
import type { EnrichedVideo } from '@/features/links/model/youtube';
import type { ChannelFeed, ChannelFeedSchema } from '@/features/links/server/feed';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));
vi.mock('node:fs/promises', { spy: true });

const FIXTURE = join(process.cwd(), 'tests/e2e/fixtures/links-feed.json');

describe('ChannelFeed type', () => {
  it('is the inferred type of the schema that parses the fixture, so a new field cannot drift', async () => {
    const { ChannelFeedSchema: schema } = await import('@/features/links/server/feed');
    expectTypeOf<ChannelFeed>().toEqualTypeOf<z.infer<typeof ChannelFeedSchema>>();
    expectTypeOf<NonNullable<ChannelFeed['latest']>>().toEqualTypeOf<EnrichedVideo>();
    expect(schema.safeParse(JSON.parse(await fs.readFile(FIXTURE, 'utf8'))).success).toBe(true);
  });
});

describe('loadFixtureFeed', () => {
  it('returns null when the flag is unset', async () => {
    const { loadFixtureFeed } = await import('@/features/links/server/feed');
    expect(await loadFixtureFeed({})).toBeNull();
  });

  it('loads the fixture when the flag points at it', async () => {
    const { loadFixtureFeed, FEED_FIXTURE_ENV } = await import('@/features/links/server/feed');
    const feed = await loadFixtureFeed({ [FEED_FIXTURE_ENV]: FIXTURE });
    expect(feed?.latest?.id).toBeTruthy();
  });

  it('provides a full history with remote thumbnails for the e2e image checks', async () => {
    const { loadFixtureFeed, FEED_FIXTURE_ENV, HISTORY_LENGTH } = await import(
      '@/features/links/server/feed'
    );
    const feed = await loadFixtureFeed({ [FEED_FIXTURE_ENV]: FIXTURE });

    if (!feed?.latest) throw new Error('Fixture must provide a latest video');
    expect(feed.history).toHaveLength(HISTORY_LENGTH);
    for (const video of [feed.latest, ...feed.history]) {
      expect(video.thumbnailUrl).toBe(`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`);
    }
  });

  it('preserves fixture data while normalizing thumbnail hosts', async () => {
    const { loadFixtureFeed, FEED_FIXTURE_ENV } = await import('@/features/links/server/feed');
    const fixture = JSON.parse(await fs.readFile(FIXTURE, 'utf8'));
    fixture.latest.duration = '14:32';
    fixture.latest.viewCount = 1234;
    fixture.latest.thumbnailUrl = 'https://i3.ytimg.com/vi/latest/hqdefault.jpg?sqp=abc&rs=def';
    fixture.history[0].thumbnailUrl = 'https://img.example.com/archive.jpg';
    vi.mocked(fs.readFile).mockResolvedValueOnce(JSON.stringify(fixture));

    expect(await loadFixtureFeed({ [FEED_FIXTURE_ENV]: FIXTURE })).toEqual({
      ...fixture,
      latest: {
        ...fixture.latest,
        thumbnailUrl: 'https://i.ytimg.com/vi/latest/hqdefault.jpg?sqp=abc&rs=def',
      },
    });
  });

  it('preserves a missing latest video and empty history', async () => {
    const { loadFixtureFeed, FEED_FIXTURE_ENV, EMPTY_FEED } = await import(
      '@/features/links/server/feed'
    );
    vi.mocked(fs.readFile).mockResolvedValueOnce(JSON.stringify(EMPTY_FEED));

    expect(await loadFixtureFeed({ [FEED_FIXTURE_ENV]: FIXTURE })).toEqual(EMPTY_FEED);
  });

  it('rejects a fixture that is not a channel feed', async () => {
    const { loadFixtureFeed, FEED_FIXTURE_ENV } = await import('@/features/links/server/feed');
    vi.mocked(fs.readFile).mockResolvedValueOnce(JSON.stringify({ latest: 'x', history: 3 }));
    await expect(loadFixtureFeed({ [FEED_FIXTURE_ENV]: FIXTURE })).rejects.toThrow();
  });

  it('is inert on a Vercel deployment even when the flag is set', async () => {
    const { loadFixtureFeed, FEED_FIXTURE_ENV } = await import('@/features/links/server/feed');
    expect(await loadFixtureFeed({ [FEED_FIXTURE_ENV]: FIXTURE, VERCEL: '1' })).toBeNull();
  });
});

describe('getChannelFeed upstream fallback', () => {
  const PLAYLIST = {
    items: [1, 2, 3].map((n) => ({
      snippet: {
        title: `Upload ${n}`,
        publishedAt: `2026-10-0${n}T00:00:00Z`,
        resourceId: { videoId: `v${n}` },
      },
      status: { privacyStatus: 'public' },
    })),
  };

  async function load(apiKey: string | undefined) {
    vi.resetModules();
    vi.stubEnv('E2E_LINKS_FEED_FIXTURE', '');
    vi.doMock('@/lib/env', () => ({ env: { YOUTUBE_API_KEY: apiKey } }));
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        requested.push(input);
        if (input.includes('/feeds/videos.xml')) return new Response('', { status: 404 });
        if (input.includes('/playlistItems')) return Response.json(PLAYLIST);
        return Response.json({ items: [] });
      }),
    );
    const { getChannelFeed } = await import('@/features/links/server/feed');
    return { feed: await getChannelFeed(), requested };
  }

  it('reads the uploads playlist through the Data API when the RSS feed fails', async () => {
    const { feed, requested } = await load('test-key');
    expect(feed.latest?.id).toBe('v1');
    expect(feed.history.map((v) => v.id)).toEqual(['v2', 'v3']);
    const playlistCall = requested.find((url) => url.includes('/playlistItems'));
    expect(playlistCall).toContain('playlistId=UUZ1P4Pqpo-j_uAHaIc_pGrA');
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('returns the empty feed without a key when the RSS feed fails', async () => {
    const { feed, requested } = await load(undefined);
    expect(feed.latest).toBeNull();
    expect(requested.some((url) => url.includes('googleapis'))).toBe(false);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});

describe('getChannelFeed excludes Shorts in the data layer', () => {
  const entry = (id: string, path: 'watch?v=' | 'shorts/', n: number) => `
    <entry>
      <yt:videoId>${id}</yt:videoId>
      <title>Title ${id}</title>
      <link rel="alternate" href="https://www.youtube.com/${path}${id}"/>
      <published>2026-10-0${n}T00:00:00+00:00</published>
    </entry>`;
  const rss = (entries: string[]) => `<feed xmlns:yt="y">${entries.join('')}</feed>`;

  async function loadWith(options: {
    rssBody: string;
    apiKey?: string;
    playlistIds?: string[];
    durations?: Record<string, string>;
  }) {
    vi.resetModules();
    vi.stubEnv('E2E_LINKS_FEED_FIXTURE', '');
    vi.doMock('@/lib/env', () => ({ env: { YOUTUBE_API_KEY: options.apiKey } }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        if (input.includes('/feeds/videos.xml')) {
          return options.rssBody
            ? new Response(options.rssBody)
            : new Response('', { status: 404 });
        }
        if (input.includes('/playlistItems')) {
          return Response.json({
            items: (options.playlistIds ?? []).map((id, index) => ({
              snippet: {
                title: `Upload ${id}`,
                publishedAt: `2026-10-0${index + 1}T00:00:00Z`,
                resourceId: { videoId: id },
              },
              status: { privacyStatus: 'public' },
            })),
          });
        }
        if (input.includes('/videos?')) {
          return Response.json({
            items: Object.entries(options.durations ?? {}).map(([id, duration]) => ({
              id,
              contentDetails: { duration },
            })),
          });
        }
        return Response.json({ items: [] });
      }),
    );
    const { getChannelFeed } = await import('@/features/links/server/feed');
    const feed = await getChannelFeed();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    return feed;
  }

  it('drops a Short from the RSS feed and keeps the regular video', async () => {
    const feed = await loadWith({
      rssBody: rss([entry('short1', 'shorts/', 2), entry('video1', 'watch?v=', 1)]),
    });
    expect(feed.latest?.id).toBe('video1');
    expect(feed.history.map((video) => video.id)).toEqual([]);
  });

  it('never repeats the featured video as the first row of the history', async () => {
    const feed = await loadWith({
      rssBody: rss([entry('video1', 'watch?v=', 1), entry('video2', 'watch?v=', 2)]),
    });
    expect(feed.latest?.id).toBe('video1');
    expect(feed.history.map((video) => video.id)).toEqual(['video2']);
  });

  it('still fills the history with regular videos when Shorts lead the feed', async () => {
    const feed = await loadWith({
      rssBody: rss([
        entry('s1', 'shorts/', 9),
        entry('s2', 'shorts/', 8),
        ...[1, 2, 3, 4, 5, 6].map((n) => entry(`v${n}`, 'watch?v=', n)),
      ]),
    });
    expect(feed.history.map((video) => video.id)).toEqual(['v2', 'v3', 'v4', 'v5', 'v6']);
  });

  it('drops a three minute upload read through the Data API fallback', async () => {
    const feed = await loadWith({
      rssBody: '',
      apiKey: 'test-key',
      playlistIds: ['clip', 'full'],
      durations: { clip: 'PT3M', full: 'PT12M3S' },
    });
    expect(feed.latest?.id).toBe('full');
    expect(feed.history.map((video) => video.id)).toEqual([]);
  });

  it('keeps a video just over three minutes', async () => {
    const feed = await loadWith({
      rssBody: '',
      apiKey: 'test-key',
      playlistIds: ['edge'],
      durations: { edge: 'PT3M1S' },
    });
    expect(feed.latest?.id).toBe('edge');
    expect(feed.history.map((video) => video.id)).toEqual([]);
  });

  it('returns the empty feed when every upload is a Short', async () => {
    const feed = await loadWith({ rssBody: rss([entry('only', 'shorts/', 1)]) });
    expect(feed.latest).toBeNull();
    expect(feed.history).toEqual([]);
  });
});

describe('getChannelFeed pages the uploads playlist with a key', () => {
  type PageSpec = {
    items?: string[];
    shorts?: string[];
    nextPageToken?: string;
    fail?: boolean;
  };

  async function loadPaged(options: {
    apiKey?: string;
    rssBody?: string;
    pages: PageSpec[];
    durations?: Record<string, string>;
    failVideos?: boolean;
  }) {
    vi.resetModules();
    vi.stubEnv('E2E_LINKS_FEED_FIXTURE', '');
    vi.doMock('@/lib/env', () => ({ env: { YOUTUBE_API_KEY: options.apiKey } }));
    const requested: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        requested.push(input);
        if (input.includes('/feeds/videos.xml')) {
          return options.rssBody
            ? new Response(options.rssBody)
            : new Response('', { status: 404 });
        }
        if (input.includes('/playlistItems')) {
          const token = /[?&]pageToken=([^&]+)/.exec(input)?.[1];
          const index =
            token === undefined
              ? 0
              : options.pages.findIndex(
                  (page) => page.nextPageToken === decodeURIComponent(token),
                ) + 1;
          const page = options.pages[index];
          if (!page || page.fail) return new Response('', { status: 500 });
          const ids = [...(page.items ?? []), ...(page.shorts ?? [])];
          return Response.json({
            items: ids.map((id, i) => ({
              snippet: {
                title: `Upload ${id}`,
                publishedAt: `2026-09-${String(i + 1).padStart(2, '0')}T00:00:00Z`,
                resourceId: { videoId: id },
              },
              status: { privacyStatus: 'public' },
            })),
            ...(page.nextPageToken ? { nextPageToken: page.nextPageToken } : {}),
          });
        }
        if (input.includes('/videos?')) {
          if (options.failVideos) return new Response('', { status: 503 });
          return Response.json({
            items: Object.entries(options.durations ?? {}).map(([id, duration]) => ({
              id,
              contentDetails: { duration },
            })),
          });
        }
        return Response.json({ items: [] });
      }),
    );
    const { getChannelFeed, HISTORY_LENGTH } = await import('@/features/links/server/feed');
    const feed = await getChannelFeed();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    return { feed, requested, historyLength: HISTORY_LENGTH };
  }

  const shortDurations = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, 'PT30S']));

  it('never shows an upload whose length could not be checked when the videos lookup fails', async () => {
    const { feed, requested } = await loadPaged({
      apiKey: 'test-key',
      pages: [{ items: ['r1'], shorts: ['s1', 's2'] }],
      failVideos: true,
    });
    console.log('DBG', JSON.stringify(requested));
    expect(feed.history.map((video) => video.id)).not.toContain('s1');
    expect(feed.history.map((video) => video.id)).not.toContain('s2');
    expect(feed.latest).toBeNull();
  });

  it('sends the API key in a header, never in a logged URL', async () => {
    const seen: { url: string; key: string | null }[] = [];
    vi.resetModules();
    vi.stubEnv('E2E_LINKS_FEED_FIXTURE', '');
    vi.doMock('@/lib/env', () => ({ env: { YOUTUBE_API_KEY: 'secret-key' } }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        seen.push({ url: input, key: new Headers(init?.headers).get('x-goog-api-key') });
        return Response.json({ items: [] });
      }),
    );
    const { getChannelFeed } = await import('@/features/links/server/feed');
    await getChannelFeed();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    const api = seen.filter(({ url }) => url.includes('googleapis.com'));
    expect(api.length).toBeGreaterThan(0);
    for (const { url, key } of api) {
      expect(url).not.toContain('secret-key');
      expect(key).toBe('secret-key');
    }
  });

  it('collects regular videos across pages until the history is full', async () => {
    const shorts = Array.from({ length: 47 }, (_, i) => `s${i}`);
    const { feed, requested } = await loadPaged({
      apiKey: 'test-key',
      pages: [
        { items: ['r1', 'r2', 'r3'], shorts, nextPageToken: 'p2' },
        { items: ['r4', 'r5', 'r6'] },
      ],
      durations: shortDurations(shorts),
    });
    expect(feed.history.map((video) => video.id)).toEqual(['r2', 'r3', 'r4', 'r5', 'r6']);
    expect(requested.some((url) => url.includes('pageToken=p2'))).toBe(true);
  });

  it('stops paging once the featured video and the five history rows are collected', async () => {
    const { feed, requested } = await loadPaged({
      apiKey: 'test-key',
      pages: [
        { items: ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'], nextPageToken: 'p2' },
        { items: ['r7'] },
      ],
    });
    expect(feed.latest?.id).toBe('r1');
    expect(feed.history).toHaveLength(5);
    const playlistCalls = requested.filter((url) => url.includes('/playlistItems'));
    expect(playlistCalls).toHaveLength(1);
  });

  it('drops a sub-minute upload inside the paged read', async () => {
    const { feed } = await loadPaged({
      apiKey: 'test-key',
      pages: [
        { items: ['r1', 'r2', 'r3', 'r4'], shorts: ['clip'], nextPageToken: 'p2' },
        { items: ['r5'] },
      ],
      durations: { clip: 'PT45S' },
    });
    expect(feed.history.map((video) => video.id)).toEqual(['r2', 'r3', 'r4', 'r5']);
  });

  it('gives up at the page cap and returns the regular videos it found', async () => {
    const { feed, requested } = await loadPaged({
      apiKey: 'test-key',
      pages: [
        { items: ['r1'], nextPageToken: 'p2' },
        { items: ['r2'], nextPageToken: 'p3' },
        { items: ['r3'], nextPageToken: 'p4' },
        { items: ['r4'], nextPageToken: 'p5' },
        { items: ['r5'] },
      ],
    });
    expect(feed.history.map((video) => video.id)).toEqual(['r2', 'r3', 'r4']);
    expect(requested.filter((url) => url.includes('/playlistItems'))).toHaveLength(4);
  });

  it('keeps the regular videos already collected when a later page fails', async () => {
    const { feed } = await loadPaged({
      apiKey: 'test-key',
      pages: [{ items: ['r1', 'r2'], nextPageToken: 'p2' }, { fail: true }],
    });
    expect(feed.latest?.id).toBe('r1');
    expect(feed.history.map((video) => video.id)).toEqual(['r2']);
  });

  it('falls back to the RSS feed with the duration filter when the playlist cannot be read', async () => {
    const rssEntry = (id: string, path: 'watch?v=' | 'shorts/', n: number) => `
      <entry>
        <yt:videoId>${id}</yt:videoId>
        <title>Title ${id}</title>
        <link rel="alternate" href="https://www.youtube.com/${path}${id}"/>
        <published>2026-10-0${n}T00:00:00+00:00</published>
      </entry>`;
    const body = `<feed xmlns:yt="y">${[
      rssEntry('s1', 'shorts/', 2),
      rssEntry('clip', 'watch?v=', 3),
      rssEntry('v1', 'watch?v=', 1),
    ].join('')}</feed>`;
    const { feed, requested } = await loadPaged({
      apiKey: 'test-key',
      rssBody: body,
      pages: [{ fail: true }],
      durations: { clip: 'PT20S' },
    });
    expect(feed.latest?.id).toBe('v1');
    expect(feed.history.map((video) => video.id)).toEqual([]);
    expect(requested.some((url) => url.includes('/playlistItems'))).toBe(true);
  });

  it('never reads the Data API without a key', async () => {
    const rssEntry = (id: string, n: number) => `
      <entry>
        <yt:videoId>${id}</yt:videoId>
        <title>Title ${id}</title>
        <link rel="alternate" href="https://www.youtube.com/watch?v=${id}"/>
        <published>2026-10-0${n}T00:00:00+00:00</published>
      </entry>`;
    const { feed, requested } = await loadPaged({
      rssBody: `<feed xmlns:yt="y">${[rssEntry('v1', 2), rssEntry('v2', 1)].join('')}</feed>`,
      pages: [],
    });
    expect(feed.latest?.id).toBe('v1');
    expect(feed.history.map((video) => video.id)).toEqual(['v2']);
    expect(requested.some((url) => url.includes('googleapis'))).toBe(false);
  });
});
