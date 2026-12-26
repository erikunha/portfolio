import { beforeEach, describe, expect, it } from 'vitest';

let csp: typeof import('@/lib/errors/csp-violation');

beforeEach(async () => {
  csp = await import('@/lib/errors/csp-violation');
});

describe('the fields kept from a violation report', () => {
  it('are accepted only in their exact shape, and are otherwise unknown', () => {
    for (const source of [
      'chrome-extension://a',
      'safari-web-extension://a',
      '  moz-extension://a',
    ]) {
      expect(csp.isExtensionSource(source)).toBe(true);
    }
    expect(csp.isExtensionSource('https://cdn.example.com/chrome-extension:/x.js')).toBe(false);
    expect(csp.documentPath('https://erikunha.dev/pt')).toBe('/pt');
    expect(csp.documentPath('http://erikunha.dev/pt')).toBe('/pt');
    expect(csp.documentPath('web+https://erikunha.dev/pt')).toBe('unknown');
    expect(csp.cspDirective('script-src-elem')).toBe('script-src-elem');
    expect(csp.cspDirective("script-src 'self'")).toBe('unknown');
    expect(csp.cspDirective('"><img-src')).toBe('unknown');
    expect(csp.blockedHost('wasm-eval')).toBe('wasm-eval');
    expect(csp.blockedHost('inline token=abc123')).toBe('unknown');
    expect(csp.blockedHost('token=abc123 eval')).toBe('unknown');
  });
});

describe('isExtensionSource', () => {
  it.each([
    'chrome-extension://abc/x.js',
    'moz-extension://abc',
    'safari-web-extension://abc',
    '  chrome-extension://abc',
    'EXTENSION:foo',
  ])('flags %s', (value) => {
    expect(csp.isExtensionSource(value)).toBe(true);
  });

  it.each([
    'https://example.com',
    'https://cdn.example.com/chrome-extension:/x.js',
    'inline',
    '',
    undefined,
  ])('passes %s', (value) => {
    expect(csp.isExtensionSource(value)).toBe(false);
  });
});

describe('blockedHost', () => {
  it('keeps only the host of a URL', () => {
    expect(csp.blockedHost('https://cdn.example.com/a.js?q=1')).toBe('cdn.example.com');
  });

  it('falls back to the scheme when there is no host', () => {
    expect(csp.blockedHost('data:text/plain,hi')).toBe('data');
  });

  it('keeps a bare source keyword', () => {
    expect(csp.blockedHost('inline')).toBe('inline');
  });

  it.each(['inline token=abc123', 'token=abc123 eval'])(
    'does not echo free text that only contains a keyword: %s',
    (value) => {
      expect(csp.blockedHost(value)).toBe(csp.UNKNOWN);
    },
  );

  it('keeps a hyphenated source keyword', () => {
    expect(csp.blockedHost('wasm-eval')).toBe('wasm-eval');
  });

  it('hides anything else', () => {
    expect(csp.blockedHost('not a url with spaces!')).toBe(csp.UNKNOWN);
    expect(csp.blockedHost(undefined)).toBe(csp.UNKNOWN);
  });

  it('caps the host length', () => {
    const host = `${'a'.repeat(csp.MAX_FIELD_CHARS + 50)}.com`;
    expect(csp.blockedHost(`https://${host}/`).length).toBeLessThanOrEqual(csp.MAX_FIELD_CHARS);
  });
});

describe('documentPath', () => {
  it('returns the path of a web URL without query or hash', () => {
    expect(csp.documentPath('https://erikunha.dev/pt?x=1#y')).toBe('/pt');
  });

  it('returns the path of a plain http URL', () => {
    expect(csp.documentPath('http://localhost:3000/pt')).toBe('/pt');
  });

  it('refuses a custom protocol that ends like a web one', () => {
    expect(csp.documentPath('web+https://erikunha.dev/pt')).toBe(csp.UNKNOWN);
  });

  it('refuses non-web protocols and junk', () => {
    expect(csp.documentPath('file:///etc/passwd')).toBe(csp.UNKNOWN);
    expect(csp.documentPath('nope')).toBe(csp.UNKNOWN);
    expect(csp.documentPath(undefined)).toBe(csp.UNKNOWN);
  });

  it('cleans the path before it cuts it', () => {
    const lead = 'a'.repeat(csp.MAX_FIELD_CHARS - 14);
    const path = `/${lead}/jane.doe@example.com`;

    expect(csp.documentPath(`https://erikunha.dev${path}`)).toBe(`/${lead}/<email>`);
  });

  it('caps the path length', () => {
    const path = `/${'a'.repeat(csp.MAX_FIELD_CHARS + 50)}`;
    expect(csp.documentPath(`https://erikunha.dev${path}`).length).toBe(csp.MAX_FIELD_CHARS);
  });
});

describe('cspDirective', () => {
  it('accepts a directive name', () => {
    expect(csp.cspDirective('script-src-elem')).toBe('script-src-elem');
  });

  it.each(["script-src 'self'", 'script-src\nforged log line', '"><img-src'])(
    'rejects a directive name with text around it: %j',
    (value) => {
      expect(csp.cspDirective(value)).toBe(csp.UNKNOWN);
    },
  );

  it('rejects anything else, including a missing value', () => {
    expect(csp.cspDirective('Script Src')).toBe(csp.UNKNOWN);
    expect(csp.cspDirective(undefined)).toBe(csp.UNKNOWN);
    expect(csp.cspDirective('a'.repeat(65))).toBe(csp.UNKNOWN);
  });
});

describe('cspDisposition', () => {
  it('accepts the two known dispositions', () => {
    expect(csp.cspDisposition('enforce')).toBe('enforce');
    expect(csp.cspDisposition('report')).toBe('report');
  });

  it('maps everything else to unknown', () => {
    expect(csp.cspDisposition('other')).toBe(csp.UNKNOWN);
    expect(csp.cspDisposition(undefined)).toBe(csp.UNKNOWN);
  });
});

describe('the fields of the daily violation counter', () => {
  const DOCUMENT = 'https://erikunha.dev/pt?x=1';

  it.each([
    ['inline', 'inline'],
    ['eval', 'eval'],
    ['wasm-eval', 'eval'],
    ['self', 'own-host'],
    ['https://erikunha.dev/a.js?token=abc', 'own-host'],
    ['https://cdn.exemplo/x.js', 'third-party'],
    ['data', 'unknown'],
    ['data:text/html,x', 'unknown'],
    ['trusted-types-sink', 'unknown'],
    [undefined, 'unknown'],
  ])('classes the blocked value %s as %s', (blocked, kind) => {
    expect(csp.cspKind(blocked, DOCUMENT)).toBe(kind);
  });

  it('calls no host its own when the document address is missing', () => {
    expect(csp.cspKind('https://erikunha.dev/a.js', undefined)).toBe('unknown');
  });

  it('keeps only the directives of the fixed list', () => {
    expect(csp.cspCounterDirective('style-src-elem')).toBe('style-src-elem');
    expect(csp.cspCounterDirective('frame-ancestors')).toBe('frame-ancestors');
    expect(csp.cspCounterDirective('made-up-src')).toBe('unknown');
    expect(csp.cspCounterDirective("script-src 'self'")).toBe('unknown');
    expect(csp.cspCounterDirective(undefined)).toBe('unknown');
  });
});
