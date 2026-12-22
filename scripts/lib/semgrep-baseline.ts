import { createHash } from 'node:crypto';

const FINGERPRINT_CHARS = 16;
const FIELD_SEPARATOR = '\n';
const WHITESPACE_RUN = /\s+/g;
const LEADING_DOT_SLASH = /^\.\//;
const BACKSLASH = /\\/g;
const PLACEHOLDER_WHY = '';

export interface ScanPosition {
  line?: number;
  offset?: number;
}

export interface BaselineScanResult {
  check_id?: string | undefined;
  path?: string | undefined;
  start?: ScanPosition | undefined;
  end?: ScanPosition | undefined;
}

export interface Finding {
  rule: string;
  path: string;
  code: string;
  fingerprint: string;
  line: number | undefined;
}

export interface BaselineEntry {
  fingerprint: string;
  rule: string;
  path: string;
  code: string;
  why: string;
}

export interface Baseline {
  note?: string;
  findings: BaselineEntry[];
}

export interface Comparison {
  added: Finding[];
  removed: BaselineEntry[];
  matched: number;
}

export type SourceReader = (path: string, start: number, end: number) => string;

export function normalizeCode(code: string): string {
  return code.replace(WHITESPACE_RUN, ' ').trim();
}

export function normalizePath(path: string): string {
  return path.replace(BACKSLASH, '/').replace(LEADING_DOT_SLASH, '');
}

export function fingerprintOf(rule: string, path: string, code: string): string {
  return createHash('sha256')
    .update([rule, normalizePath(path), normalizeCode(code)].join(FIELD_SEPARATOR))
    .digest('hex')
    .slice(0, FINGERPRINT_CHARS);
}

export function toFindings(
  results: readonly BaselineScanResult[],
  readSource: SourceReader,
): Finding[] {
  return results.map((result) => {
    const rule = String(result.check_id ?? '');
    const path = normalizePath(String(result.path ?? ''));
    const start = result.start?.offset;
    const end = result.end?.offset;
    if (rule === '' || path === '' || start === undefined || end === undefined) {
      throw new Error(
        `a semgrep result has no rule, path or span: ${JSON.stringify({ check_id: result.check_id, path: result.path })}`,
      );
    }
    const code = normalizeCode(readSource(path, start, end));
    return {
      rule,
      path,
      code,
      fingerprint: fingerprintOf(rule, path, code),
      line: result.start?.line,
    };
  });
}

function countByFingerprint(fingerprints: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const fingerprint of fingerprints)
    counts.set(fingerprint, (counts.get(fingerprint) ?? 0) + 1);
  return counts;
}

export function compareToBaseline(
  baseline: readonly BaselineEntry[],
  findings: readonly Finding[],
): Comparison {
  const available = countByFingerprint(baseline.map((entry) => entry.fingerprint));
  const added: Finding[] = [];
  let matched = 0;
  for (const finding of findings) {
    const left = available.get(finding.fingerprint) ?? 0;
    if (left > 0) {
      available.set(finding.fingerprint, left - 1);
      matched += 1;
    } else {
      added.push(finding);
    }
  }
  const removed: BaselineEntry[] = [];
  for (const entry of baseline) {
    const left = available.get(entry.fingerprint) ?? 0;
    if (left > 0) {
      available.set(entry.fingerprint, left - 1);
      removed.push(entry);
    }
  }
  return { added, removed, matched };
}

export function parseBaseline(text: string): Baseline {
  const parsed = JSON.parse(text) as Partial<Baseline> | null;
  if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.findings)) {
    throw new Error('the baseline must be an object with a "findings" array');
  }
  for (const entry of parsed.findings) {
    const { rule, path, code, fingerprint, why } = entry as Partial<BaselineEntry>;
    if (
      typeof rule !== 'string' ||
      typeof path !== 'string' ||
      typeof code !== 'string' ||
      typeof fingerprint !== 'string' ||
      typeof why !== 'string' ||
      why.trim() === ''
    ) {
      throw new Error(
        `a baseline entry needs rule, path, code, fingerprint and a non-empty why: ${JSON.stringify(entry)}`,
      );
    }
    const expected = fingerprintOf(rule, path, code);
    if (fingerprint !== expected) {
      throw new Error(
        `the baseline entry for ${rule} in ${path} has fingerprint ${fingerprint}, expected ${expected}; regenerate it with --update`,
      );
    }
  }
  return parsed as Baseline;
}

export function buildBaseline(
  previous: Baseline,
  findings: readonly Finding[],
  why: string | undefined,
  retain: (entry: BaselineEntry) => boolean = () => false,
): Baseline {
  const kept = new Map<string, BaselineEntry[]>();
  for (const entry of previous.findings) {
    kept.set(entry.fingerprint, [...(kept.get(entry.fingerprint) ?? []), entry]);
  }
  const entries: BaselineEntry[] = findings.map((finding) => {
    const existing = kept.get(finding.fingerprint)?.shift();
    return {
      fingerprint: finding.fingerprint,
      rule: finding.rule,
      path: finding.path,
      code: finding.code,
      why: existing?.why ?? why ?? PLACEHOLDER_WHY,
    };
  });
  entries.push(...[...kept.values()].flat().filter(retain));
  entries.sort(
    (a, b) =>
      a.path.localeCompare(b.path) ||
      a.rule.localeCompare(b.rule) ||
      a.fingerprint.localeCompare(b.fingerprint),
  );
  return { ...(previous.note === undefined ? {} : { note: previous.note }), findings: entries };
}

export function serializeBaseline(baseline: Baseline): string {
  return `${JSON.stringify(baseline, null, 2)}\n`;
}

function describeFinding(
  finding: Pick<Finding, 'rule' | 'path' | 'code'> & { line?: number | undefined },
  withCode: boolean,
): string {
  const where = finding.line === undefined ? finding.path : `${finding.path}:${finding.line}`;
  const named = `  ${finding.rule}\n    ${where}`;
  return withCode ? `${named}\n    ${finding.code}` : named;
}

export function formatReport(
  comparison: Comparison,
  unscannedNote: string | undefined,
  withCode = true,
): string {
  const lines: string[] = [];
  if (comparison.added.length > 0) {
    lines.push(
      `NEW: ${comparison.added.length} finding(s) the baseline does not hold. Fix the code, or accept the finding with "pnpm lint:semgrep:baseline --update --why <reason>":`,
    );
    for (const finding of comparison.added) lines.push(describeFinding(finding, withCode));
  }
  if (comparison.removed.length > 0) {
    lines.push(
      `FIXED: ${comparison.removed.length} baseline finding(s) no longer appear. Run "pnpm lint:semgrep:baseline --update" to shrink the baseline:`,
    );
    for (const entry of comparison.removed) lines.push(describeFinding(entry, withCode));
    if (unscannedNote !== undefined) lines.push(`  note: ${unscannedNote}`);
  }
  return lines.join('\n');
}
