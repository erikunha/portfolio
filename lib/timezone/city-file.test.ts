import { brotliCompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { GET } from '@/app/cities/[locale]/route';

const get = (locale: string) =>
  GET(new Request('http://localhost/cities'), { params: Promise.resolve({ locale }) });

describe('the city file of a page language', () => {
  it('is served at a fixed address, revalidated and kept out of search', async () => {
    const response = await get('pt');

    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    expect(response.headers.get('cache-control')).toContain('must-revalidate');
    expect(await response.text()).toContain('Alemanha');
  });

  it.each(['en', 'pt'])('stays under its size limit in %s', async (language) => {
    const body = await (await get(language)).text();

    expect(brotliCompressSync(body).byteLength).toBeLessThan(18_300);
  });

  it('has nothing for another language', async () => {
    expect((await get('de')).status).toBe(404);
  });
});
