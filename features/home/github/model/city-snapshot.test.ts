import { describe, expect, it } from 'vitest';
import { windowStart } from './city-record';
import { cityTotals, latestMerged, parseCitySnapshot } from './city-snapshot';

const DAYS = { since: '2025-03-03', until: '2026-03-02' };

const file = {
  ...DAYS,
  repos: ['portfolio', 'ledgerlens'],
  checks: [7, 0],
  items: [
    [1, 10, 2, '2025-12-30', 0, 'First', 0, 0, 1],
    [3, 20, 1, '2026-02-01', 1, null, 0, 0, 2],
    [4, 5, 1, '2026-02-01', 4, 'Third', 0, 0, 3],
    [5, 1000, 9, '2026-03-01', 2, 'Draft', 1, 0, 40],
  ],
};

const withItem = (item: unknown) => ({
  ...DAYS,
  repos: ['portfolio'],
  checks: [0],
  items: [item],
});

describe('parseCitySnapshot', () => {
  it.each([-1, 0.5, '1', null, 36])(
    'refuses invalid additions %s against 35 merged lines',
    (additions) => {
      expect(() => parseCitySnapshot({ ...file, additions })).toThrow('city snapshot: additions');
    },
  );

  it('accepts a safe merged sum even when open lines would overflow it', () => {
    const items = [
      [1, Number.MAX_SAFE_INTEGER, 1, DAYS.until, 0, null, 0, 0, 1],
      [2, 1, 1, DAYS.until, 0, null, 1, 0, 1],
    ];
    const additions = Number.MAX_SAFE_INTEGER;
    expect(cityTotals(parseCitySnapshot({ ...file, items, additions })).diff).toEqual({
      additions,
      deletions: 0,
    });
  });

  it('refuses a split when the merged sum exceeds the safe integer range', () => {
    const items = [
      [1, Number.MAX_SAFE_INTEGER, 1, DAYS.until, 0, null, 0, 0, 1],
      [2, 1, 1, DAYS.until, 0, null, 0, 0, 1],
    ];
    expect(() => parseCitySnapshot({ ...file, items, additions: 1 })).toThrow(
      'city snapshot: additions',
    );
  });

  it('still refuses extra fields alongside additions', () => {
    expect(() => parseCitySnapshot({ ...file, additions: 1, deletions: 34 })).toThrow(
      'unexpected snapshot fields',
    );
  });

  it('names each column of a record', () => {
    expect(parseCitySnapshot(file).pulls[1]).toEqual({
      repo: 'portfolio',
      number: 3,
      size: 20,
      files: 2,
      commits: 1,
      day: '2026-02-01',
      category: 'fix',
      title: null,
      open: false,
    });
  });

  it.each([
    ['not an object', null, 'not an object'],
    ['no closing day', { repos: [], items: [] }, 'until'],
    ['no first day', { until: DAYS.until, repos: [], items: [] }, 'since'],
    [
      'a range of six months',
      { since: '2025-09-02', until: DAYS.until, repos: [], items: [] },
      'since',
    ],
    ['no repository list', { ...DAYS, items: [] }, 'repos'],
    ['no item list', { ...DAYS, repos: [], checks: [] }, 'items'],
    ['no checks of the repositories', { ...DAYS, repos: [], items: [] }, 'checks'],
    [
      'a record that carries its own checks and no total',
      {
        ...DAYS,
        repos: ['portfolio'],
        items: [[1, 1, 1, 1, '2026-01-01', 0, null, 0, 0]],
      },
      'checks',
    ],
    [
      'a total for no repository',
      { ...DAYS, repos: ['portfolio'], checks: [], items: [] },
      'checks',
    ],
    ['a negative total', { ...DAYS, repos: ['portfolio'], checks: [-1], items: [] }, 'checks[0]'],
    ['a short record', withItem([1, 2]), 'items[0]'],
    [
      'a record without the number of files',
      withItem([1, 1, 1, '2026-01-01', 0, null, 0, 0]),
      'items[0] is not a record of 9 values',
    ],
    [
      'a negative number of files',
      withItem([1, 1, 1, '2026-01-01', 0, null, 0, 0, -1]),
      'items[0] files',
    ],
    ['a negative count', withItem([1, -1, 1, '2026-01-01', 0, null, 0, 0, 1]), 'items[0] size'],
    ['a fraction', withItem([1.5, 1, 1, '2026-01-01', 0, null, 0, 0, 1]), 'items[0] number'],
    ['a day without a year', withItem([1, 1, 1, '05-19', 0, null, 0, 0, 1]), 'items[0] day'],
    [
      'a day that does not exist',
      withItem([1, 1, 1, '2026-02-30', 0, null, 0, 0, 1]),
      'items[0] day',
    ],
    [
      'an unknown category',
      withItem([1, 1, 1, '2026-01-01', 5, null, 0, 0, 1]),
      'items[0] category',
    ],
    ['an empty title', withItem([1, 1, 1, '2026-01-01', 0, '', 0, 0, 1]), 'items[0] title'],
    ['an unknown open flag', withItem([1, 1, 1, '2026-01-01', 0, null, 2, 0, 1]), 'items[0] open'],
    [
      'an unknown repository',
      withItem([1, 1, 1, '2026-01-01', 0, null, 0, 1, 1]),
      'items[0] repository',
    ],
  ])('refuses %s', (_name, input, message) => {
    expect(() => parseCitySnapshot(input)).toThrow(`city snapshot: ${message}`);
  });
});

describe('cityTotals', () => {
  it.each([0, 12, 35])('splits only merged lines with %i additions', (additions) => {
    const snapshot = parseCitySnapshot({ ...file, additions });
    expect(snapshot.additions).toBe(additions);
    expect(cityTotals(snapshot)).toMatchObject({
      linesChanged: 35,
      diff: { additions, deletions: 35 - additions },
    });
  });

  it('omits the split for legacy editions', () => {
    const snapshot = parseCitySnapshot(file);
    expect(snapshot).not.toHaveProperty('additions');
    expect(cityTotals(snapshot)).not.toHaveProperty('diff');
  });

  it.each([36, Number.MAX_SAFE_INTEGER + 1])(
    'refuses %i additions on a supplied snapshot',
    (additions) => {
      const snapshot = parseCitySnapshot(file);
      expect(() => cityTotals({ ...snapshot, additions })).toThrow('city snapshot: additions');
    },
  );

  it('counts open pull requests apart and sums merged ones only', () => {
    expect(cityTotals(parseCitySnapshot(file))).toEqual({
      merged: 3,
      open: 1,
      commits: 4,
      checks: 7,
      linesChanged: 35,
      perMonth: [
        { month: '2025-12', merged: 1, partial: null },
        { month: '2026-01', merged: 0, partial: null },
        { month: '2026-02', merged: 2, partial: null },
        { month: '2026-03', merged: 0, partial: 'end' },
      ],
    });
  });

  const months = (until: string, ...days: string[]) => {
    const [record] = parseCitySnapshot(file).pulls;
    if (!record) throw new Error('the fixture holds no record');
    const pulls = days.map((day, index) => ({ ...record, number: index, day }));
    return cityTotals({ until, pulls, checks: {} }).perMonth;
  };

  it('names thirteen months when the year touches the same one twice, both ends cut', () => {
    const touched = months('2026-12-27', '2025-12-29');
    expect(touched).toHaveLength(13);
    expect(touched.at(0)).toEqual({ month: '2025-12', merged: 1, partial: 'start' });
    expect(touched.at(-1)).toEqual({ month: '2026-12', merged: 0, partial: 'end' });
  });

  it('marks no month partial when the year starts and ends on a month edge', () => {
    const touched = months('2026-07-31', '2025-08-01');
    expect(touched).toHaveLength(12);
    expect(touched.map(({ partial }) => partial).filter(Boolean)).toEqual([]);
  });

  it('starts at the first month with a merged pull request, and has none without one', () => {
    expect(months('2026-12-27', '2026-05-19').map(({ month }) => month)).toEqual([
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    expect(months('2026-12-27')).toEqual([]);
  });
});

describe('windowStart', () => {
  it.each([
    ['2026-12-27', '2025-12-28'],
    ['2028-02-29', '2027-03-01'],
    ['2029-02-28', '2028-02-29'],
    ['2027-02-28', '2026-03-01'],
    ['2028-03-01', '2027-03-02'],
    ['2029-03-01', '2028-03-02'],
    ['2027-01-01', '2026-01-02'],
    ['2026-12-31', '2026-01-01'],
    ['2027-01-31', '2026-02-01'],
    ['2027-04-30', '2026-05-01'],
    ['2026-08-31', '2025-09-01'],
  ])('starts the year ending %s the day after that date a year before, on %s', (until, start) => {
    expect(windowStart(until)).toBe(start);
  });
});

describe('latestMerged', () => {
  it('returns the newest merged records first and no open one', () => {
    expect(latestMerged(parseCitySnapshot(file), 2).map((pull) => pull.number)).toEqual([4, 3]);
  });

  it('returns nothing for zero', () => {
    expect(latestMerged(parseCitySnapshot(file), 0)).toEqual([]);
  });
});
