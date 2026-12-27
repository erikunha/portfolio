import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitText } from './git.ts';
import { importClosure } from './import-closure.ts';

type InputGroup = 'lighthouse' | 'inp' | 'axe' | 'components';

export interface Leg {
  key: string;
  jobKey: string;
  job: string;
  step: string;
  group: InputGroup;
}

const SHARDS = ['1/2', '2/2'] as const;
const COMPONENT_PROJECTS = [
  'chromium-components',
  'chromium-mobile-components',
  'webkit-desktop-components',
  'webkit-mobile-components',
] as const;

const lighthouseLegs = (profile: 'desktop' | 'mobile'): Leg[] =>
  SHARDS.map((shard) => ({
    key: `lighthouse-${profile}-${shard}`,
    jobKey: `${profile}-${shard}`,
    job: `performance-${profile} (${shard})`,
    step: `Lighthouse CI (${profile})`,
    group: 'lighthouse',
  }));

export const LEGS: readonly Leg[] = [
  ...lighthouseLegs('desktop'),
  ...lighthouseLegs('mobile'),
  {
    key: 'axe',
    jobKey: 'mobile-1/2',
    job: 'performance-mobile (1/2)',
    step: 'axe-core a11y scan',
    group: 'axe',
  },
  {
    key: 'inp',
    jobKey: 'mobile-2/2',
    job: 'performance-mobile (2/2)',
    step: 'Lab INP guard (interactions on the production build, mobile CPU profile)',
    group: 'inp',
  },
  ...COMPONENT_PROJECTS.map(
    (project): Leg => ({
      key: project,
      jobKey: project,
      job: `e2e-functional (${project})`,
      step: 'Run functional e2e (co-located component specs)',
      group: 'components',
    }),
  ),
];

const PROTECTED_PATHS = ['.github/', 'scripts/ci/', 'scripts/lib/'];
const PAGE_TEST_SOURCE = /^tests\/e2e\/.*\.ts$/;
const ALWAYS_INPUT = /^tests\/e2e\/(?:fixtures\/|_helpers\/stall-recovery-reporter\.ts$)/;
const UNREAD = [/^docs\/.*\.md$/, /^__tests__\//, /^scripts\/__tests__\//];
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;
const UNIT_TEST = /\.test\.tsx?$/;
const PAGE_SPEC = /\.spec\.ts$/;
const BROWSER_SPEC = /\.(?:spec|e2e)\.ts$/;
const TEST_CODE = /^tests\/|\.e2e\.ts$/;
const COMPUTED_IMPORT = /\b(?:import|require)\s*\(\s*(?:[^\s'"`)]|`[^`]*\$\{)/;
const FILE_READER = /['"](?:node:)?(?:fs|child_process)(?:\/promises)?['"]/;
const NUL = '\0';

const GROUP_ROOTS: Record<InputGroup, RegExp | null> = {
  lighthouse: null,
  inp: /^tests\/inp\//,
  axe: /^tests\/a11y\//,
  components: /\.e2e\.ts$/,
};

const isInputByPath = (file: string): boolean =>
  ALWAYS_INPUT.test(file) ||
  (!PAGE_TEST_SOURCE.test(file) && !UNREAD.some((pattern) => pattern.test(file)));

const nulList = (text: string): string[] => text.split(NUL).filter((entry) => entry !== '');

export function changedFiles(from: string, to: string, root: string): string[] {
  const args = ['diff', '--name-only', '--no-renames', '-z', from, to];
  return nulList(gitText(args, { cwd: root, trim: false }));
}

export const protectedChanges = (files: readonly string[]): string[] =>
  files.filter((file) => PROTECTED_PATHS.some((path) => file.startsWith(path)));

export function readOnce<Key, Value>(read: (key: Key) => Value): (key: Key) => Value {
  const known = new Map<Key, Value>();
  return (key) => {
    if (!known.has(key)) known.set(key, read(key));
    return known.get(key) as Value;
  };
}

export type PageReach = { everything: string } | { specs: string[] };

export interface Checkout {
  differing: (group: InputGroup, oldTree: string) => string | null;
  pageSpecs: readonly string[];
  pageReach: (oldTree: string) => PageReach;
}

interface Sources {
  root: string;
  tracked: ReadonlySet<string>;
  opaque: string | undefined;
  everySpec: ReadonlySet<string>;
  pageSpecs: readonly string[];
  shipped: () => ReadonlySet<string>;
  changedSince: (oldTree: string) => readonly string[];
}

const isUnimportedHelper = (file: string, { everySpec }: Sources): boolean =>
  PAGE_TEST_SOURCE.test(file) && !PAGE_SPEC.test(file) && !everySpec.has(file);

function pageReachOf(sources: Sources): Checkout['pageReach'] {
  const { root, tracked, opaque, pageSpecs, shipped, changedSince } = sources;
  const closureOf = readOnce((spec: string) => importClosure([spec], root));
  const readsFiles = (file: string): boolean =>
    SOURCE_FILE.test(file) && FILE_READER.test(readFileSync(join(root, file), 'utf8'));

  return (oldTree) => {
    const changed = new Set(changedSince(oldTree));
    if (changed.size === 0) return { specs: [] };
    const removed = [...changed].find((file) => !tracked.has(file));
    if (removed !== undefined) return { everything: `${removed} was deleted or renamed` };
    if (opaque !== undefined) return { everything: `${opaque} computes an import` };
    const shippedFiles = shipped();
    const input = [...changed].find(
      (file) => isInputByPath(file) || shippedFiles.has(file) || isUnimportedHelper(file, sources),
    );
    if (input !== undefined) return { everything: `${input} can reach every page spec` };
    return {
      specs: pageSpecs.filter((spec) =>
        closureOf(spec).some((file) => changed.has(file) || readsFiles(file)),
      ),
    };
  };
}

export function inspectCheckout(root: string): Checkout {
  const tracked = new Set(nulList(gitText(['ls-files', '-z'], { cwd: root, trim: false })));
  const sources = [...tracked].filter((file) => SOURCE_FILE.test(file) && !UNIT_TEST.test(file));
  const closureOf = (pattern: RegExp): string[] =>
    importClosure(
      sources.filter((file) => pattern.test(file)),
      root,
    );
  const shipped = importClosure(
    sources.filter((file) => isInputByPath(file) && !BROWSER_SPEC.test(file)),
    root,
  );
  const everySpec = new Set(closureOf(BROWSER_SPEC));
  const opaque = [...everySpec].find(
    (file) => TEST_CODE.test(file) && COMPUTED_IMPORT.test(readFileSync(join(root, file), 'utf8')),
  );

  const inputsOf = readOnce((group: InputGroup): Set<string> => {
    const roots = GROUP_ROOTS[group];
    return new Set(roots === null ? shipped : [...shipped, ...closureOf(roots)]);
  });
  const changedSince = readOnce((oldTree: string) => changedFiles(oldTree, 'HEAD', root));

  const pageSpecs = sources.filter((file) => PAGE_TEST_SOURCE.test(file) && PAGE_SPEC.test(file));
  const shared: Sources = {
    root,
    tracked,
    opaque,
    everySpec,
    pageSpecs,
    shipped: () => inputsOf('lighthouse'),
    changedSince,
  };

  return {
    differing(group, oldTree) {
      const changed = changedSince(oldTree);
      if (changed.length === 0) return null;
      if (opaque !== undefined) return `${opaque} computes an import`;
      const inputs = inputsOf(group);
      const found = changed.find(
        (file) => isInputByPath(file) || inputs.has(file) || isUnimportedHelper(file, shared),
      );
      return found ?? null;
    },
    pageSpecs,
    pageReach: pageReachOf(shared),
  };
}
