import { describe, expect, it } from 'vitest';
import type { VitalsPayloadBody } from '@/features/measured/wire/schema';

const records = () => import('@/features/measured/wire/records');

const cls = { name: 'CLS', value: 0.1 } as const;

const payload = (over: Partial<VitalsPayloadBody> = {}): VitalsPayloadBody => ({
  path: '/',
  vw: 1280,
  metrics: [cls],
  ...over,
});

const stored = { name: 'CLS', value: 0.1, route: 'home', locale: 'en', device: 'desktop' };

describe('toVitalRecords', () => {
  it('files each path under its route in both languages, with the release marked unknown', async () => {
    const { toVitalRecords } = await records();
    const routeOf = (path: string) => toVitalRecords(payload({ path }))[0]?.route;

    for (const route of ['summary', 'cv', 'links', 'design-system', 'privacy']) {
      expect([routeOf(`/${route}`), routeOf(`/pt/${route}`)]).toEqual([route, route]);
    }
    expect([routeOf('/'), routeOf('/pt'), routeOf('/pt/')]).toEqual(['home', 'home', 'home']);
    expect([routeOf('/ptx'), routeOf('/nope')]).toEqual(['other', 'other']);
    expect(toVitalRecords(payload())).toStrictEqual([{ ...stored, release: 'unknown' }]);
  });

  it('splits mobile from desktop between 767 and 768 pixels', async () => {
    const { toVitalRecords } = await records();

    expect(toVitalRecords(payload({ vw: 767 }))[0]?.device).toBe('mobile');
    expect(toVitalRecords(payload({ vw: 768 }))[0]?.device).toBe('desktop');
  });

  it.each([
    [{}, {}],
    [{ tag: 'h1' }, { el: 'h1' }],
    [{ landmark: 'bio' }, { el: 'other@bio' }],
    [{ landmark: 'other' }, {}],
    [{ tag: 'h1', landmark: 'bio' }, { el: 'h1@bio' }],
  ])('labels %j as %j and stores no empty field', async (element, label) => {
    const { toVitalRecords } = await records();

    expect(
      toVitalRecords(payload({ release: 'abc1234', metrics: [{ ...cls, ...element }] })),
    ).toStrictEqual([{ ...stored, release: 'abc1234', ...label }]);
  });

  it('keeps the interaction type of an INP only when the browser reported one', async () => {
    const { toVitalRecords } = await records();
    const inp = { name: 'INP', value: 90, inputDelay: 1, processing: 2, presentation: 3 } as const;
    const read = (metric: VitalsPayloadBody['metrics'][number]) =>
      toVitalRecords(payload({ metrics: [metric] }))[0];
    const expected = {
      ...stored,
      name: 'INP',
      value: 90,
      release: 'unknown',
      parts: { inputDelay: 1, processing: 2, presentation: 3 },
    };

    expect(read(inp)).toStrictEqual(expected);
    expect(read({ ...inp, input: 'keyboard', nav: 'reload', loadState: 'complete' })).toStrictEqual(
      {
        ...expected,
        input: 'keyboard',
        nav: 'reload',
        loadState: 'complete',
      },
    );
  });
});

describe('toVitalRecords metric id', () => {
  it('keeps the id of the measurement and adds none when it is absent', async () => {
    const { toVitalRecords } = await records();

    const [withId] = toVitalRecords(payload({ metrics: [{ ...cls, id: '1234567890123' }] }));
    const [without] = toVitalRecords(payload({ metrics: [cls] }));

    expect(withId).toHaveProperty('id', '1234567890123');
    expect(without).not.toHaveProperty('id');
  });
});
