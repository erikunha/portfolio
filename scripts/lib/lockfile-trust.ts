import { parse } from 'yaml';

const NAME_VERSION_SEPARATOR = '@';
const VERSION_UNION = '||';
const WILDCARD = '*';
const NEGATION = '!';
const MS_PER_MINUTE = 60_000;
const EXACT_VERSION = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?:\+[0-9A-Za-z.-]+)?$/;
const LOOSE_PRERELEASE = /^[\sv=]*\d+\.\d+\.\d+(?:-|[A-Za-z])/;
const REGEXP_SPECIALS = /[|\\{}()[\]^$+?.*]/g;

const EVIDENCE_RANK = { none: 0, provenance: 1, trustedPublisher: 2 } as const;

const EVIDENCE_LABEL = {
  none: 'no trust evidence',
  provenance: 'provenance attestation',
  trustedPublisher: 'trusted publisher',
} as const;

type Evidence = keyof typeof EVIDENCE_RANK;

export interface LockfileEntry {
  key: string;
  name: string;
  version: string;
  fromRegistry: boolean;
  resolution: string;
}

interface ExclusionRule {
  matches: (name: string) => boolean;
  versions: readonly string[];
}

export interface TrustPolicy {
  exclusions: readonly ExclusionRule[];
  ignoreAfterMinutes: number | undefined;
}

export type Verdict =
  | { status: 'trusted' }
  | { status: 'ignored' }
  | { status: 'unchecked'; reason: string }
  | { status: 'downgrade'; reason: string };

type Fields = Record<string, unknown>;

interface Release {
  version: string;
  publishedAt: Date;
  evidence: Evidence;
}

interface Packument {
  versions: Fields;
  time: Fields;
}

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});

function readEntry(key: string, value: unknown): LockfileEntry {
  const separator = key.indexOf(NAME_VERSION_SEPARATOR, 1);
  if (separator === -1) throw new Error(`the lockfile entry ${key} has no version`);
  const version = key.slice(separator + 1);
  const resolution = fieldsOf(fieldsOf(value).resolution);
  const fromRegistry =
    EXACT_VERSION.test(version) &&
    typeof resolution.integrity === 'string' &&
    resolution.tarball === undefined &&
    resolution.type === undefined;
  return {
    key,
    name: key.slice(0, separator),
    version,
    fromRegistry,
    resolution: JSON.stringify(resolution),
  };
}

export function lockfileEntries(text: string): LockfileEntry[] {
  const packages = fieldsOf(parse(text)).packages;
  if (!isFields(packages)) throw new Error('the lockfile has no packages map');
  return Object.entries(packages).map(([key, value]) => readEntry(key, value));
}

function nameMatcher(pattern: string): (name: string) => boolean {
  if (pattern.startsWith(NEGATION)) {
    const refused = nameMatcher(pattern.slice(NEGATION.length));
    return (name) => !refused(name);
  }
  if (!pattern.includes(WILDCARD)) return (name) => name === pattern;
  const source = pattern.replace(REGEXP_SPECIALS, (special) =>
    special === WILDCARD ? '.*' : `\\${special}`,
  );
  const expression = new RegExp(`^${source}$`);
  return (name) => expression.test(name);
}

function exactVersion(raw: string, spec: string): string {
  const version = EXACT_VERSION.exec(raw.trim())?.[1];
  if (version === undefined) {
    throw new Error(`trustPolicyExclude "${spec}" must list exact versions`);
  }
  return version;
}

function exclusionRule(spec: string): ExclusionRule {
  const separator = spec.indexOf(NAME_VERSION_SEPARATOR, 1);
  if (separator === -1) return { matches: nameMatcher(spec), versions: [] };
  const name = spec.slice(0, separator);
  if (name.includes(WILDCARD)) {
    throw new Error(`trustPolicyExclude "${spec}" joins a name pattern with versions`);
  }
  const versions = spec
    .slice(separator + 1)
    .split(VERSION_UNION)
    .map((raw) => exactVersion(raw, spec));
  return { matches: nameMatcher(name), versions };
}

export function trustPolicy(workspaceText: string): TrustPolicy {
  const workspace = fieldsOf(parse(workspaceText));
  const exclude: unknown = workspace.trustPolicyExclude ?? [];
  const specs = Array.isArray(exclude) ? exclude : [exclude];
  const ignoreAfter = workspace.trustPolicyIgnoreAfter;
  return {
    exclusions: specs.map((spec) => exclusionRule(String(spec))),
    ignoreAfterMinutes: typeof ignoreAfter === 'number' ? ignoreAfter : undefined,
  };
}

export function isExcluded(policy: TrustPolicy, entry: LockfileEntry): boolean {
  const rule = policy.exclusions.find((candidate) => candidate.matches(entry.name));
  if (rule === undefined) return false;
  return rule.versions.length === 0 || rule.versions.includes(entry.version);
}

function evidenceOf(manifest: unknown): Evidence {
  const fields = fieldsOf(manifest);
  if (fieldsOf(fields._npmUser).trustedPublisher) return 'trustedPublisher';
  if (fieldsOf(fieldsOf(fields.dist).attestations).provenance) return 'provenance';
  return 'none';
}

function publishDate(packument: Packument, version: string): Date | undefined {
  const published = packument.time[version];
  if (typeof published !== 'string') return undefined;
  const date = new Date(published);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function earlierReleases(packument: Packument, target: Release): Release[] {
  const countsPrereleases = LOOSE_PRERELEASE.test(target.version);
  return Object.entries(packument.versions).flatMap(([version, manifest]) => {
    if (!countsPrereleases && LOOSE_PRERELEASE.test(version)) return [];
    const publishedAt = publishDate(packument, version);
    if (publishedAt === undefined || publishedAt >= target.publishedAt) return [];
    return [{ version, publishedAt, evidence: evidenceOf(manifest) }];
  });
}

function strongestFirst(a: Release, b: Release): number {
  const byRank = EVIDENCE_RANK[b.evidence] - EVIDENCE_RANK[a.evidence];
  return byRank === 0 ? b.publishedAt.getTime() - a.publishedAt.getTime() : byRank;
}

function compare(packument: Packument, target: Release): Verdict {
  const [strongest] = earlierReleases(packument, target).sort(strongestFirst);
  if (
    strongest === undefined ||
    EVIDENCE_RANK[strongest.evidence] <= EVIDENCE_RANK[target.evidence]
  ) {
    return { status: 'trusted' };
  }
  const published = strongest.publishedAt.toISOString();
  return {
    status: 'downgrade',
    reason: `it has ${EVIDENCE_LABEL[target.evidence]}, but the earlier ${strongest.version} (published ${published}) has ${EVIDENCE_LABEL[strongest.evidence]}`,
  };
}

export function judge(
  document: unknown,
  version: string,
  context: { policy: TrustPolicy; now: Date },
): Verdict {
  const { versions, time } = fieldsOf(document);
  if (!isFields(versions) || !isFields(time)) {
    return { status: 'unchecked', reason: 'the registry metadata has no versions or time map' };
  }
  const packument = { versions, time };
  const publishedAt = publishDate(packument, version);
  if (publishedAt === undefined) {
    return { status: 'unchecked', reason: 'the registry metadata has no publish time for it' };
  }
  const age = (context.now.getTime() - publishedAt.getTime()) / MS_PER_MINUTE;
  const ignoreAfter = context.policy.ignoreAfterMinutes;
  if (ignoreAfter && age > ignoreAfter) {
    return { status: 'ignored' };
  }
  const manifest = versions[version];
  if (!isFields(manifest)) {
    return { status: 'unchecked', reason: 'the registry metadata has no manifest for it' };
  }
  return compare(packument, { version, publishedAt, evidence: evidenceOf(manifest) });
}
