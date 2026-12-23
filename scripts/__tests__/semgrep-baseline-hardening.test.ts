import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseArgs,
  type RunOptions,
  run,
  type ScanReport,
} from '../gates/check-semgrep-baseline.ts';
import { SCAN_PATHS } from '../lib/semgrep.ts';
import { type BaselineEntry, fingerprintOf, toFindings } from '../lib/semgrep-baseline.ts';

const RULE = 'semgrep.hardcoded-anthropic-api-key';
const SECRET = 'SENTINEL_SECRET_VALUE';
const SCANNED_PATH = 'lib/keys.ts';
const EXISTING_PATH = 'package.json';
const DELETED_PATH = 'lib/deleted-by-this-change.ts';
const SUBPROCESS_TIMEOUT_MS = 30_000;
const EXECUTABLE_MODE = 0o755;
const INFRA_EXIT = 2;
const NEW_FINDINGS_EXIT = 1;

const finding = {
  check_id: RULE,
  path: SCANNED_PATH,
  start: { line: 1, offset: 0 },
  end: { line: 1, offset: SECRET.length },
};

function entry(path: string): BaselineEntry {
  return {
    fingerprint: fingerprintOf(RULE, path, 'held'),
    rule: RULE,
    path,
    code: 'held',
    why: 'accepted for the test',
  };
}

function gate(held: BaselineEntry[], report: ScanReport, options: RunOptions = {}) {
  const out: string[] = [];
  let code: number | undefined;
  let written: string | undefined;
  run({
    argv: ['--update'],
    scan: () => ({ ok: true, json: report }),
    readSource: () => SECRET,
    readText: () => JSON.stringify({ findings: held }),
    writeText: (_path, text) => {
      written = text;
    },
    exit: (value) => {
      code = value;
    },
    log: (message) => out.push(message),
    err: (message) => out.push(message),
    annotate: false,
    ...options,
  });
  const paths = (): string[] =>
    (JSON.parse(written ?? 'null') as { findings: BaselineEntry[] }).findings.map((e) => e.path);
  return { out: () => out.join('\n'), code: () => code, written: () => written, paths };
}

describe('semgrep baseline: matched code stays out of the CI log', () => {
  it('names a new finding without its matched code in GitHub Actions', () => {
    const result = gate([], { results: [finding] }, { argv: [], annotate: true });
    expect(result.code()).toBe(NEW_FINDINGS_EXIT);
    expect(result.out()).toContain(`${SCANNED_PATH}:1`);
    expect(result.out()).not.toContain(SECRET);
  });

  it('does not echo the source of a result that has no span', () => {
    const broken = { check_id: RULE, path: SCANNED_PATH, extra: { lines: SECRET } };
    let message = '';
    try {
      toFindings([broken], () => '');
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain(SCANNED_PATH);
    expect(message).not.toContain(SECRET);
  });

  it('does not relay the text report semgrep prints on stdout', {
    timeout: SUBPROCESS_TIMEOUT_MS,
  }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'semgrep-stdout-'));
    try {
      const bin = join(dir, 'semgrep');
      writeFileSync(
        bin,
        `#!${process.execPath}
const { writeFileSync } = require('node:fs');
const out = process.argv[process.argv.indexOf('--json-output') + 1];
writeFileSync(out, JSON.stringify({ results: [], errors: [], paths: { scanned: ['a.ts'] } }));
console.log('${SECRET}');
`,
      );
      chmodSync(bin, EXECUTABLE_MODE);
      const baseline = join(dir, 'baseline.json');
      writeFileSync(baseline, JSON.stringify({ findings: [] }));
      const res = spawnSync(
        process.execPath,
        ['scripts/gates/check-semgrep-baseline.ts', '--baseline', baseline],
        { encoding: 'utf8', env: { ...process.env, SEMGREP_BIN: bin } },
      );
      expect(res.stdout).toContain('OK: 0 finding(s)');
      expect(res.stdout).not.toContain(SECRET);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('semgrep baseline: --update retires only what the scan proves is gone', () => {
  const scanned = [SCANNED_PATH];

  it('keeps an entry whose file timed out', () => {
    const result = gate([entry(SCANNED_PATH)], {
      results: [],
      errors: [{ level: 'warn', type: 'Timeout', path: `./${SCANNED_PATH}` }],
      paths: { scanned },
    });
    expect(result.paths()).toEqual([SCANNED_PATH]);
    expect(result.out()).toContain('1 kept unverified');
  });

  it('keeps an entry whose file exists but was not scanned, and drops a deleted file', () => {
    const result = gate([entry(EXISTING_PATH), entry(DELETED_PATH)], {
      results: [],
      paths: { scanned },
    });
    expect(result.paths()).toEqual([EXISTING_PATH]);
  });

  it('keeps every entry when an error names no file', () => {
    const result = gate([entry(SCANNED_PATH), entry(DELETED_PATH)], {
      results: [],
      errors: [{ level: 'warn', type: 'Timeout' }],
      paths: { scanned },
    });
    expect(result.paths()).toEqual([DELETED_PATH, SCANNED_PATH]);
  });

  it('keeps every entry when a rule was skipped', () => {
    const result = gate([entry(SCANNED_PATH)], {
      results: [],
      skipped_rules: [{ rule_id: RULE }],
      paths: { scanned },
    });
    expect(result.paths()).toEqual([SCANNED_PATH]);
  });

  it('drops an entry whose file was scanned cleanly while another file failed', () => {
    const result = gate([entry(SCANNED_PATH)], {
      results: [],
      errors: [{ level: 'warn', type: 'Timeout', path: EXISTING_PATH }],
      paths: { scanned },
    });
    expect(result.paths()).toEqual([]);
  });
});

describe('semgrep baseline: arguments', () => {
  it('refuses a whitespace-only --why and writes nothing', () => {
    const result = gate([], { results: [finding] }, { argv: ['--update', '--why', '  '] });
    expect(result.code()).toBe(INFRA_EXIT);
    expect(result.written()).toBeUndefined();
  });

  it('reads past the -- that pnpm forwards to the script', () => {
    const args = parseArgs(['--', '--update', '--why', 'reason']);
    expect(args).toMatchObject({ update: true, why: 'reason', paths: [...SCAN_PATHS] });
  });
});
