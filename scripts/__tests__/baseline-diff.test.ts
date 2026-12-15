import { describe, expect, it } from 'vitest';
import { diffSnapshots, formatDiff, isEmptyDiff } from '../baseline/diff';

const lines = (...rows: string[]): string => `${rows.join('\n')}\n`;

describe('diffSnapshots', () => {
  it('is empty for two equal snapshots', () => {
    const snapshot = { 'a.txt': lines('one', 'two'), 'dir/b.txt': 'x' };
    expect(isEmptyDiff(diffSnapshots(snapshot, { ...snapshot }))).toBe(true);
  });

  it('reports an added file, a removed file and a changed file by path', () => {
    const diff = diffSnapshots(
      { 'kept.txt': 'a', 'gone.txt': 'b', 'edited.txt': lines('x', 'y') },
      { 'kept.txt': 'a', 'new.txt': 'c', 'edited.txt': lines('x', 'z') },
    );
    expect(diff.added).toEqual(['new.txt']);
    expect(diff.removed).toEqual(['gone.txt']);
    expect(diff.changed.map((change) => change.path)).toEqual(['edited.txt']);
    expect(isEmptyDiff(diff)).toBe(false);
  });

  it('lists paths in sorted order whatever the key order', () => {
    const diff = diffSnapshots({}, { 'b.txt': '1', 'a.txt': '2' });
    expect(diff.added).toEqual(['a.txt', 'b.txt']);
  });

  it('shows the removed and the added line of a changed file', () => {
    const diff = diffSnapshots(
      { 'r.txt': lines('keep', 'route /a 10', 'tail') },
      { 'r.txt': lines('keep', 'route /a 12', 'tail') },
    );
    expect(diff.changed[0]?.hunks).toEqual([
      { line: 2, removed: ['route /a 10'], added: ['route /a 12'] },
    ]);
  });

  it('keeps separate hunks apart and numbers each at its base line', () => {
    const diff = diffSnapshots(
      { 'r.txt': lines('a', 'b', 'c', 'd', 'e') },
      { 'r.txt': lines('a', 'B', 'c', 'd', 'E') },
    );
    expect(diff.changed[0]?.hunks).toEqual([
      { line: 2, removed: ['b'], added: ['B'] },
      { line: 5, removed: ['e'], added: ['E'] },
    ]);
  });

  it('treats an inserted line as an addition only', () => {
    const diff = diffSnapshots({ 'r.txt': lines('a', 'c') }, { 'r.txt': lines('a', 'b', 'c') });
    expect(diff.changed[0]?.hunks).toEqual([{ line: 2, removed: [], added: ['b'] }]);
  });

  it('skips a path under an ignored prefix on both sides', () => {
    const diff = diffSnapshots(
      { 'meta.json': 'old', 'a.txt': '1' },
      { 'meta.json': 'new', 'a.txt': '1', 'meta/extra.json': 'x' },
      { ignore: ['meta.json', 'meta'] },
    );
    expect(isEmptyDiff(diff)).toBe(true);
    expect(diff.ignored).toEqual(['meta.json', 'meta/extra.json']);
  });

  it('does not ignore a path that only shares a name prefix with an ignored entry', () => {
    const diff = diffSnapshots(
      { 'metadata.txt': 'a' },
      { 'metadata.txt': 'b' },
      { ignore: ['meta'] },
    );
    expect(diff.changed.map((change) => change.path)).toEqual(['metadata.txt']);
  });

  it('falls back to a whole-block change when the differing region is too large to align', () => {
    const many = (prefix: string) =>
      `${Array.from({ length: 3000 }, (_, i) => `${prefix}${i}`).join('\n')}\n`;
    const diff = diffSnapshots({ 'big.txt': many('a') }, { 'big.txt': many('b') });
    const hunk = diff.changed[0]?.hunks[0];
    expect(hunk?.removed).toHaveLength(3000);
    expect(hunk?.added).toHaveLength(3000);
  });
});

describe('formatDiff', () => {
  it('is empty text for an empty diff', () => {
    expect(formatDiff(diffSnapshots({ a: '1' }, { a: '1' }))).toBe('');
  });

  it('names each file and prefixes removed lines with - and added lines with +', () => {
    const text = formatDiff(
      diffSnapshots(
        { 'r.txt': lines('a', 'old'), 'gone.txt': 'x' },
        { 'r.txt': lines('a', 'new'), 'new.txt': 'y' },
      ),
    );
    expect(text).toContain('removed: gone.txt');
    expect(text).toContain('added: new.txt');
    expect(text).toContain('changed: r.txt');
    expect(text).toContain('@@ line 2');
    expect(text).toContain('- old');
    expect(text).toContain('+ new');
  });

  it('says how many lines it left out past the per-file limit', () => {
    const rows = Array.from({ length: 40 }, (_, i) => `row ${i}`);
    const edited = rows.map((row) => `${row} changed`);
    const text = formatDiff(
      diffSnapshots({ 'r.txt': lines(...rows) }, { 'r.txt': lines(...edited) }),
      {
        maxLinesPerFile: 10,
      },
    );
    expect(text).toContain('... 70 more lines');
    expect(text).not.toContain('row 39 changed');
  });

  it('cuts a line longer than the limit and marks the cut', () => {
    const text = formatDiff(
      diffSnapshots({ 'r.txt': 'short' }, { 'r.txt': 'a much longer line' }),
      {
        maxLineLength: 6,
      },
    );
    expect(text).toContain('+ a much ...');
    expect(text).toContain('- short');
  });
});
