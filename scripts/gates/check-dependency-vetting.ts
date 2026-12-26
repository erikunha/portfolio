#!/usr/bin/env tsx
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMain } from '../lib/is-main';
import { type PnpmSettings, readPnpmSettings } from '../lib/pnpm-settings';

const DEPENDENCY_BLOCKS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall'] as const;
const IMPLICIT_INSTALL_SCRIPT = 'install';
const NATIVE_BUILD_FILE = 'binding.gyp';
const MANIFEST_FILE = 'package.json';
const VETTING_FILE = 'dependency-vetting.json';
const LICENSE_JOINER = ' OR ';
const EXIT_VIOLATION = 1;
const EXIT_GATE_ERROR = 2;

export interface VettingEntry {
  purpose?: unknown;
  license?: unknown;
}

export interface InstalledPackage {
  license: string | null;
  installScripts: string[];
}

export interface Manifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

export interface VettingInput {
  manifest: Manifest;
  vetting: Record<string, VettingEntry>;
  installed: Record<string, InstalledPackage | undefined>;
  allowBuilds?: PnpmSettings['allowBuilds'];
}

interface RawPackageJson {
  license?: unknown;
  licenses?: unknown;
  scripts?: Record<string, unknown>;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

export function normalizeLicense(pkg: RawPackageJson): string | null {
  const direct = nonEmptyString(pkg.license);
  if (direct) return direct;
  if (typeof pkg.license === 'object' && pkg.license !== null) {
    return nonEmptyString((pkg.license as { type?: unknown }).type);
  }
  if (Array.isArray(pkg.licenses)) {
    const types = pkg.licenses
      .map((entry) => nonEmptyString((entry as { type?: unknown } | null)?.type))
      .filter((type): type is string => type !== null);
    return types.length > 0 ? types.join(LICENSE_JOINER) : null;
  }
  return null;
}

export function readInstalled(root: string, name: string): InstalledPackage | undefined {
  let raw: RawPackageJson;
  try {
    raw = JSON.parse(readFileSync(join(root, 'node_modules', name, MANIFEST_FILE), 'utf8'));
  } catch {
    return undefined;
  }
  const scripts = raw.scripts ?? {};
  const installScripts: string[] = INSTALL_SCRIPTS.filter(
    (script) => typeof scripts[script] === 'string',
  );
  const implicitNativeBuild =
    !installScripts.includes(IMPLICIT_INSTALL_SCRIPT) &&
    existsSync(join(root, 'node_modules', name, NATIVE_BUILD_FILE));
  if (implicitNativeBuild) installScripts.push(IMPLICIT_INSTALL_SCRIPT);
  return { license: normalizeLicense(raw), installScripts };
}

export function directDependencies(manifest: Manifest): string[] {
  return [...new Set(DEPENDENCY_BLOCKS.flatMap((block) => Object.keys(manifest[block] ?? {})))];
}

interface DependencyRecord {
  name: string;
  entry: VettingInput['vetting'][string] | undefined;
  pkg: InstalledPackage | undefined;
}

function entryViolations({ name, entry }: DependencyRecord): string[] {
  const violations: string[] = [];
  if (!nonEmptyString(entry?.purpose)) violations.push(`${name}: entry has no purpose`);
  if (!nonEmptyString(entry?.license)) violations.push(`${name}: entry records no license`);
  return violations;
}

function licenseViolations({ name, entry }: DependencyRecord, pkg: InstalledPackage): string[] {
  const recorded = nonEmptyString(entry?.license);
  if (pkg.license === null) return [`${name}: installed package declares no license`];
  if (recorded && pkg.license !== recorded) {
    return [
      `${name}: installed license "${pkg.license}" differs from recorded "${recorded}"; re-vet it`,
    ];
  }
  return [];
}

function dependencyViolations(
  record: DependencyRecord,
  decidedToBuild: ReadonlySet<string>,
): string[] {
  const { name, entry, pkg } = record;
  if (!entry) return [`${name}: direct dependency has no entry in ${VETTING_FILE}`];
  const violations = entryViolations(record);
  if (!pkg) {
    violations.push(`${name}: not installed, so its license and install scripts cannot be read`);
    return violations;
  }
  violations.push(...licenseViolations(record, pkg));
  if (pkg.installScripts.length > 0 && !decidedToBuild.has(name)) {
    violations.push(
      `${name}: runs ${pkg.installScripts.join(', ')} but allowBuilds in pnpm-workspace.yaml has no true or false for it`,
    );
  }
  return violations;
}

export function findViolations({
  manifest,
  vetting,
  installed,
  allowBuilds = {},
}: VettingInput): string[] {
  const direct = directDependencies(manifest);
  const decidedToBuild = new Set(
    Object.keys(allowBuilds).filter((name) => typeof allowBuilds[name] === 'boolean'),
  );

  const orphans = Object.keys(vetting)
    .filter((name) => !direct.includes(name))
    .map((name) => `${name}: has an entry but is not a direct dependency in ${MANIFEST_FILE}`);

  return [
    ...orphans,
    ...direct.flatMap((name) =>
      dependencyViolations({ name, entry: vetting[name], pkg: installed[name] }, decidedToBuild),
    ),
  ];
}

function gateError(reason: string): never {
  console.error(`[dependency-vetting] GATE ERROR: ${reason}`);
  process.exit(EXIT_GATE_ERROR);
}

function readJson<T>(file: string): T {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T;
  } catch (err) {
    return gateError(`cannot read ${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function main(): void {
  const root = resolve(process.argv[2] ?? process.cwd());
  const manifest = readJson<Manifest>(join(root, MANIFEST_FILE));
  const vetting = readJson<Record<string, VettingEntry>>(join(root, VETTING_FILE));
  const installed: Record<string, InstalledPackage | undefined> = {};
  for (const name of directDependencies(manifest)) installed[name] = readInstalled(root, name);

  const { allowBuilds } = readPnpmSettings(root);
  const violations = findViolations({ manifest, vetting, installed, allowBuilds });
  if (violations.length === 0) {
    console.log('✓ dependency-vetting: 0 violations');
    return;
  }
  console.error(`✗ dependency-vetting: ${violations.length} violation(s):`);
  for (const v of violations) console.error(`  ${v}`);
  console.error(
    `  Every direct dependency needs a purpose and license in ${VETTING_FILE}; install scripts need true or false under allowBuilds in pnpm-workspace.yaml.`,
  );
  process.exit(EXIT_VIOLATION);
}

if (isMain(import.meta.url)) main();
