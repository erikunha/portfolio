import { describe, expect, it } from 'vitest';
import { parseFeed } from '@/features/links/model/youtube';

const HOSTILE_LENGTH = 256_000;
const HOSTILE_BOUND_MS = 100;

const repeated = (unit: string) => unit.repeat(Math.ceil(HOSTILE_LENGTH / unit.length));
const entry = (inner: string) =>
  `<entry><yt:videoId>id1</yt:videoId><published>2026-10-01</published>${inner}</entry>`;

describe('parseFeed cost on a broken feed', () => {
  it.each([
    ['unclosed entries', repeated('<entry>')],
    ['entry tags that never end', repeated('<entry ')],
    ['link tags that never end', entry(`<title>t</title>${repeated('<link ')}`)],
    ['unclosed titles', entry(repeated('<title>'))],
    ['title tags that never end', entry(repeated('<title '))],
    ['unclosed descriptions', entry(`<title>t</title>${repeated('<media:description>')}`)],
    ['thumbnail tags that never end', entry(`<title>t</title>${repeated('<media:thumbnail ')}`)],
    ['unclosed CDATA sections', entry(`<title>${repeated('<![CDATA[')}</title>`)],
  ])('grows linearly on %s', (_name, xml) => {
    const startedAt = performance.now();
    parseFeed(xml);
    expect(performance.now() - startedAt).toBeLessThan(HOSTILE_BOUND_MS);
  });
});
