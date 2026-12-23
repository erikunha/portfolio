import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { describe, expect, it } from 'vitest';
import biome from '@/biome.json';
import { isHighRisk } from '@/scripts/ci/high-risk-paths';
import { inMutateSet } from '@/scripts/gates/check-mutation-changed';
import { scanRoot } from '@/scripts/gates/check-test-integrity';
import { trackedFiles } from '@/scripts/lib/git';
import { SCAN_PATHS } from '@/scripts/lib/semgrep';
import strykerConfig, { CONSTANT_ONLY_MODULES } from '@/stryker.config.mjs';
import vitestConfig from '@/vitest.config';

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;
const TYPE_DECLARATION = /\.d\.ts$/;
const TEST_SOURCE = /(^|\/)(__tests__|tests)\/|\.(test|spec|e2e)\./;
const BARREL = /\/index\.ts$/;
const LAYERED_FEATURE_FILE = /^features\/.+\/(server|model|wire)\//;
const TEST_SUFFIX = /\.test\.ts$/;
const CONTRACT_SUITE = /\.contract\.ts$/;
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const sources = trackedFiles().filter(
  (file) => SCRIPT_FILE.test(file) && !TYPE_DECLARATION.test(file) && !TEST_SOURCE.test(file),
);
const roots = [
  ...new Set(sources.filter((file) => file.includes('/')).map((file) => file.split('/')[0] ?? '')),
].sort();

interface Override {
  includes: string[];
  linter?: {
    rules?: {
      style?: {
        noProcessEnv?: string;
        noRestrictedImports?: { options?: { patterns?: { group: string[] }[] } };
      };
    };
  };
}

const overrides = biome.overrides as unknown as Override[];
const envOverrides = overrides.filter((entry) => entry.linter?.rules?.style?.noProcessEnv);
const layerOverrides = overrides.filter((entry) =>
  entry.linter?.rules?.style?.noRestrictedImports?.options?.patterns?.some((pattern) =>
    pattern.group.includes('@/components/**'),
  ),
);

const semgrepScans = (file: string) =>
  SCAN_PATHS.some((path) => file === path || file.startsWith(`${path}/`));
const coverageCounts = (file: string) => {
  const { include = [], exclude = [] } = (vitestConfig.test?.coverage ?? {}) as {
    include?: string[];
    exclude?: string[];
  };
  const hits = (pattern: string) => matchesGlob(file, pattern);
  return include.some(hits) && !exclude.some(hits);
};
const mutates = (file: string) => inMutateSet(file, strykerConfig.mutate);
const lintsEnv = (file: string) => envOverrides.some((entry) => inMutateSet(file, entry.includes));
const lintsLayers = (file: string) =>
  layerOverrides.some((entry) => inMutateSet(file, entry.includes));

function rootsTheSourceTextGateTargets(): string[] {
  const directory = mkdtempSync(join(tmpdir(), 'source-roots-'));
  try {
    for (const root of roots) {
      const probe = [
        "import { readFileSync } from 'node:fs';",
        "import { expect, it } from 'vitest';",
        "it('reads', () => {",
        `  expect(readFileSync('${root}/module.ts', 'utf8')).toBe('');`,
        '});',
      ].join('\n');
      writeFileSync(join(directory, `${root}.test.ts`), probe);
    }
    return scanRoot(directory)
      .violations.filter((violation) => violation.kind === 'source-grep')
      .map((violation) => violation.file.replace(TEST_SUFFIX, ''));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const targetedRoots = new Set(rootsTheSourceTextGateTargets());
const anyFileOf = (scans: (file: string) => boolean) => (root: string) =>
  sources.some((file) => file.startsWith(`${root}/`) && scans(file));

const COPY_ONLY = 'authored copy and data, not scanned before the move';
const NEVER_MUTATED = 'no module here was in the mutate set before the move';
const NEVER_ENV_LINTED = 'noProcessEnv did not apply here before the move';
const UI_OR_TOOLING = 'UI or tooling, which the lib import direction never bound';
const NEVER_LABELLED = 'no file here carried the label before the move';

interface Check {
  name: string;
  scansRoot: (root: string) => boolean;
  notScanned: Record<string, string>;
}

const CHECKS: readonly Check[] = [
  {
    name: 'the Semgrep scan',
    scansRoot: anyFileOf(semgrepScans),
    notScanned: { content: COPY_ONLY, 'design-system': 'not scanned before the move' },
  },
  {
    name: 'unit coverage',
    scansRoot: anyFileOf(coverageCounts),
    notScanned: { content: COPY_ONLY, scripts: 'gate scripts were never in the coverage set' },
  },
  {
    name: 'the source-text test gate',
    scansRoot: (root) => targetedRoots.has(root),
    notScanned: {
      content: COPY_ONLY,
      'design-system': 'only its components folder matches, as before the move',
    },
  },
  {
    name: 'Stryker',
    scansRoot: anyFileOf(mutates),
    notScanned: {
      components: NEVER_MUTATED,
      content: NEVER_MUTATED,
      'design-system': NEVER_MUTATED,
      scripts: NEVER_MUTATED,
    },
  },
  {
    name: 'the Biome noProcessEnv override',
    scansRoot: anyFileOf(lintsEnv),
    notScanned: {
      components: NEVER_ENV_LINTED,
      content: NEVER_ENV_LINTED,
      'design-system': NEVER_ENV_LINTED,
      scripts: NEVER_ENV_LINTED,
    },
  },
  {
    name: 'the Biome lib import direction override',
    scansRoot: anyFileOf(lintsLayers),
    notScanned: {
      app: UI_OR_TOOLING,
      components: UI_OR_TOOLING,
      content: 'content has a stricter override of its own',
      'design-system': 'design-system has a stricter override of its own',
      scripts: UI_OR_TOOLING,
    },
  },
  {
    name: 'the high-risk label',
    scansRoot: anyFileOf((file) => isHighRisk([file])),
    notScanned: {
      components: NEVER_LABELLED,
      content: NEVER_LABELLED,
      'design-system': NEVER_LABELLED,
      scripts: NEVER_LABELLED,
    },
  },
];

describe.each(CHECKS)('$name', ({ scansRoot, notScanned }) => {
  it.each(roots)('scans the tracked root %s or lists why not', (root) => {
    expect(scansRoot(root) || Boolean(notScanned[root])).toBe(true);
  });

  it('lists a reason only for a tracked root it does not scan', () => {
    const stale = Object.keys(notScanned).filter(
      (root) => !roots.includes(root) || scansRoot(root),
    );
    expect(stale).toEqual([]);
  });
});

describe('server, model and wire folders at any depth under features', () => {
  const layered = sources.filter(
    (file) => LAYERED_FEATURE_FILE.test(file) && !BARREL.test(file) && !CONTRACT_SUITE.test(file),
  );

  it('are mutated, apart from the constant-only modules', () => {
    const missed = layered.filter(
      (file) => !CONSTANT_ONLY_MODULES.includes(file) && !mutates(file),
    );
    expect(missed).toEqual([]);
  });

  it('keep both Biome overrides', () => {
    expect(layered.filter((file) => !lintsEnv(file))).toEqual([]);
    expect(layered.filter((file) => !lintsLayers(file))).toEqual([]);
  });
});

describe('logic that moved from lib into a feature ui folder', () => {
  it.each([
    'features/ask/ui/conversation.client.ts',
    'features/ask/ui/forget-request.client.ts',
    'features/home/hero/ui/HeroBootAnimation/boot-animation.ts',
    'features/measured/ui/collect.client.ts',
    'features/measured/ui/report.client.ts',
    'features/motion/ui/CRTOverlay/crt-effect-stepper.ts',
    'features/motion/ui/CRTOverlay/frame-governor.ts',
  ])('keeps the mutation run and both Biome overrides on %s', (file) => {
    expect(sources).toContain(file);
    expect({
      mutated: mutates(file),
      envLinted: lintsEnv(file),
      layerLinted: lintsLayers(file),
    }).toEqual({ mutated: true, envLinted: true, layerLinted: true });
  });
});

describe('files that moved out of lib/ask', () => {
  it.each([
    'features/ask/ui/conversation.client.ts',
    'features/ask/ui/forget-request.client.ts',
    'lib/format/ask-fact-format.ts',
    'lib/format/education-format.ts',
    'lib/format/employment-format.ts',
  ])('keep the high-risk label on %s', (file) => {
    expect(sources).toContain(file);
    expect(isHighRisk([file])).toBe(true);
  });
});

describe('API route tests that read no environment', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('stay under noProcessEnv', () => {
    const colocated = trackedFiles(['app/api']).filter((file) => TEST_SUFFIX.test(file));
    const envFree = colocated.filter((file) => !readFileSync(file, 'utf8').includes('process.env'));
    expect(envFree.length).toBeGreaterThan(0);
    expect(envFree.filter((file) => !lintsEnv(file))).toEqual([]);
  });
});
