import { describe, expect, it, vi } from 'vitest';
import { formatDayCounts, readDayCounts, weekDays } from '@/features/measured/wire/day-counts';
import { isoWeek } from '@/lib/time/time';

describe('weekDays', () => {
  it.each([
    ['2026-W50', '2026-12-07', '2026-12-13'],
    ['2026-W01', '2025-12-29', '2026-01-04'],
    ['2020-W53', '2020-12-28', '2021-01-03'],
  ])('lists the seven UTC days of %s from Monday to Sunday', (week, monday, sunday) => {
    const days = weekDays(week);

    expect(days).toHaveLength(7);
    expect(days[0]).toBe(monday);
    expect(days[6]).toBe(sunday);
    for (const day of days) expect(isoWeek(new Date(`${day}T12:00:00Z`))).toBe(week);
  });
});

describe('weekDays on input that is not an ISO week', () => {
  it.each(['12026-W50', '2026-W500', '2026-W5', '2026-50', 'last'])(
    'refuses %s and names it',
    (week) => {
      expect(() => weekDays(week)).toThrow(week);
    },
  );
});

describe('readDayCounts', () => {
  it('reads kept and excluded per day, zero where a day or a field has no count', async () => {
    const stored: Record<string, Record<string, unknown>> = {
      'vitals:day:2026-12-07': { kept: 12, excluded: 3 },
      'vitals:day:2026-12-08': { excluded: '5' },
    };
    const hgetall = vi.fn(async (key: string) => stored[key] ?? null);

    const counts = await readDayCounts({ hgetall }, '2026-W50');

    expect(hgetall).toHaveBeenCalledTimes(7);
    expect(counts[0]).toEqual({ day: '2026-12-07', kept: 12, excluded: 3 });
    expect(counts[1]).toEqual({ day: '2026-12-08', kept: 0, excluded: 5 });
    expect(counts[6]).toEqual({ day: '2026-12-13', kept: 0, excluded: 0 });
  });
});

describe('formatDayCounts', () => {
  it('prints one line per day with the kept and excluded loads', () => {
    const text = formatDayCounts([
      { day: '2026-12-07', kept: 12, excluded: 3 },
      { day: '2026-12-08', kept: 0, excluded: 5 },
    ]);

    expect(text.split('\n')).toEqual([
      'loads per day (kept, excluded as automated)',
      '2026-12-07  kept 12  excluded 3',
      '2026-12-08  kept 0  excluded 5',
    ]);
  });
});
