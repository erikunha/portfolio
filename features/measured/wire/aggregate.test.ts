import { describe, expect, it } from 'vitest';
import { formatVitals, percentile, summarizeVitals } from '@/features/measured/wire/aggregate';
import { rateVital } from '@/features/measured/wire/metrics';
import { parseReportArgs } from '@/features/measured/wire/report-args';

const record = (value: number, extra: Record<string, unknown> = {}) => ({
  name: 'LCP',
  value,
  route: 'home',
  locale: 'en',
  device: 'mobile',
  release: 'r1',
  ...extra,
});

describe('percentile', () => {
  it('takes the nearest rank', () => {
    expect(percentile([1, 2, 3, 4], 0.75)).toBe(3);
    expect(percentile([5], 0.75)).toBe(5);
    expect(percentile([], 0.75)).toBe(0);
  });
});

describe('summarizeVitals', () => {
  it('groups by metric, route, device and release and computes p75 and rating shares', () => {
    const groups = summarizeVitals([
      record(1000),
      record(2000),
      record(3000, { parts: { ttfb: 500, renderDelay: 2000 }, el: 'h1@bio' }),
      record(5000, { parts: { ttfb: 700, renderDelay: 3000 }, el: 'h1@bio' }),
      record(900, { release: 'r2' }),
    ]);

    const r1 = groups.find((group) => group.release === 'r1');
    expect(r1).toMatchObject({ count: 4, p75: 3000, slowCount: 2 });
    expect(r1?.share).toEqual({ good: 0.5, 'needs-improvement': 0.25, poor: 0.25 });
    expect(r1?.slowParts).toEqual({ ttfb: 600, renderDelay: 2500 });
    expect(r1?.topElements).toEqual([{ el: 'h1@bio', count: 2 }]);
    expect(groups.find((group) => group.release === 'r2')?.count).toBe(1);
  });

  it('reads the JSON strings Redis may hand back and skips records it cannot read', () => {
    const groups = summarizeVitals([JSON.stringify(record(100)), '{broken', null, 42, {}]);

    expect(groups).toHaveLength(1);
    expect(groups[0]?.count).toBe(1);
  });

  it('prints one block per group with the slow subparts and elements', () => {
    const text = formatVitals(
      summarizeVitals([record(4500, { parts: { ttfb: 100 }, el: 'img@bio' })]),
    );

    expect(text).toContain('LCP home mobile r1 n=1 p75=4500ms');
    expect(text).toContain('ttfb=100ms');
    expect(text).toContain('img@bio x1');
    expect(formatVitals([])).toBe('no records');
  });
});

describe('parseReportArgs', () => {
  const now = new Date('2026-11-24T10:00:00Z');

  it('defaults to the current ISO week', () => {
    expect(parseReportArgs([], now)).toEqual({ ok: true, args: { week: '2026-W48', json: false } });
  });

  it('reads the week, release, route and json flags', () => {
    expect(
      parseReportArgs(['--week', '2026-W47', '--release', 'abc', '--route', 'cv', '--json'], now),
    ).toEqual({
      ok: true,
      args: { week: '2026-W47', release: 'abc', route: 'cv', json: true },
    });
  });

  it.each([
    [['--week', 'last'], '--week'],
    [['--week'], 'needs a value'],
    [['--nope', 'x'], 'unknown argument'],
  ])('refuses %j', (argv, message) => {
    const parsed = parseReportArgs(argv, now);
    expect(parsed.ok).toBe(false);
    expect(parsed.ok ? '' : parsed.message).toContain(message);
  });
});

const repeated = (times: number, value: number, extra: Record<string, unknown> = {}) =>
  Array.from({ length: times }, () => record(value, extra));

describe('rateVital at the published Web Vitals thresholds', () => {
  it.each([
    ['LCP', 2500, 'good'],
    ['LCP', 2501, 'needs-improvement'],
    ['LCP', 4000, 'needs-improvement'],
    ['LCP', 4001, 'poor'],
    ['INP', 200, 'good'],
    ['INP', 201, 'needs-improvement'],
    ['INP', 500, 'needs-improvement'],
    ['INP', 501, 'poor'],
    ['CLS', 0.1, 'good'],
    ['CLS', 0.1001, 'needs-improvement'],
    ['CLS', 0.25, 'needs-improvement'],
    ['CLS', 0.2501, 'poor'],
  ] as const)('rates %s %d as %s', (name, value, rating) => {
    expect(rateVital(name, value)).toBe(rating);
  });
});

describe('summarizeVitals on the published numbers', () => {
  it('takes p75 from the values in numeric order whatever order they arrived in', () => {
    const [group] = summarizeVitals([record(5000), record(3000), record(900), record(1000)]);

    expect(group?.p75).toBe(3000);
  });

  it('skips a record that names no metric or carries no value', () => {
    const groups = summarizeVitals([
      record(100),
      { value: 100, route: 'home' },
      { name: 'LCP', route: 'home' },
    ]);

    expect(groups.map(({ name, count }) => [name, count])).toEqual([['LCP', 1]]);
  });

  it('lists the five elements behind most slow loads, most frequent first, and no unlabelled load', () => {
    const [group] = summarizeVitals([
      ...repeated(1, 5000, { el: 'a' }),
      ...repeated(2, 5000, { el: 'b' }),
      ...repeated(3, 5000, { el: 'c' }),
      ...repeated(4, 5000, { el: 'd' }),
      ...repeated(5, 5000, { el: 'e' }),
      ...repeated(6, 5000, { el: 'f' }),
      ...repeated(7, 5000),
      record(100, { el: 'fast' }),
    ]);

    expect(group?.topElements).toEqual([
      { el: 'f', count: 6 },
      { el: 'e', count: 5 },
      { el: 'd', count: 4 },
      { el: 'c', count: 3 },
      { el: 'b', count: 2 },
    ]);
  });

  it('orders the report by metric and then by the busiest group', () => {
    const groups = summarizeVitals([
      record(1000, { release: 'quiet' }),
      ...repeated(2, 1000, { release: 'busy' }),
      record(100, { name: 'INP' }),
      record(0.01, { name: 'CLS' }),
    ]);

    expect(groups.map(({ name, release, count }) => `${name} ${release} ${count}`)).toEqual([
      'CLS r1 1',
      'INP r1 1',
      'LCP busy 2',
      'LCP quiet 1',
    ]);
  });

  it('prints each group with its shares, its unit and only the detail lines it has', () => {
    const text = formatVitals(
      summarizeVitals([
        record(0.3, { name: 'CLS', el: 'img@bio' }),
        record(0.3, { name: 'CLS', el: 'div@bio' }),
        record(1000),
        record(2000),
        record(3000, { parts: { ttfb: 500, renderDelay: 2000 } }),
        record(5000, { parts: { ttfb: 700, renderDelay: 3000 } }),
        record(900, { release: 'r2' }),
      ]),
    );

    expect(text.split('\n')).toEqual([
      'CLS home mobile r1 n=2 p75=0.3 good 0% ni 0% poor 100%',
      '  slow elements: img@bio x1, div@bio x1',
      'LCP home mobile r1 n=4 p75=3000ms good 50% ni 25% poor 25%',
      '  slow mean (2): ttfb=600ms renderDelay=2500ms',
      'LCP home mobile r2 n=1 p75=900ms good 100% ni 0% poor 0%',
    ]);
  });
});

describe('summarizeVitals with updated records', () => {
  const newestFirst = (name: string, ...values: number[]) =>
    values.map((value) => record(value, { name, id: '1111111111111' }));

  it.each([
    ['INP', [480, 120], 480],
    ['INP', [120, 480], 120],
    ['CLS', [0.3, 0.1], 0.3],
    ['CLS', [0.1, 0.3], 0.3],
    ['LCP', [900, 1200], 900],
  ])('counts one %s from records %j, newest first, at %d', (name, values, kept) => {
    const [group] = summarizeVitals(newestFirst(name, ...values));

    expect(group).toMatchObject({ count: 1, p75: kept });
  });

  it('counts two names that carry one id as two measurements', () => {
    const groups = summarizeVitals([...newestFirst('INP', 100), ...newestFirst('CLS', 0.1)]);

    expect(groups.map((group) => group.count)).toEqual([1, 1]);
  });

  it('counts one measurement even when the viewport class changed between its updates', () => {
    const groups = summarizeVitals([
      record(200, { id: '1111111111111', device: 'desktop' }),
      record(100, { id: '1111111111111', device: 'mobile' }),
    ]);

    expect(groups).toEqual([expect.objectContaining({ count: 1, device: 'desktop' })]);
  });

  it('keeps every record that has no id', () => {
    const [group] = summarizeVitals([record(480), record(480)]);

    expect(group).toMatchObject({ count: 2 });
  });
});
