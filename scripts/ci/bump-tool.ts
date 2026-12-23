import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PINS, type Pin, type PinCopy, type PinSource, readPin } from '../gates/check-tool-pins.ts';
import { createGithubClient, type GithubClient } from '../lib/github-client.ts';
import { isMain } from '../lib/is-main.ts';

const TAG = '[bump-tool]';
const USAGE = 'usage: pnpm bump:tool <name> <version> [--allow-young]';
const ALLOW_YOUNG = 'allow-young';
const ARGUMENT_COUNT = 2;
const EXACT_VERSION = /^\d+\.\d+\.\d+$/;
const CHECKSUM_LINE = /^([0-9a-f]{64})\s+\*?(\S+)\s*$/gm;
const USER_AGENT = 'erikunha-portfolio-tool-bump';
const ACCEPT_JSON = 'application/json';
const ACCEPT_BYTES = 'application/octet-stream';
const GITHUB_API = 'https://api.github.com/repos';
const PYPI_API = 'https://pypi.org/pypi';
const NOT_FOUND = 404;
const MINIMUM_AGE_DAYS = 7;
const MS_PER_DAY = 86_400_000;

export interface BumpRequest {
  name: string;
  version: string;
  root: string;
  allowYoung: boolean;
  fetchImpl?: typeof fetch;
}

export interface BumpResult {
  from: string;
  files: string[];
}

interface Target {
  label: string;
  version: string;
  allowYoung: boolean;
  client: GithubClient;
}

interface Edit {
  copy: PinCopy;
  value: string;
}

interface GithubAsset {
  name: string;
  browser_download_url: string;
}

interface GithubRelease {
  published_at: string | null;
  assets: GithubAsset[];
}

interface PypiRelease {
  urls: { upload_time_iso_8601?: string; yanked: boolean }[];
}

type GithubSource = Extract<PinSource, { registry: 'github' }>;

const encoded = (copy: PinCopy, version: string): string =>
  copy.escaped === true ? version.replaceAll('.', '\\.') : version;

function contentOf(files: Map<string, string>, root: string, file: string): string {
  const content = files.get(file) ?? readFileSync(join(root, file), 'utf8');
  files.set(file, content);
  return content;
}

function assertCopiesMatch(
  files: Map<string, string>,
  root: string,
  copies: PinCopy[],
  current: string,
): void {
  for (const copy of copies) {
    const found = contentOf(files, root, copy.file).match(copy.pattern) ?? [];
    const expected = encoded(copy, current);
    if (found.length === 0 || found.some((value) => value !== expected)) {
      throw new Error(`${copy.file}: a copy does not match the current pin ${current}`);
    }
  }
}

function assertHashReadable(
  files: Map<string, string>,
  root: string,
  { hash }: GithubSource,
): void {
  if (contentOf(files, root, hash.file).match(hash.pattern)?.length !== 1) {
    throw new Error(`${hash.file}: expected exactly one pinned hash (${hash.pattern})`);
  }
}

function assertOldEnough({ label, allowYoung }: Target, published: number): void {
  if (!Number.isFinite(published)) {
    throw new Error(`${label}: the release has no readable publish date`);
  }
  if (!allowYoung && Date.now() - published < MINIMUM_AGE_DAYS * MS_PER_DAY) {
    throw new Error(
      `${label}: published less than ${MINIMUM_AGE_DAYS} days ago; pass --${ALLOW_YOUNG} to take it anyway`,
    );
  }
}

async function readRelease<T>({ client, label, version }: Target, url: string): Promise<T> {
  try {
    return await client.json<T>(url, { accept: ACCEPT_JSON });
  } catch (error) {
    if ((error as { status?: number }).status !== NOT_FOUND) throw error;
    throw new Error(`${label}: no release ${version} (HTTP ${NOT_FOUND} from ${url})`);
  }
}

function assetNamed(
  { label }: Target,
  release: GithubRelease,
  wanted: string,
  matches: (name: string) => boolean,
): GithubAsset {
  const asset = release.assets.find(({ name }) => matches(name));
  if (asset === undefined) throw new Error(`${label}: the release lacks the asset ${wanted}`);
  return asset;
}

async function download({ client }: Target, asset: GithubAsset): Promise<Response> {
  return client.request(asset.browser_download_url, { accept: ACCEPT_BYTES });
}

async function verifiedHash(target: Target, source: GithubSource): Promise<string> {
  const { label, version } = target;
  const release = await readRelease<GithubRelease>(
    target,
    `${GITHUB_API}/${source.repository}/releases/tags/v${version}`,
  );
  assertOldEnough(target, Date.parse(String(release.published_at)));
  const artifact = source.artifact(version);
  const tarball = assetNamed(target, release, artifact, (name) => name === artifact);
  const checksums = assetNamed(target, release, source.checksumsSuffix, (name) =>
    name.endsWith(source.checksumsSuffix),
  );
  const listing = await (await download(target, checksums)).text();
  const expected = [...listing.matchAll(CHECKSUM_LINE)].find((line) => line[2] === artifact)?.[1];
  if (expected === undefined) {
    throw new Error(`${label}: ${checksums.name} does not list ${artifact}`);
  }
  const bytes = new Uint8Array(await (await download(target, tarball)).arrayBuffer());
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== expected) {
    throw new Error(`${label}: hash mismatch for ${artifact}, listed ${expected}, got ${actual}`);
  }
  return actual;
}

async function checkPypiRelease(target: Target, project: string): Promise<void> {
  const { label, version } = target;
  const { urls } = await readRelease<PypiRelease>(target, `${PYPI_API}/${project}/${version}/json`);
  if (urls.length === 0) throw new Error(`${label}: no release ${version} with files on PyPI`);
  if (urls.some(({ yanked }) => yanked)) throw new Error(`${label}: the release is yanked`);
  assertOldEnough(
    target,
    Math.max(...urls.map((url) => Date.parse(String(url.upload_time_iso_8601)))),
  );
}

function pinNamed(name: string): Pin {
  const pin = PINS.find((candidate) => candidate.name === name);
  if (pin === undefined) {
    const known = PINS.map((candidate) => candidate.name).join(', ');
    throw new Error(`unknown tool "${name}"; the pinned tools are ${known}`);
  }
  return pin;
}

export async function bumpTool({
  name,
  version,
  root,
  allowYoung,
  fetchImpl = globalThis.fetch,
}: BumpRequest): Promise<BumpResult> {
  const pin = pinNamed(name);
  if (!EXACT_VERSION.test(version)) {
    throw new Error(`"${version}" is not a version of the form X.Y.Z`);
  }
  const files = new Map<string, string>();
  const from = readPin(contentOf(files, root, pin.file), pin.pattern, pin.name);
  assertCopiesMatch(files, root, pin.copies, from);
  const { source } = pin;
  if (source.registry === 'github') assertHashReadable(files, root, source);
  if (version === from) return { from, files: [] };

  const client = createGithubClient({
    token: process.env.GITHUB_TOKEN,
    userAgent: USER_AGENT,
    fetchImpl,
  });
  const target = { label: `${name} ${version}`, version, allowYoung, client };
  const edits: Edit[] = pin.copies.map((copy) => ({ copy, value: encoded(copy, version) }));
  if (source.registry === 'github') {
    edits.push({ copy: source.hash, value: await verifiedHash(target, source) });
  } else {
    await checkPypiRelease(target, source.project);
  }

  for (const { copy, value } of edits) {
    files.set(
      copy.file,
      contentOf(files, root, copy.file).replace(copy.pattern, () => value),
    );
  }
  for (const [file, content] of files) writeFileSync(join(root, file), content);
  return { from, files: [...files.keys()] };
}

function parseCommand(argv: string[]) {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { [ALLOW_YOUNG]: { type: 'boolean', default: false } },
    });
    const [name, version] = positionals;
    if (positionals.length !== ARGUMENT_COUNT || name === undefined || version === undefined) {
      throw new Error(USAGE);
    }
    return { name, version, allowYoung: values[ALLOW_YOUNG] === true };
  } catch {
    throw new Error(USAGE);
  }
}

async function main(): Promise<void> {
  const command = parseCommand(process.argv.slice(ARGUMENT_COUNT));
  const { from, files } = await bumpTool({ ...command, root: process.cwd() });
  if (files.length === 0) {
    console.log(`${TAG} ${command.name} is already at ${from}; nothing to change`);
    return;
  }
  console.log(`${TAG} ${command.name} ${from} -> ${command.version}: ${files.join(', ')}`);
}

if (isMain(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(`${TAG} ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
