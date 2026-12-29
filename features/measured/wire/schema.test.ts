import { describe, expect, it } from 'vitest';

const base = { path: '/', vw: 1280, metrics: [{ name: 'CLS', value: 0.1 }] };

const schema = () => import('@/features/measured/wire/schema');

const PAGE_TAGS =
  'a article aside body button canvas code details div figure footer form h1 h2 h3 h4 h5 h6 header html img input label li main nav ol p picture pre section select small span strong summary svg table textarea time ul video';

describe('VitalsPayload stored labels', () => {
  it('keeps every ordinary page element and a full SHA, and folds or drops the rest', async () => {
    const { VitalsPayload } = await schema();
    const read = (tag: string, release = 'abc1234') =>
      VitalsPayload.parse({ ...base, release, metrics: [{ name: 'CLS', value: 0.1, tag }] });

    for (const tag of PAGE_TAGS.split(' ')) expect(read(tag).metrics[0]?.tag, tag).toBe(tag);
    expect(read('my-widget').metrics[0]?.tag).toBe('other');
    expect(read('p', 'build-abc1234').release).toBeUndefined();
    expect(read('p', 'abc1234-dirty').release).toBeUndefined();
  });
});

describe('VitalsPayload path', () => {
  it('takes only a path from the site root, so a bad one never counts as the home page', async () => {
    const { VitalsPayload } = await schema();
    const accepts = (path: string) => VitalsPayload.safeParse({ ...base, path }).success;

    expect(['/', '/pt', '/cv'].map(accepts)).toEqual([true, true, true]);
    expect(['', 'x/cv', 'cv', ' /cv'].map(accepts)).toEqual([false, false, false, false]);
  });
});

describe('VitalsPayload release', () => {
  it.each(['abc1234', '53c1a6f', 'a'.repeat(40)])('keeps the hex SHA %s', async (release) => {
    const { VitalsPayload } = await schema();
    expect(VitalsPayload.parse({ ...base, release }).release).toBe(release);
  });

  it.each([
    'abc123',
    'a'.repeat(41),
    'ABC1234',
    'v1.2.3-beta',
    'user@example.com',
    'zzzzzzz',
    'abc1234-dirty',
    'build-abc1234',
  ])('drops %s instead of storing it', async (release) => {
    const { VitalsPayload } = await schema();
    expect(VitalsPayload.parse({ ...base, release }).release).toBeUndefined();
  });
});

describe('VitalsPayload metric id', () => {
  const idOf = async (id: unknown) => {
    const { VitalsPayload } = await schema();
    const parsed = VitalsPayload.parse({ ...base, metrics: [{ name: 'CLS', value: 0.1, id }] });
    return parsed.metrics.map((metric) => metric.id);
  };

  it('keeps an id of exactly 13 digits', async () => {
    expect(await idOf('1234567890123')).toEqual(['1234567890123']);
  });

  it.each([
    '123456789012',
    '12345678901234',
    '123456789012a',
    'v6-1700000000000-1234567890123',
    1234567890123,
    null,
  ])('drops the id %s and keeps the record', async (id) => {
    expect(await idOf(id)).toEqual([undefined]);
  });
});
