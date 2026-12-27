import { describe, expect, it } from 'vitest';
import { numberRows, ZERO } from './number-rows';

describe.each([
  { narrow: false, cols: 15, rows: 19 },
  { narrow: true, cols: 11, rows: 15 },
])('number rows, narrow $narrow', ({ narrow, cols, rows }) => {
  it('draws each glyph on one grid, two blank columns apart', () => {
    const lines = numberRows([ZERO, ZERO, ZERO], narrow).split('\n');

    expect(lines).toHaveLength(rows);
    expect(new Set(lines.map((line) => line.length))).toEqual(new Set([cols * 3 + 4]));
    expect(lines.join('')).toMatch(/^[\d ]+$/);
    expect(lines[0]).toMatch(/^ +\d+ +\d+ +\d+ +$/);
    expect(lines[Math.floor(rows / 2)]).toMatch(/^\d+ +\d+ {2}\d+ +\d+ {2}\d+ +\d+$/);
  });
});
