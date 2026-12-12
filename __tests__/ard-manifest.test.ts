// behavioral-test-allow: the artifact under test IS the static ARD manifest in public/.well-known.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const MANIFEST_FILE = 'public/.well-known/ard.json';
const SITE_ORIGIN = 'https://www.erikunha.dev';
const MIN_QUERIES = 2;
const MAX_QUERIES = 5;

// Rules extracted from Lighthouse 13.8 third-party/ard/ard.js (ARD v0.91).
const URN_REGEX =
  /^urn:air:[a-zA-Z0-9.-]+:(?:[a-zA-Z0-9._~!$&'()*+,;=@/-]|%[0-9a-fA-F]{2})+(?::(?:[a-zA-Z0-9._~!$&'()*+,;=@/-]|%[0-9a-fA-F]{2})+)?$/;
const MEDIA_TYPE_REGEX =
  /^[0-9A-Za-z][0-9A-Za-z!#$&^_.+-]{0,126}\/[0-9A-Za-z][0-9A-Za-z!#$&^_.+-]{0,126}$/;
const EXTENSION_MEDIA_PREFIX = 'application/';
const EMAIL_REGEX = /[^\s"@]+@[^\s"@]+\.[a-z]{2,}/i;

// Site URL path to the source file that serves it.
const ROUTE_SOURCES: Record<string, string> = {
  '/api/erik.json': 'app/api/erik.json/route.ts',
};

interface ArdEntry {
  identifier?: unknown;
  displayName?: unknown;
  type?: unknown;
  url?: unknown;
  data?: unknown;
  representativeQueries?: unknown;
}

function loadManifest(): { entries: ArdEntry[] } {
  return JSON.parse(readFileSync(path.join(ROOT, MANIFEST_FILE), 'utf8'));
}

describe('ARD manifest at /.well-known/ard.json', () => {
  it('exists as a static file Next serves from public/', () => {
    expect(existsSync(path.join(ROOT, MANIFEST_FILE))).toBe(true);
  });

  it('has a non-empty entries array', () => {
    const { entries } = loadManifest();
    expect(Array.isArray(entries)).toBe(true);
    expect(entries.length).toBeGreaterThan(0);
  });

  it('gives every entry a valid urn:air identifier, a name and a warning-free media type', () => {
    for (const entry of loadManifest().entries) {
      expect(String(entry.identifier)).toMatch(URN_REGEX);
      expect(typeof entry.displayName === 'string' && entry.displayName.length > 0).toBe(true);
      const type = String(entry.type);
      expect(type).toMatch(MEDIA_TYPE_REGEX);
      expect(type.startsWith(EXTENSION_MEDIA_PREFIX)).toBe(true);
    }
  });

  it('gives every entry exactly one of url or data', () => {
    for (const entry of loadManifest().entries) {
      expect('url' in entry !== 'data' in entry).toBe(true);
    }
  });

  it('gives every entry 2 to 5 string representativeQueries', () => {
    for (const entry of loadManifest().entries) {
      const queries = entry.representativeQueries;
      expect(Array.isArray(queries)).toBe(true);
      const list = queries as unknown[];
      expect(list.length).toBeGreaterThanOrEqual(MIN_QUERIES);
      expect(list.length).toBeLessThanOrEqual(MAX_QUERIES);
      expect(list.every((q) => typeof q === 'string')).toBe(true);
    }
  });

  it('lists only urls that are real routes on the canonical www host', () => {
    for (const entry of loadManifest().entries) {
      if (entry.url === undefined) continue;
      const url = new URL(String(entry.url));
      expect(url.origin).toBe(SITE_ORIGIN);
      const source = ROUTE_SOURCES[url.pathname];
      expect(source, `${url.pathname} has no known route source`).toBeDefined();
      expect(existsSync(path.join(ROOT, source ?? ''))).toBe(true);
    }
  });

  it('carries no email address', () => {
    expect(readFileSync(path.join(ROOT, MANIFEST_FILE), 'utf8')).not.toMatch(EMAIL_REGEX);
  });
});
