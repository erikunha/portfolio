import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildPayload,
  INDEXNOW_ENDPOINT,
  INDEXNOW_HOST,
  INDEXNOW_KEY,
  KEY_LOCATION,
  parseSitemap,
  ping,
  SITEMAP_URL,
  selectUrls,
} from '../ci/indexnow-ping';

const ORIGIN = `https://${INDEXNOW_HOST}`;
const NOW = new Date('2026-12-12T10:00:00Z');

const SITEMAP_XML = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
<url><loc>${ORIGIN}</loc><lastmod>2026-12-12</lastmod><xhtml:link rel="alternate" hreflang="pt-BR" href="${ORIGIN}/pt"/><changefreq>monthly</changefreq><priority>1</priority></url>
<url><loc>${ORIGIN}/cv</loc><lastmod>2026-11-01</lastmod><changefreq>monthly</changefreq></url>
<url><loc>${ORIGIN}/summary</loc><changefreq>monthly</changefreq></url>
<url><loc>https://example.com/other</loc><lastmod>2026-12-12</lastmod></url>
</urlset>`;

function response(status: number, body = ''): Response {
  return new Response(body, { status });
}

function fetchStub(handlers: Record<string, () => Response | Promise<Response>>) {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const handler = handlers[`${init?.method ?? 'GET'} ${url}`];
    if (handler === undefined)
      throw new Error(`unexpected request ${init?.method ?? 'GET'} ${url}`);
    return handler();
  });
}

const liveKey = () => response(200, `${INDEXNOW_KEY}\n`);

describe('protocol constants', () => {
  it('uses the shared IndexNow endpoint and the production host only', () => {
    expect(INDEXNOW_ENDPOINT).toBe('https://api.indexnow.org/indexnow');
    expect(INDEXNOW_HOST).toBe('www.erikunha.dev');
  });

  it('uses a key of 8 to 128 characters from a-z, A-Z, 0-9 and dash', () => {
    expect(INDEXNOW_KEY).toMatch(/^[a-zA-Z0-9-]{8,128}$/);
  });

  it('places the key file at the root of the host, named after the key', () => {
    expect(KEY_LOCATION).toBe(`${ORIGIN}/${INDEXNOW_KEY}.txt`);
  });

  it('commits a public key file whose only content is the key', () => {
    const file = readFileSync(
      join(import.meta.dirname, '../../public', `${INDEXNOW_KEY}.txt`),
      'utf8',
    );
    expect(file.trim()).toBe(INDEXNOW_KEY);
  });
});

describe('parseSitemap', () => {
  it('reads each url loc and its lastmod, and ignores alternate links', () => {
    expect(parseSitemap(SITEMAP_XML)).toEqual([
      { url: ORIGIN, lastModified: '2026-12-12' },
      { url: `${ORIGIN}/cv`, lastModified: '2026-11-01' },
      { url: `${ORIGIN}/summary`, lastModified: undefined },
      { url: 'https://example.com/other', lastModified: '2026-12-12' },
    ]);
  });

  it('returns nothing for text that is not a sitemap', () => {
    expect(parseSitemap('<html>502</html>')).toEqual([]);
  });
});

describe('selectUrls', () => {
  const entries = parseSitemap(SITEMAP_XML);

  it('keeps a URL changed within the window and one with no date, and drops an older one', () => {
    expect(selectUrls(entries, NOW)).toEqual([ORIGIN, `${ORIGIN}/summary`]);
  });

  it('never selects a URL of another host', () => {
    expect(selectUrls(entries, NOW)).not.toContain('https://example.com/other');
  });

  it('keeps a URL dated exactly at the edge of the window', () => {
    const edge = [{ url: `${ORIGIN}/cv`, lastModified: '2026-12-05' }];
    expect(selectUrls(edge, NOW)).toEqual([`${ORIGIN}/cv`]);
  });

  it('drops a URL dated the day before the edge of the window', () => {
    const old = [{ url: `${ORIGIN}/cv`, lastModified: '2026-12-04' }];
    expect(selectUrls(old, NOW)).toEqual([]);
  });
});

describe('buildPayload', () => {
  it('carries host, key, keyLocation and urlList as the protocol defines', () => {
    expect(buildPayload([`${ORIGIN}/cv`])).toEqual({
      host: INDEXNOW_HOST,
      key: INDEXNOW_KEY,
      keyLocation: KEY_LOCATION,
      urlList: [`${ORIGIN}/cv`],
    });
  });
});

describe('ping', () => {
  it('posts the changed URLs as JSON to the IndexNow endpoint after checking the key file', async () => {
    const fetchImpl = fetchStub({
      [`GET ${KEY_LOCATION}`]: liveKey,
      [`GET ${SITEMAP_URL}`]: () => response(200, SITEMAP_XML),
      [`POST ${INDEXNOW_ENDPOINT}`]: () => response(200),
    });
    const log = vi.fn();
    const result = await ping({ fetchImpl, now: NOW, log });
    expect(result).toEqual({ outcome: 'submitted', status: 200, count: 2 });
    const post = fetchImpl.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(post?.[1]?.headers).toMatchObject({ 'Content-Type': 'application/json; charset=utf-8' });
    expect(JSON.parse(String(post?.[1]?.body))).toEqual(
      buildPayload([ORIGIN, `${ORIGIN}/summary`]),
    );
  });

  it('counts 202 as accepted', async () => {
    const fetchImpl = fetchStub({
      [`GET ${KEY_LOCATION}`]: liveKey,
      [`GET ${SITEMAP_URL}`]: () => response(200, SITEMAP_XML),
      [`POST ${INDEXNOW_ENDPOINT}`]: () => response(202),
    });
    expect(await ping({ fetchImpl, now: NOW, log: vi.fn() })).toMatchObject({
      outcome: 'submitted',
      status: 202,
    });
  });

  it.each([400, 403, 422, 429, 500])('logs a warning and does not throw on %i', async (status) => {
    const fetchImpl = fetchStub({
      [`GET ${KEY_LOCATION}`]: liveKey,
      [`GET ${SITEMAP_URL}`]: () => response(200, SITEMAP_XML),
      [`POST ${INDEXNOW_ENDPOINT}`]: () => response(status),
    });
    const log = vi.fn();
    const result = await ping({ fetchImpl, now: NOW, log });
    expect(result).toMatchObject({ outcome: 'failed', status });
    expect(log.mock.calls.flat().join('\n')).toContain('::warning::');
  });

  it('survives a network error on the IndexNow endpoint', async () => {
    const fetchImpl = fetchStub({
      [`GET ${KEY_LOCATION}`]: liveKey,
      [`GET ${SITEMAP_URL}`]: () => response(200, SITEMAP_XML),
      [`POST ${INDEXNOW_ENDPOINT}`]: () => {
        throw new Error('socket hang up');
      },
    });
    const log = vi.fn();
    expect(await ping({ fetchImpl, now: NOW, log })).toMatchObject({ outcome: 'failed' });
    expect(log.mock.calls.flat().join('\n')).toContain('socket hang up');
  });

  it('skips the submission when the key file is not live yet', async () => {
    const fetchImpl = fetchStub({
      [`GET ${KEY_LOCATION}`]: () => response(404),
      [`GET ${SITEMAP_URL}`]: () => response(200, SITEMAP_XML),
    });
    expect(await ping({ fetchImpl, now: NOW, log: vi.fn() })).toMatchObject({ outcome: 'skipped' });
    expect(fetchImpl.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('skips the submission when the key file holds another key', async () => {
    const fetchImpl = fetchStub({
      [`GET ${KEY_LOCATION}`]: () => response(200, 'another-key'),
      [`GET ${SITEMAP_URL}`]: () => response(200, SITEMAP_XML),
    });
    expect(await ping({ fetchImpl, now: NOW, log: vi.fn() })).toMatchObject({ outcome: 'skipped' });
  });

  it('reports a sitemap that cannot be read without submitting', async () => {
    const fetchImpl = fetchStub({
      [`GET ${KEY_LOCATION}`]: liveKey,
      [`GET ${SITEMAP_URL}`]: () => response(503),
    });
    expect(await ping({ fetchImpl, now: NOW, log: vi.fn() })).toMatchObject({ outcome: 'failed' });
  });

  it('submits nothing when no URL changed inside the window', async () => {
    const old = `<urlset><url><loc>${ORIGIN}/cv</loc><lastmod>2026-01-01</lastmod></url></urlset>`;
    const fetchImpl = fetchStub({
      [`GET ${KEY_LOCATION}`]: liveKey,
      [`GET ${SITEMAP_URL}`]: () => response(200, old),
    });
    expect(await ping({ fetchImpl, now: NOW, log: vi.fn() })).toMatchObject({ outcome: 'skipped' });
    expect(fetchImpl.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('only ever contacts the production host and the IndexNow endpoint', async () => {
    const fetchImpl = fetchStub({
      [`GET ${KEY_LOCATION}`]: liveKey,
      [`GET ${SITEMAP_URL}`]: () => response(200, SITEMAP_XML),
      [`POST ${INDEXNOW_ENDPOINT}`]: () => response(200),
    });
    await ping({ fetchImpl, now: NOW, log: vi.fn() });
    const hosts = fetchImpl.mock.calls.map(([input]) => new URL(String(input)).host);
    expect([...new Set(hosts)].sort()).toEqual(['api.indexnow.org', INDEXNOW_HOST]);
  });
});
