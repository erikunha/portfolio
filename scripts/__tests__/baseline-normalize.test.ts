import { describe, expect, it } from 'vitest';
import {
  normalizeBuildReferences,
  normalizeHeaders,
  normalizeHtml,
  stripFlightScripts,
} from '../baseline/normalize';

const BUILD_ID = 'ctI8mJ6PTzKwmPedM31xy';

describe('normalizeBuildReferences', () => {
  it('makes two builds of the same page equal by replacing chunk, css and font hashes', () => {
    const build = (chunk: string, css: string, font: string) =>
      `<script src="/_next/static/chunks/${chunk}.js"></script>` +
      `<link rel="stylesheet" href="/_next/static/chunks/${css}.css"/>` +
      `<link as="font" href="/_next/static/media/jetbrains_mono_400.p.${font}.woff2"/>`;
    const first = normalizeBuildReferences(
      build('21jms4arhh335', '3yw9w6v7sqisg', '0vv9lj_ghh08a'),
      {
        buildId: BUILD_ID,
      },
    );
    const second = normalizeBuildReferences(build('3zm3wawhx_0n3', '1dqhrnlkm3a15', 'abc123_xyz'), {
      buildId: BUILD_ID,
    });
    expect(first).toBe(second);
  });

  it('keeps the file extension and the font family so a changed asset kind still differs', () => {
    const text = normalizeBuildReferences(
      '/_next/static/chunks/21jms4arhh335.js /_next/static/media/jetbrains_mono_700.p.21we.woff2',
      { buildId: BUILD_ID },
    );
    expect(text).toContain('/_next/static/chunks/[chunk].js');
    expect(text).toContain('/_next/static/media/jetbrains_mono_700.p.[hash].woff2');
  });

  it('replaces chunk references inside an escaped flight payload as well', () => {
    const flight = String.raw`1:I[1234,[\"static/chunks/3c-winbfknznp.js\"],\"default\"]`;
    expect(normalizeBuildReferences(flight, { buildId: BUILD_ID })).toBe(
      String.raw`1:I[1234,[\"static/chunks/[chunk].js\"],\"default\"]`,
    );
  });

  it('replaces the build id wherever it appears', () => {
    const text = normalizeBuildReferences(
      `"b":"${BUILD_ID}" /_next/static/${BUILD_ID}/_ssgManifest.js`,
      {
        buildId: BUILD_ID,
      },
    );
    expect(text).not.toContain(BUILD_ID);
    expect(text).toContain('/_next/static/[build-id]/_ssgManifest.js');
  });

  it('replaces the generated font variable class names', () => {
    expect(
      normalizeBuildReferences('<html class="_f20_G_variable Lm39Oq_variable">', {
        buildId: BUILD_ID,
      }),
    ).toBe('<html class="[font]_variable [font]_variable">');
  });

  it('leaves content that is not a build reference untouched', () => {
    const text = 'Erik Cunha, 2026-12-08, /api/healthz, /_next/image?url=%2Fog.png';
    expect(normalizeBuildReferences(text, { buildId: BUILD_ID })).toBe(text);
  });

  it('does not treat a short build id as a reference, so prose is never rewritten', () => {
    expect(normalizeBuildReferences('abc abc', { buildId: 'abc' })).toBe('abc abc');
  });
});

describe('stripFlightScripts', () => {
  it('removes inline scripts that push to the flight array and keeps the other scripts', () => {
    const html =
      '<body><script>self.__next_f.push([1,"x"])</script>' +
      '<script type="application/ld+json">{"a":1}</script>' +
      '<script src="/a.js" async=""></script><p>text</p></body>';
    const stripped = stripFlightScripts(html);
    expect(stripped).not.toContain('__next_f');
    expect(stripped).toContain('<script type="application/ld+json">{"a":1}</script>');
    expect(stripped).toContain('<script src="/a.js" async=""></script>');
    expect(stripped).toContain('<p>text</p>');
  });
});

describe('normalizeHtml', () => {
  it('puts every tag on its own line so a diff points at the changed element', () => {
    const lines = normalizeHtml('<div><p>one</p><p>two</p></div>', { buildId: BUILD_ID }).split(
      '\n',
    );
    expect(lines).toContain('<p>one</p>');
    expect(lines).toContain('<p>two</p>');
  });

  it('ends with a single line break and is idempotent', () => {
    const once = normalizeHtml('<p>a</p>', { buildId: BUILD_ID });
    expect(once.endsWith('\n')).toBe(true);
    expect(once.endsWith('\n\n')).toBe(false);
    expect(normalizeHtml(once, { buildId: BUILD_ID })).toBe(once);
  });

  it('keeps text content, so a changed word shows as a difference', () => {
    const base = normalizeHtml('<p>hello</p>', { buildId: BUILD_ID });
    const head = normalizeHtml('<p>hullo</p>', { buildId: BUILD_ID });
    expect(base).not.toBe(head);
  });
});

describe('normalizeHeaders', () => {
  it('lowercases names, sorts them and drops the headers that vary per request', () => {
    const text = normalizeHeaders(
      [
        ['Date', 'Tue, 15 Dec 2026 20:29:26 GMT'],
        ['ETag', '"abc"'],
        ['Content-Length', '12'],
        ['Connection', 'keep-alive'],
        ['Keep-Alive', 'timeout=5'],
        ['x-nextjs-cache', 'STALE'],
        ['Last-Modified', 'Mon, 14 Dec 2026 10:00:00 GMT'],
        ['X-Frame-Options', 'DENY'],
        ['Cache-Control', 's-maxage=60'],
      ],
      { buildId: BUILD_ID },
    );
    expect(text).toBe('cache-control: s-maxage=60\nx-frame-options: DENY\n');
  });

  it('keeps the security and cache headers the plan compares', () => {
    const text = normalizeHeaders(
      [
        ['Content-Security-Policy', "default-src 'self'"],
        ['Strict-Transport-Security', 'max-age=63072000; includeSubDomains'],
        ['Speculation-Rules', '"/speculation-rules.json"'],
      ],
      { buildId: BUILD_ID },
    );
    expect(text).toContain("content-security-policy: default-src 'self'");
    expect(text).toContain('strict-transport-security: max-age=63072000; includeSubDomains');
    expect(text).toContain('speculation-rules: "/speculation-rules.json"');
  });

  it('normalizes build hashes inside the link header', () => {
    const text = normalizeHeaders(
      [['link', '</_next/static/media/jetbrains_mono_400.p.0vv9lj_ghh08a.woff2>; rel=preload']],
      { buildId: BUILD_ID },
    );
    expect(text).toBe(
      'link: </_next/static/media/jetbrains_mono_400.p.[hash].woff2>; rel=preload\n',
    );
  });

  it('keeps repeated headers in the order received', () => {
    const text = normalizeHeaders(
      [
        ['set-cookie', 'a=1'],
        ['set-cookie', 'b=2'],
      ],
      { buildId: BUILD_ID },
    );
    expect(text).toBe('set-cookie: a=1\nset-cookie: b=2\n');
  });
});
