import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match';
import { describe, expect, it } from 'vitest';

import nextConfig from '@/next.config';

const REQUIRED_STATIC_HEADERS = [
  'Cross-Origin-Opener-Policy',
  'X-Frame-Options',
  'X-Content-Type-Options',
  'Referrer-Policy',
  'Permissions-Policy',
  'Strict-Transport-Security',
];

const RESOURCE_POLICY = 'Cross-Origin-Resource-Policy';
const GENERATED_PUBLIC_PATHS = ['/api/erik.json', '/sitemap.xml', '/icon.svg'];
const PUBLIC_DIRECTORY = join(process.cwd(), 'public');

function publicFilePaths(): string[] {
  return readdirSync(PUBLIC_DIRECTORY, { recursive: true, encoding: 'utf8' })
    .map((entry) => join(PUBLIC_DIRECTORY, entry))
    .filter((path) => statSync(path).isFile())
    .map((path) => `/${relative(PUBLIC_DIRECTORY, path)}`);
}

async function headerValues(path: string, key: string): Promise<string[]> {
  const rules = (await nextConfig.headers?.()) ?? [];
  return rules
    .filter((rule) => getPathMatch(rule.source)(path) !== false)
    .flatMap((rule) => rule.headers)
    .filter((header) => header.key === key)
    .map((header) => header.value);
}

describe('next.config security posture', () => {
  it('does not advertise the framework in an X-Powered-By header', () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it('sets every static security header on every path', async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const everyPath = rules.find((rule) => rule.source === '/(.*)');
    const keys = (everyPath?.headers ?? []).map((header) => header.key);
    expect(keys).toEqual(expect.arrayContaining(REQUIRED_STATIC_HEADERS));
  });

  it.each([
    '/_next/static/chunks/app.js',
    '/_next/static/chunks/app.css',
    '/_next/static/media/font.woff2',
  ])('keeps the build asset %s from being embedded by another origin', async (path) => {
    expect(await headerValues(path, RESOURCE_POLICY)).toEqual(['same-origin']);
  });

  it('leaves every public file, the OG image and the discovery endpoints embeddable', async () => {
    const paths = [...publicFilePaths(), ...GENERATED_PUBLIC_PATHS];
    expect(paths).toEqual(
      expect.arrayContaining(['/og.png', '/llms.txt', '/robots.txt', '/.well-known/agent.json']),
    );

    const restricted: string[] = [];
    for (const path of paths) {
      if ((await headerValues(path, RESOURCE_POLICY)).length > 0) restricted.push(path);
    }
    expect(restricted).toEqual([]);
  });
});
