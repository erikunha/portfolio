import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const ROOT = process.cwd();
const BIOME_BIN = join(ROOT, 'node_modules', '.bin', 'biome');
const FIXTURES = join(ROOT, '__tests__', 'fixtures', 'layer-direction');
const RULE = 'lint/style/noRestrictedImports';
const DIAGNOSTIC_HEADER = /^(\S+\.ts):\d+:\d+ (\S+)/;
const INLINE_FILES: Record<string, string> = {
  'content/allowed.ts':
    "import { z } from 'zod';\nimport '@/content/hero';\nexport const schema = z.string();\n",
  'design-system/allowed.ts': "import '@/lib/class-names/cn';\nimport 'react';\n",
  'lib/rate-limit/rate-limit.ts': "import '@/lib/redis/redis';\n",
};
const JOIN_CLASS_NAMES_ALLOWED: Record<string, string> = {
  'design-system/joiner.ts': "import '@/lib/class-names/join-class-names';\n",
};
const RATE_LIMIT_FORBIDDEN: Record<string, string> = {
  'lib/rate-limit/rate-limit.ts': "import '@/features/ask/server/budget';\n",
};
const RATE_LIMIT_FORBIDDEN_EVAL: Record<string, string> = {
  'lib/rate-limit/rate-limit.ts': "import '@/evals/ask/runner';\n",
};

function lintTree(extra: Record<string, string>): Map<string, string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'layer-direction-'));
  try {
    const config = JSON.parse(readFileSync(join(ROOT, 'biome.json'), 'utf8'));
    config.vcs = { enabled: false };
    delete config.plugins;
    writeFileSync(join(dir, 'biome.json'), JSON.stringify(config));
    cpSync(FIXTURES, dir, { recursive: true });
    for (const [rel, body] of Object.entries(extra)) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      writeFileSync(join(dir, rel), body);
    }
    const run = spawnSync(BIOME_BIN, ['lint', '--colors=off', '--max-diagnostics=200', '.'], {
      cwd: dir,
      encoding: 'utf8',
    });
    const reported = new Map<string, string[]>();
    for (const line of `${run.stdout}\n${run.stderr}`.split('\n')) {
      const match = DIAGNOSTIC_HEADER.exec(line);
      const [, file, rule] = match ?? [];
      if (!file || !rule) continue;
      reported.set(file, [...(reported.get(file) ?? []), rule]);
    }
    return reported;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('import direction rules in biome.json', () => {
  let base: Map<string, string[]>;
  let rateLimitBudget: Map<string, string[]>;
  let rateLimitEval: Map<string, string[]>;

  beforeAll(() => {
    base = lintTree(INLINE_FILES);
    rateLimitBudget = lintTree(RATE_LIMIT_FORBIDDEN);
    rateLimitEval = lintTree(RATE_LIMIT_FORBIDDEN_EVAL);
  });

  it.each([
    'lib/forbidden-app.ts',
    'lib/forbidden-components.ts',
    'content/forbidden-lib.ts',
    'design-system/forbidden-lib.ts',
  ])('reports %s', (file) => {
    expect(base.get(file)).toContain(RULE);
  });

  it(
    'accepts design-system importing the string-only class joiner',
    () => {
      expect(lintTree(JOIN_CLASS_NAMES_ALLOWED).get('design-system/joiner.ts') ?? []).not.toContain(
        RULE,
      );
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it('reports lib/rate-limit/rate-limit.ts importing from features/ask', () => {
    expect(rateLimitBudget.get('lib/rate-limit/rate-limit.ts')).toContain(RULE);
  });

  it('reports lib/rate-limit/rate-limit.ts importing from evals', () => {
    expect(rateLimitEval.get('lib/rate-limit/rate-limit.ts')).toContain(RULE);
  });

  it.each([
    'lib/allowed.ts',
    'content/allowed.ts',
    'design-system/allowed.ts',
    'lib/rate-limit/rate-limit.ts',
  ])('accepts the allowed imports in %s', (file) => {
    expect(base.get(file) ?? []).not.toContain(RULE);
  });
});

const OUTSIDE_DESIGN_SYSTEM = [
  'app',
  'components',
  'content',
  'evals',
  'features',
  'lib',
  'scripts',
  'mdx-components.tsx',
];
const SOURCE_FILE = /(?<!\.(?:test|e2e))\.(?:ts|tsx|mdx)$/;
const IMPORTED_PATH = /(?:^(?:import|export)\b[^'"]*?|\bimport\(\s*)['"]([^'"]+)['"]/gm;
const DESIGN_SYSTEM_DOOR = /^(?:index|components\/[^/]+(?:\/index)?)?$/;

function importsPastTheDoor(file: string, source: string): string[] {
  return [...source.matchAll(IMPORTED_PATH)].flatMap(([, specifier = '']) => {
    const fromRoot = specifier.startsWith('@/');
    if (!fromRoot && !specifier.startsWith('.')) return [];
    const target = fromRoot
      ? join(ROOT, specifier.slice(2))
      : resolve(ROOT, dirname(file), specifier);
    const inside = relative(join(ROOT, 'design-system'), target).split(sep).join('/');
    if (inside.startsWith('..') || DESIGN_SYSTEM_DOOR.test(inside)) return [];
    return [`${file}: ${specifier}`];
  });
}

function sourceFiles(entry: string): string[] {
  if (SOURCE_FILE.test(entry)) return [entry];
  return readdirSync(join(ROOT, entry), { recursive: true, encoding: 'utf8' })
    .filter((file) => SOURCE_FILE.test(file))
    .map((file) => join(entry, file));
}

describe('how code outside design-system imports it, MDX pages included', () => {
  it('goes through the barrel or a component folder index', () => {
    const files = OUTSIDE_DESIGN_SYSTEM.flatMap(sourceFiles);
    expect(files.some((file) => file.endsWith('.mdx'))).toBe(true);

    const violations = files.flatMap((file) =>
      importsPastTheDoor(file, readFileSync(join(ROOT, file), 'utf8')),
    );

    expect(violations).toEqual([]);
  });

  it.each([
    "import { Field } from '@/design-system/components/Field/Field';",
    "import {\n  Field,\n} from '../../design-system/components/Field/Field';",
    "const load = () => import('@/design-system/components/Field/Field');",
  ])('reports %s', (source) => {
    expect(importsPastTheDoor('app/page/page.mdx', source)).toHaveLength(1);
  });

  it.each([
    "import { Badge } from '@/design-system';",
    "import { Field } from '@/design-system/components/Field';",
    "import { dsPageMetadata } from '../_lib/page-metadata';",
    '<CmdLine command="import { Field } from \'@/design-system/components/Field/Field\'" />',
  ])('accepts %s', (source) => {
    expect(importsPastTheDoor('app/page/page.mdx', source)).toEqual([]);
  });
});
