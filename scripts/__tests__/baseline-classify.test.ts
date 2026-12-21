import { describe, expect, it } from 'vitest';
import {
  type ChangedFile,
  classifyCommit,
  isReferenceOnlyPatch,
  parseNameStatus,
} from '../baseline/classify';

const rename = (from: string, to: string, similarity: number): ChangedFile => ({
  status: 'R',
  similarity,
  oldPath: from,
  path: to,
});

describe('parseNameStatus', () => {
  it('reads added, deleted, modified and renamed entries with their similarity', () => {
    const text = [
      'A\tlib/new.ts',
      'D\tlib/old.ts',
      'M\tlib/kept.ts',
      'R095\tlib/a.ts\tlib/server/a.ts',
      'R100\tlib/b.ts\tlib/server/b.ts',
    ].join('\n');
    expect(parseNameStatus(text)).toEqual([
      { status: 'A', path: 'lib/new.ts' },
      { status: 'D', path: 'lib/old.ts' },
      { status: 'M', path: 'lib/kept.ts' },
      { status: 'R', similarity: 95, oldPath: 'lib/a.ts', path: 'lib/server/a.ts' },
      { status: 'R', similarity: 100, oldPath: 'lib/b.ts', path: 'lib/server/b.ts' },
    ]);
  });

  it('ignores blank lines and returns nothing for empty input', () => {
    expect(parseNameStatus('')).toEqual([]);
    expect(parseNameStatus('\n\nM\ta.ts\n')).toEqual([{ status: 'M', path: 'a.ts' }]);
  });

  it('rejects a line it cannot read rather than skipping it', () => {
    expect(() => parseNameStatus('Z\tfile')).toThrow(/unrecognised/i);
  });
});

describe('isReferenceOnlyPatch', () => {
  const patch = (...rows: string[]) => rows.join('\n');

  it('accepts a patch that only repoints module specifiers', () => {
    expect(
      isReferenceOnlyPatch(
        patch(
          "-import { a } from '../a';",
          "+import { a } from '../server/a';",
          "-vi.mock('../a', () => ({ a: 1 }));",
          "+vi.mock('../server/a', () => ({ a: 1 }));",
        ),
      ),
    ).toBe(true);
  });

  it('accepts reordered imports because the set of changed lines is the same', () => {
    expect(
      isReferenceOnlyPatch(
        patch(
          "-import { b } from './b';",
          "-import { a } from './a';",
          "+import { a } from './a';",
          "+import { b } from './b';",
        ),
      ),
    ).toBe(true);
  });

  it('rejects a patch that changes anything besides a specifier', () => {
    expect(
      isReferenceOnlyPatch(
        patch("-import { a } from '../a';", "+import { a, b } from '../server/a';"),
      ),
    ).toBe(false);
    expect(isReferenceOnlyPatch(patch('-const x = 1;', '+const x = 2;'))).toBe(false);
  });

  it('rejects a changed string that is not a module path', () => {
    expect(isReferenceOnlyPatch(patch("-const label = 'old';", "+const label = 'new';"))).toBe(
      false,
    );
  });

  it('rejects an added line with no removed counterpart', () => {
    expect(isReferenceOnlyPatch(patch("+import { c } from './c';"))).toBe(false);
  });

  it('ignores the diff headers and context lines', () => {
    expect(
      isReferenceOnlyPatch(
        patch(
          '--- a/x.ts',
          '+++ b/x.ts',
          '@@ -1,2 +1,2 @@',
          " import { z } from 'zod';",
          "-import { a } from '../a';",
          "+import { a } from '../server/a';",
        ),
      ),
    ).toBe(true);
  });

  it('is false for an empty patch, so a file with no readable diff is never trusted', () => {
    expect(isReferenceOnlyPatch('')).toBe(false);
  });
});

describe('classifyCommit', () => {
  it('is empty when nothing changed', () => {
    expect(classifyCommit([]).kind).toBe('empty');
  });

  it('is move-only when every file is a rename at or above the similarity floor', () => {
    const result = classifyCommit([
      rename('lib/a.ts', 'lib/server/a.ts', 100),
      rename('lib/b.ts', 'lib/server/b.ts', 92),
    ]);
    expect(result.kind).toBe('move-only');
    expect(result.reasons).toEqual([]);
  });

  it('is move-only when the other files only repoint imports', () => {
    const result = classifyCommit([
      rename('lib/a.ts', 'lib/server/a.ts', 100),
      {
        status: 'M',
        path: 'lib/user.ts',
        patch: "-import { a } from './a';\n+import { a } from './server/a';",
      },
    ]);
    expect(result.kind).toBe('move-only');
  });

  it('is a change when no file is renamed', () => {
    const result = classifyCommit([{ status: 'M', path: 'lib/a.ts', patch: '-x\n+y' }]);
    expect(result.kind).toBe('change');
    expect(result.reasons).toEqual(['no rename at or above 90% similarity']);
  });

  it('is mixed when a rename comes with a behavioural edit, and names the file', () => {
    const result = classifyCommit([
      rename('lib/a.ts', 'lib/server/a.ts', 100),
      { status: 'M', path: 'lib/user.ts', patch: '-const x = 1;\n+const x = 2;' },
    ]);
    expect(result.kind).toBe('mixed');
    expect(result.reasons).toEqual(['lib/user.ts: modified beyond import paths']);
  });

  it('is mixed when a modified file has no patch to inspect', () => {
    const result = classifyCommit([rename('a.ts', 'b.ts', 100), { status: 'M', path: 'c.ts' }]);
    expect(result.kind).toBe('mixed');
  });

  it('treats a rename below the floor as a rewrite, and a lower floor as a move', () => {
    const files = [
      rename('lib/a.ts', 'lib/server/a.ts', 100),
      rename('lib/b.ts', 'lib/server/b.ts', 60),
    ];
    const strict = classifyCommit(files);
    expect(strict.kind).toBe('mixed');
    expect(strict.reasons).toEqual(['lib/server/b.ts: renamed at 60% similarity, below 90%']);
    expect(classifyCommit(files, { minSimilarity: 50 }).kind).toBe('move-only');
  });

  it('puts the similarity floor itself on the move side and one point under it on the other', () => {
    expect(classifyCommit([rename('a.ts', 'b.ts', 90)]).kind).toBe('move-only');
    expect(classifyCommit([rename('a.ts', 'b.ts', 89)]).kind).toBe('change');
    const withMove = [rename('a.ts', 'b.ts', 100), rename('c.ts', 'd.ts', 89)];
    expect(classifyCommit(withMove).kind).toBe('mixed');
    expect(classifyCommit(withMove, { minSimilarity: 89 }).kind).toBe('move-only');
  });

  it('is mixed when a file is added or deleted next to a rename', () => {
    const result = classifyCommit([
      rename('a.ts', 'b.ts', 100),
      { status: 'A', path: 'new.ts' },
      { status: 'D', path: 'old.ts' },
    ]);
    expect(result.kind).toBe('mixed');
    expect(result.reasons).toEqual(['new.ts: added', 'old.ts: deleted']);
  });

  it('is a change for added and deleted files with no rename', () => {
    expect(classifyCommit([{ status: 'A', path: 'new.ts' }]).kind).toBe('change');
  });

  it('counts the renames it found', () => {
    const result = classifyCommit([rename('a.ts', 'b.ts', 100), rename('c.ts', 'd.ts', 100)]);
    expect(result.renames).toBe(2);
  });

  describe('when the file contents are known', () => {
    const SHORT_IMPORTS =
      "import { alpha, beta } from './kernel/a';\nexport const x = alpha + beta;\n";
    const WRAPPED_IMPORTS =
      "import {\n  alpha,\n  beta,\n} from '../../shared/kernel/deeper/a';\nexport const x = alpha + beta;\n";
    const content = (before: string, after: string) => () => ({ before, after });

    it('is move-only when a rename below the floor only re-wrapped and reordered imports', () => {
      const result = classifyCommit([
        rename('lib/a.ts', 'lib/server/a.ts', 100),
        {
          ...rename('lib/b.ts', 'lib/server/b.ts', 77),
          content: content(
            "import { c } from './c';\nimport { b } from './b';\nexport const y = b + c;\n",
            "import { b } from '../b';\nimport { c } from '../c';\nexport const y = b + c;\n",
          ),
        },
      ]);
      expect(result.kind).toBe('move-only');
      expect(result.renames).toBe(2);
    });

    it('is move-only when every rename is below the floor but import-only', () => {
      const result = classifyCommit([
        {
          ...rename('lib/a.ts', 'lib/server/a.ts', 77),
          content: content(SHORT_IMPORTS, WRAPPED_IMPORTS),
        },
      ]);
      expect(result.kind).toBe('move-only');
      expect(result.renames).toBe(1);
    });

    it('stays mixed when a rename below the floor also changed one non-import line', () => {
      const result = classifyCommit([
        rename('lib/a.ts', 'lib/server/a.ts', 100),
        {
          ...rename('lib/b.ts', 'lib/server/b.ts', 77),
          content: content(SHORT_IMPORTS, WRAPPED_IMPORTS.replace('alpha + beta', 'alpha - beta')),
        },
      ]);
      expect(result.kind).toBe('mixed');
      expect(result.reasons).toEqual(['lib/server/b.ts: renamed at 77% similarity, below 90%']);
    });

    it('accepts a modified file whose imports were re-wrapped, and rejects one with a body edit', () => {
      const rewrapped = {
        status: 'M' as const,
        path: 'lib/user.ts',
        patch:
          '-import { alpha, beta } from "./a";\n+import {\n+  alpha,\n+  beta,\n+} from "./server/a";',
        content: content(SHORT_IMPORTS, WRAPPED_IMPORTS),
      };
      expect(classifyCommit([rename('a.ts', 'b.ts', 100), rewrapped]).kind).toBe('move-only');
      const edited = {
        ...rewrapped,
        content: content(SHORT_IMPORTS, WRAPPED_IMPORTS.replace('+', '-')),
      };
      const result = classifyCommit([rename('a.ts', 'b.ts', 100), edited]);
      expect(result.kind).toBe('mixed');
      expect(result.reasons).toEqual(['lib/user.ts: modified beyond import paths']);
    });

    it('reads a deleted file and an added file with the same body as one move', () => {
      const result = classifyCommit([
        rename('lib/a.ts', 'lib/server/a.ts', 100),
        { status: 'D', path: 'old/index.ts', content: content(SHORT_IMPORTS, '') },
        { status: 'A', path: 'new/index.ts', content: content('', WRAPPED_IMPORTS) },
      ]);
      expect(result.kind).toBe('move-only');
      expect(result.renames).toBe(2);
    });

    it('leaves an added file and a deleted file with different bodies as added and deleted', () => {
      const result = classifyCommit([
        rename('lib/a.ts', 'lib/server/a.ts', 100),
        { status: 'D', path: 'old/index.ts', content: content(SHORT_IMPORTS, '') },
        {
          status: 'A',
          path: 'new/index.ts',
          content: content('', WRAPPED_IMPORTS.replace('alpha + beta', 'alpha * beta')),
        },
      ]);
      expect(result.kind).toBe('mixed');
      expect(result.reasons).toEqual(['old/index.ts: deleted', 'new/index.ts: added']);
    });

    it('explains a moved path inside a data file and rejects any other edit to it', () => {
      const moved = rename('lib/rate-limit.ts', 'lib/rate-limit/rate-limit.ts', 100);
      const config = (after: string) => ({
        status: 'M' as const,
        path: 'dependency-vetting.json',
        patch: '-x\n+y',
        content: content('{"purpose": "limits in lib/rate-limit.ts"}\n', after),
      });
      expect(
        classifyCommit([moved, config('{"purpose": "limits in lib/rate-limit/rate-limit.ts"}\n')])
          .kind,
      ).toBe('move-only');
      const widened = classifyCommit([
        moved,
        config('{"purpose": "limits in lib/rate-limit/rate-limit.ts and features/"}\n'),
      ]);
      expect(widened.kind).toBe('mixed');
      expect(widened.reasons).toEqual(['dependency-vetting.json: modified beyond import paths']);
    });

    it('explains a moved path inside a code file through the commit moves', () => {
      const result = classifyCommit([
        rename('lib/rate-limit.ts', 'lib/rate-limit/rate-limit.ts', 100),
        {
          status: 'M',
          path: 'scripts/high-risk.ts',
          patch: "-  'lib/rate-limit.ts',\n+  'lib/rate-limit/rate-limit.ts',",
          content: content(
            "export const RISK = [\n  'lib/rate-limit.ts',\n];\n",
            "export const RISK = [\n  'lib/rate-limit/rate-limit.ts',\n];\n",
          ),
        },
      ]);
      expect(result.kind).toBe('move-only');
    });

    it('does not let a markdown file decide the verdict', () => {
      const result = classifyCommit([
        rename('lib/a.ts', 'lib/server/a.ts', 100),
        { status: 'M', path: 'docs/guide.md', patch: '-old prose\n+new prose' },
        { status: 'A', path: 'docs/new.md' },
      ]);
      expect(result.kind).toBe('move-only');
    });
  });
});
