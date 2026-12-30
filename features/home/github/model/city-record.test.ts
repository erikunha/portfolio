import { describe, expect, it } from 'vitest';
import committed from '@/public/city.json';
import { type CityFile, monthsBetween, readCity } from './city-record';
import { parseCitySnapshot } from './city-snapshot';

const file = committed as unknown as CityFile;
const [first] = file.items;

describe('the browser reader of the city data', () => {
  it('preserves additions, including zero', () => {
    const edition = { ...file, additions: 0 };
    expect(readCity(edition).additions).toBe(0);
    expect(readCity({ ...edition, additions: 12 }).additions).toBe(12);
    const legacy: CityFile = { ...file };
    delete legacy.additions;
    expect(readCity(legacy)).not.toHaveProperty('additions');
  });

  it('reads the committed file as the validating parser does', () => {
    expect(readCity(file)).toEqual(parseCitySnapshot(file));
  });

  it('refuses what would fail later, while a frame is being drawn', () => {
    if (!first) throw new Error('the committed file is empty');
    const [number, size, commits, , category, title, open, repo, files] = first;
    const item: CityFile['items'][number] = [
      number,
      size,
      commits,
      'soon',
      category,
      title,
      open,
      repo,
      files,
    ];
    expect(() => readCity({ ...file, items: [item] })).toThrow('unreadable');
    expect(() => readCity({ ...file, until: '' })).toThrow('unreadable');
    expect(() => readCity({ until: file.until } as CityFile)).toThrow(TypeError);
  });

  it.each(['2026-7-9', 'July 9, 2026', '2026-07-09T10:00:00Z', '2026-02-30', '2026-13-01'])(
    'refuses the loose day %s that the month count cannot read',
    (day) => {
      expect(() => readCity({ ...file, until: day })).toThrow('unreadable');
    },
  );
});

describe('the month count', () => {
  it.each([
    ['2026-07-01', '2026-07-31', 0],
    ['2026-07-31', '2026-08-01', 1],
    ['2026-12-31', '2027-01-01', 1],
    ['2026-03-01', '2027-03-31', 12],
    ['2027-03-15', '2026-11-09', -4],
  ])('counts the calendar months from %s to %s', (from, to, months) => {
    expect(monthsBetween(from, to)).toBe(months);
  });
});
