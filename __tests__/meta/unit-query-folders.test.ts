import { expect, it } from 'vitest';
import { unitQueryCountsByFolder } from '@/scripts/gates/unit-suite-counts';
import limits from './unit-query-folders.json';

type Counts = ReturnType<typeof unitQueryCountsByFolder>;

function increases(current: Counts, baseline: Counts) {
  return Object.entries(current).flatMap(([folder, counts]) =>
    Object.entries(counts).flatMap(([key, count]) => {
      const limit = baseline[folder]?.[key as keyof typeof counts] ?? 0;
      return count > limit ? [{ folder, key, count, limit }] : [];
    }),
  );
}

it('keeps query limits independent across folders', () => {
  const counts = (n: number) => ({
    'unit/query-lines': n,
    'unit/test-id-lines': 0,
    'unit/class-assertion-lines': 0,
  });
  expect(increases({ a: counts(1), b: counts(1) }, { a: counts(2) })).toEqual([
    { folder: 'b', key: 'unit/query-lines', count: 1, limit: 0 },
  ]);
});

it('keeps each folder within its query limits', () => {
  expect(increases(unitQueryCountsByFolder(process.cwd()), limits)).toEqual([]);
});
