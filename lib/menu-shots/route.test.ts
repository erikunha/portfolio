import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/menu-shots/[prefix]/[locale]/[size]/[kind]/[file]/route';

vi.mock('next/cache', () => ({ cacheLife: () => undefined }));

const bytesOf = (head: string) => new TextEncoder().encode(head);
const params = Promise.resolve({
  prefix: '5-1',
  locale: 'en',
  size: 'phone',
  kind: 'window',
  file: 'bio.img',
});
const ask = () => GET(new Request('http://local/'), { params });
const release = (picture: Uint8Array<ArrayBuffer>) =>
  vi.stubGlobal('fetch', async (url: string) =>
    url.endsWith('manifest.json') ? Response.json({ prefix: '5-1' }) : new Response(picture),
  );

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the menu picture route', () => {
  it.each([
    ['RIFF0000WEBP', 'image/webp'],
    ['\0\0\0 ftypavif', 'image/avif'],
  ])('serves %j as %s, immutable', async (head, type) => {
    release(bytesOf(head));
    const response = await ask();
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(type);
    expect(response.headers.get('cache-control')).toContain('immutable');
  });

  it('answers a short 404 for bytes that are no picture', async () => {
    release(bytesOf('<!doctype html>'));
    const response = await ask();
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('public, max-age=60');
  });

  it('never caches the local set', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'shots-'));
    await writeFile(join(directory, 'en-phone-window-bio.img'), 'RIFF0000WEBP');
    vi.stubEnv('MENU_SHOTS_DIR', directory);
    vi.stubEnv('VERCEL', '');
    const response = await ask();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
