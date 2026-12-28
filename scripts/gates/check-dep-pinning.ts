import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { readPnpmSettings } from '../lib/pnpm-settings';

type DependencyMap = Record<string, unknown>;

interface PackageManifest {
  dependencies?: DependencyMap;
  devDependencies?: DependencyMap;
  optionalDependencies?: DependencyMap;
}

const DEFAULT_MANIFEST_PATH = 'package.json';
const MANIFEST_ARG_INDEX = 2;
const FAILURE_EXIT_CODE = 1;

const BANNED = /^(latest|\*|x|next|canary|beta|alpha)$/i;
const RANGED = /^(\^|~)\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const PRERELEASE_EXACT = /^\d+\.\d+\.\d+-[0-9A-Za-z.-]+$/;
const TILDE = '~';
const LOCAL_SPEC_PREFIXES = ['workspace:', 'file:', 'link:'];
const DEPENDENCY_BLOCKS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;

const TILDE_REQUIRED: ReadonlySet<string> = new Set([
  'next',
  '@next/mdx',
  'react',
  'react-dom',
  'zod',
  'typescript',
  '@biomejs/biome',
  '@playwright/test',
  'playwright',
  'shiki',
  'rehype-pretty-code',
  'web-vitals',
]);

const manifestPath = process.argv[MANIFEST_ARG_INDEX] ?? DEFAULT_MANIFEST_PATH;
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PackageManifest;

function versionProblem(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return `${JSON.stringify(raw)} is not a version written as text`;
  const spec = raw.trim();
  if (PRERELEASE_EXACT.test(spec)) return undefined;
  if (BANNED.test(spec)) return `"${raw}" is unbounded`;
  return RANGED.test(spec) ? undefined : `"${raw}" is not a ^ or ~ range`;
}

function dependencyProblem(name: string, raw: unknown): string | undefined {
  if (typeof raw === 'string') {
    const spec = raw.trim();
    if (LOCAL_SPEC_PREFIXES.some((prefix) => spec.startsWith(prefix))) return undefined;
    if (TILDE_REQUIRED.has(name) && RANGED.test(spec) && !spec.startsWith(TILDE)) {
      return `"${raw}" must be a ~ range (its minors break this repo)`;
    }
  }
  return versionProblem(raw);
}

const violations: string[] = [];
function report(where: string, problem: string | undefined): void {
  if (problem !== undefined) violations.push(`  ${where}: ${problem}`);
}

for (const block of DEPENDENCY_BLOCKS) {
  for (const [name, raw] of Object.entries(manifest[block] ?? {})) {
    report(`${block}.${name}`, dependencyProblem(name, raw));
  }
}

for (const [name, raw] of Object.entries(readPnpmSettings(dirname(manifestPath)).overrides ?? {})) {
  report(`overrides.${name}`, versionProblem(raw));
}

if (violations.length === 0) {
  console.log('✓ dep-pinning: 0 violations');
  process.exit(0);
}
console.error(`✗ dep-pinning: ${violations.length} violation(s):`);
for (const violation of violations) console.error(violation);
console.error(
  '  Convention: ^x.y.z by default, ~x.y.z for the packages in TILDE_REQUIRED, an exact version only for a prerelease build.',
);
process.exit(FAILURE_EXIT_CODE);
