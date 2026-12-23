import { describe, expect, it } from 'vitest';
import { renderFirstLoadJs } from '../baseline/first-load';

describe('renderFirstLoadJs', () => {
  const rows = [
    { route: '/cv', chunks: 9, uncompressedBytes: 400_000, gzipBytes: 130_000 },
    { route: '/', chunks: 11, uncompressedBytes: 544_084, gzipBytes: 160_500 },
  ];

  it('writes one tab separated line per route, sorted by route', () => {
    expect(renderFirstLoadJs(rows, { chunks: 40, gzipBytes: 210_000 })).toBe(
      '/\t11\t544084\t160500\n/cv\t9\t400000\t130000\n[all client chunks]\t40\t-\t210000\n',
    );
  });

  it('shows a one byte change on a route as a changed line', () => {
    const moved = rows.map((row) =>
      row.route === '/' ? { ...row, gzipBytes: row.gzipBytes + 1 } : row,
    );
    expect(renderFirstLoadJs(moved, { chunks: 40, gzipBytes: 210_000 })).not.toBe(
      renderFirstLoadJs(rows, { chunks: 40, gzipBytes: 210_000 }),
    );
  });

  it('still writes the global line when no route is listed', () => {
    expect(renderFirstLoadJs([], { chunks: 0, gzipBytes: 0 })).toBe(
      '[all client chunks]\t0\t-\t0\n',
    );
  });
});
