import { describe, expect, it } from 'vitest';
import { isCodePath, isImportOnlyChange, revertMoves } from '../lib/import-normalize';

const FILE = 'lib/server/a.ts';
const lines = (...rows: string[]): string => `${rows.join('\n')}\n`;

describe('isImportOnlyChange', () => {
  it('treats a file with identical text as unchanged', () => {
    const text = lines("import { a } from './a';", 'export const x = a;');
    expect(isImportOnlyChange(text, text, { fileName: FILE })).toBe(true);
  });

  it('accepts an import that Biome re-wrapped after its path grew longer', () => {
    const before = lines(
      "import { alpha, beta, gamma } from '../a';",
      'export const x = alpha + beta + gamma;',
    );
    const after = lines(
      'import {',
      '  alpha,',
      '  beta,',
      '  gamma,',
      "} from '../../shared/kernel/a';",
      'export const x = alpha + beta + gamma;',
    );
    expect(isImportOnlyChange(before, after, { fileName: FILE })).toBe(true);
  });

  it('accepts reordered imports and reordered named specifiers', () => {
    const before = lines(
      "import { b, a } from './ab';",
      "import { c } from './c';",
      'export const x = a + b + c;',
    );
    const after = lines(
      "import { c } from './c';",
      "import { a, b } from './ab';",
      'export const x = a + b + c;',
    );
    expect(isImportOnlyChange(before, after, { fileName: FILE })).toBe(true);
  });

  it('accepts a changed module specifier', () => {
    const before = lines("import { a } from './a';", 'export const x = a;');
    const after = lines("import { a } from '../kernel/a';", 'export const x = a;');
    expect(isImportOnlyChange(before, after, { fileName: FILE })).toBe(true);
  });

  it('accepts a repointed relative module path in a mock call and a re-export', () => {
    const before = lines("vi.mock('../a', () => ({ a: 1 }));", "export { b } from './b';");
    const after = lines("vi.mock('../server/a', () => ({ a: 1 }));", "export { b } from '../b';");
    expect(isImportOnlyChange(before, after, { fileName: FILE })).toBe(true);
  });

  it('accepts a call that Biome re-wrapped with a trailing comma', () => {
    const before = lines("vi.mock('../a', () => ({ a: 1 }));");
    const after = lines('vi.mock(', "  '../server/a',", '  () => ({ a: 1 }),', ');');
    expect(isImportOnlyChange(before, after, { fileName: FILE })).toBe(true);
  });

  it('accepts a tsx file', () => {
    const before = lines("import { A } from './A';", 'export const view = <A prop="x" />;');
    const after = lines("import { A } from '../ui/A';", 'export const view = <A prop="x" />;');
    expect(isImportOnlyChange(before, after, { fileName: 'ui/view.tsx' })).toBe(true);
  });

  it('rejects one changed non-import line', () => {
    const before = lines("import { a } from './a';", 'export const x = a;');
    const after = lines("import { a } from '../kernel/a';", 'export const x = a + 1;');
    expect(isImportOnlyChange(before, after, { fileName: FILE })).toBe(false);
  });

  it('rejects an import that gained a binding', () => {
    const before = lines("import { a } from './a';", 'export const x = a;');
    const after = lines("import { a, b } from './a';", 'export const x = a;');
    expect(isImportOnlyChange(before, after, { fileName: FILE })).toBe(false);
  });

  it('rejects an import that became type-only', () => {
    const before = lines("import { a } from './a';", 'export const x = a;');
    const after = lines("import type { a } from './a';", 'export const x = a;');
    expect(isImportOnlyChange(before, after, { fileName: FILE })).toBe(false);
  });

  it('rejects an added or removed import statement', () => {
    const before = lines("import { a } from './a';", 'export const x = a;');
    const after = lines(
      "import { a } from './a';",
      "import './side-effect';",
      'export const x = a;',
    );
    expect(isImportOnlyChange(before, after, { fileName: FILE })).toBe(false);
  });

  it('rejects a change inside a string, even one that only moves whitespace', () => {
    const before = lines("export const message = 'hello world';");
    const after = lines("export const message = 'helloworld';");
    expect(isImportOnlyChange(before, after, { fileName: FILE })).toBe(false);
  });

  it('rejects a changed comment, so a lint directive cannot slip through', () => {
    const before = lines('// biome-ignore lint/style/noVar: legacy', 'var x = 1;');
    const after = lines('var x = 1;');
    expect(isImportOnlyChange(before, after, { fileName: FILE })).toBe(false);
  });

  it('rejects an array that lost a hole, which a trailing comma rule must not hide', () => {
    expect(isImportOnlyChange('export const x = [1, , ];\n', 'export const x = [1, ];\n')).toBe(
      false,
    );
  });

  it('accepts a body path that the moves explain and rejects one they do not', () => {
    const moves = [['lib/rate-limit.ts', 'lib/rate-limit/rate-limit.ts']] as const;
    const before = lines("export const WATCHED = 'lib/rate-limit.ts';");
    const mapped = lines("export const WATCHED = 'lib/rate-limit/rate-limit.ts';");
    const other = lines("export const WATCHED = 'lib/elsewhere/rate-limit.ts';");
    expect(isImportOnlyChange(before, mapped, { fileName: FILE, moves })).toBe(true);
    expect(isImportOnlyChange(before, other, { fileName: FILE, moves })).toBe(false);
    expect(isImportOnlyChange(before, mapped, { fileName: FILE })).toBe(false);
  });
});

describe('revertMoves', () => {
  const moves = [
    ['lib/cn.ts', 'lib/class-names/cn.ts'],
    ['lib/log.ts', 'lib/log/log.ts'],
  ] as const;

  it('maps a new path, its extensionless form and its alias form back to the old one', () => {
    expect(revertMoves('lib/class-names/cn.ts', moves)).toBe('lib/cn.ts');
    expect(revertMoves("from '@/lib/class-names/cn'", moves)).toBe("from '@/lib/cn'");
    expect(revertMoves('in lib/log/log.ts now', moves)).toBe('in lib/log.ts now');
  });

  it('maps a path spelled with escaped slashes inside a regular expression', () => {
    expect(revertMoves(String.raw`/'@\/lib\/class-names\/cn'/`, moves)).toBe(
      String.raw`/'@\/lib\/cn'/`,
    );
  });

  it('leaves a longer path that only starts with a moved one alone', () => {
    expect(revertMoves('lib/class-names/cn.tsx', moves)).toBe('lib/class-names/cn.tsx');
    expect(revertMoves('lib/class-names/cn-extra', moves)).toBe('lib/class-names/cn-extra');
  });
});

describe('isCodePath', () => {
  it('is true for script and module sources and false for data and docs', () => {
    expect(isCodePath('lib/a.ts')).toBe(true);
    expect(isCodePath('ui/a.tsx')).toBe(true);
    expect(isCodePath('stryker.config.mjs')).toBe(true);
    expect(isCodePath('biome.json')).toBe(false);
    expect(isCodePath('docs/a.md')).toBe(false);
  });
});
