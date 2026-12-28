import { expect, test } from '@/tests/e2e/_helpers/test';

const PARTS = ['erik.module-sizes:', 'document.body.dataset.motion=localStorage.getItem('];

for (const route of ['/', '/pt', '/summary']) {
  test(`${route} carries the first script once: not as page data, not in a chunk`, async ({
    request,
  }) => {
    const html = await (await request.get(route)).text();
    const inline = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(
      ([, text]) => text,
    );
    const sources = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(([, src]) => `${src}`);
    expect(sources).not.toHaveLength(0);
    const chunks = await Promise.all(sources.map(async (src) => (await request.get(src)).text()));
    for (const part of PARTS) {
      expect(
        [...inline, ...chunks].filter((text) => text?.includes(part)),
        part,
      ).toHaveLength(1);
    }
  });
}
