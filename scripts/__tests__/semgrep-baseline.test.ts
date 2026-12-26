import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeBinary, runGate } from '@/__tests__/helpers/gate-command';
import {
  type Args,
  BASELINE_FILE,
  interpretScan,
  parseArgs,
  type RunOptions,
  run,
  type ScanOutcome,
  type ScanReport,
} from '../gates/check-semgrep-baseline.ts';
import {
  type BaselineEntry,
  buildBaseline,
  compareToBaseline,
  fingerprintOf,
  formatReport,
  normalizeCode,
  parseBaseline,
  serializeBaseline,
  toFindings,
} from '../lib/semgrep-baseline.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const RULE = 'semgrep.child-process-shell-injection';
const OTHER_RULE = 'semgrep.hardcoded-anthropic-api-key';
const SHELL_PATH = 'lib/shell.ts';
const KEY_PATH = 'lib/keys.ts';
const KEY_CODE = 'sk-ant-api03-abc';
const EXEC_CODE = "exec('ls ' + directory, () => undefined)";
const REASON = 'accepted for the test';

const sources = new Map<string, string>();

function source(path: string, text: string): void {
  sources.set(path, text);
}

function result(rule: string, path: string, line: number, text: string) {
  const at = (sources.get(path) ?? '').indexOf(text);
  return {
    check_id: rule,
    path,
    start: { line, offset: at },
    end: { line, offset: at + text.length },
  };
}

const readSource = (path: string, start: number, end: number): string =>
  (sources.get(path) ?? '').slice(start, end);

function entry(rule: string, path: string, code: string, why = REASON): BaselineEntry {
  return {
    fingerprint: fingerprintOf(rule, path, code),
    rule,
    path,
    code: normalizeCode(code),
    why,
  };
}

function scanOf(
  results: ReturnType<typeof result>[],
  extra: Partial<ScanReport> = {},
): ScanOutcome {
  return { ok: true, json: { results, errors: [], paths: { scanned: [SHELL_PATH] }, ...extra } };
}

interface Harness {
  options: RunOptions;
  exitCode: () => number | undefined;
  logs: string[];
  errs: string[];
  written: () => string | undefined;
}

function harness(
  baselineEntries: BaselineEntry[],
  outcome: ScanOutcome,
  argv: string[] = [],
): Harness {
  const logs: string[] = [];
  const errs: string[] = [];
  let code: number | undefined;
  let written: string | undefined;
  return {
    options: {
      argv,
      scan: () => outcome,
      readSource,
      readText: () => JSON.stringify({ findings: baselineEntries }),
      writeText: (_path, text) => {
        written = text;
      },
      exit: (value) => {
        code = value;
      },
      log: (message) => logs.push(message),
      err: (message) => errs.push(message),
      annotate: false,
    },
    exitCode: () => code,
    logs,
    errs,
    written: () => written,
  };
}

const FILE = `import { exec } from 'node:child_process';\nexport function f(directory: string) {\n  ${EXEC_CODE};\n}\n`;

describe('the fingerprint', () => {
  it('ignores whitespace and a leading ./ and keeps rule, path and code apart', () => {
    const base = fingerprintOf(RULE, SHELL_PATH, EXEC_CODE);
    const spaced = "  exec('ls '  +\n    directory,  () => undefined)";
    expect(fingerprintOf(RULE, `./${SHELL_PATH}`, spaced)).toBe(base);
    expect(fingerprintOf(OTHER_RULE, SHELL_PATH, EXEC_CODE)).not.toBe(base);
    expect(fingerprintOf(RULE, KEY_PATH, EXEC_CODE)).not.toBe(base);
    expect(fingerprintOf(RULE, SHELL_PATH, 'exec(other)')).not.toBe(base);
  });
});

describe('compareToBaseline', () => {
  it('fails a new finding: it is not in the baseline', () => {
    source(SHELL_PATH, FILE);
    const findings = toFindings([result(RULE, SHELL_PATH, 3, EXEC_CODE)], readSource);
    const comparison = compareToBaseline([], findings);
    expect(comparison.added).toHaveLength(1);
    expect(comparison.added[0]).toMatchObject({ rule: RULE, path: SHELL_PATH, line: 3 });
    expect(comparison.removed).toEqual([]);
  });

  it('passes a baseline finding', () => {
    source(SHELL_PATH, FILE);
    const findings = toFindings([result(RULE, SHELL_PATH, 3, EXEC_CODE)], readSource);
    const comparison = compareToBaseline([entry(RULE, SHELL_PATH, EXEC_CODE)], findings);
    expect(comparison.added).toEqual([]);
    expect(comparison.removed).toEqual([]);
    expect(comparison.matched).toBe(1);
  });

  it('still matches when the finding moved to another line', () => {
    source(SHELL_PATH, `// a comment\n// another comment\n\n${FILE}`);
    const findings = toFindings([result(RULE, SHELL_PATH, 7, EXEC_CODE)], readSource);
    expect(findings[0]?.line).toBe(7);
    const comparison = compareToBaseline([entry(RULE, SHELL_PATH, EXEC_CODE)], findings);
    expect(comparison.added).toEqual([]);
    expect(comparison.matched).toBe(1);
  });

  it('reports a fixed finding: it is in the baseline and gone from the scan', () => {
    const comparison = compareToBaseline([entry(RULE, SHELL_PATH, EXEC_CODE)], []);
    expect(comparison.added).toEqual([]);
    expect(comparison.removed.map((removed) => removed.path)).toEqual([SHELL_PATH]);
  });

  it('counts repeats: a second identical finding is new, a lost one is fixed', () => {
    source(SHELL_PATH, FILE);
    const one = toFindings([result(RULE, SHELL_PATH, 3, EXEC_CODE)], readSource);
    const held = entry(RULE, SHELL_PATH, EXEC_CODE);
    expect(compareToBaseline([held], [...one, ...one]).added).toHaveLength(1);
    expect(compareToBaseline([held, held], one).removed).toHaveLength(1);
  });

  it('treats a changed matched code, a changed path and a changed rule as new', () => {
    const held = entry(RULE, SHELL_PATH, EXEC_CODE);
    const changed = "exec('rm ' + directory, () => undefined)";
    source(SHELL_PATH, FILE.replace('ls ', 'rm '));
    const code = toFindings([result(RULE, SHELL_PATH, 3, changed)], readSource);
    expect(compareToBaseline([held], code).added).toHaveLength(1);
    source('lib/other.ts', FILE);
    const path = toFindings([result(RULE, 'lib/other.ts', 3, EXEC_CODE)], readSource);
    expect(compareToBaseline([held], path).added).toHaveLength(1);
    source(SHELL_PATH, FILE);
    const rule = toFindings([result(OTHER_RULE, SHELL_PATH, 3, EXEC_CODE)], readSource);
    expect(compareToBaseline([held], rule).added).toHaveLength(1);
  });

  it('refuses a result that carries no span instead of fingerprinting nothing', () => {
    expect(() => toFindings([{ check_id: RULE, path: SHELL_PATH }], readSource)).toThrow(
      /no rule, path or span/,
    );
  });
});

describe('formatReport', () => {
  it('lists the new findings with rule, path, line and code, and the fixed ones apart', () => {
    source(SHELL_PATH, `x\n${EXEC_CODE}\n`);
    const findings = toFindings([result(RULE, SHELL_PATH, 2, EXEC_CODE)], readSource);
    const report = formatReport(
      compareToBaseline([entry(OTHER_RULE, KEY_PATH, KEY_CODE)], findings),
      undefined,
    );
    expect(report).toContain('NEW: 1 finding(s)');
    expect(report).toContain(`${RULE}\n    ${SHELL_PATH}:2\n    ${EXEC_CODE}`);
    expect(report).toContain('FIXED: 1 baseline finding(s)');
    expect(report).toContain(`${OTHER_RULE}\n    ${KEY_PATH}\n    ${KEY_CODE}`);
  });

  it('is empty when nothing moved', () => {
    expect(formatReport({ added: [], removed: [], matched: 3 }, undefined)).toBe('');
  });
});

describe('the baseline file', () => {
  it('parses the committed baseline and every entry fingerprint matches its content', () => {
    const baseline = parseBaseline(readFileSync(`${process.cwd()}/${BASELINE_FILE}`, 'utf8'));
    expect(Array.isArray(baseline.findings)).toBe(true);
  });

  it('rejects an entry with no reason, a malformed shape and a hand-edited fingerprint', () => {
    const held = entry(RULE, SHELL_PATH, EXEC_CODE);
    expect(() => parseBaseline(JSON.stringify({ findings: [{ ...held, why: ' ' }] }))).toThrow(
      /non-empty why/,
    );
    expect(() => parseBaseline('{}')).toThrow(/findings/);
    expect(() =>
      parseBaseline(JSON.stringify({ findings: [{ ...held, code: 'exec(other)' }] })),
    ).toThrow(/expected/);
  });

  it('keeps the reason of a surviving entry, drops a fixed one and sorts by path', () => {
    source(SHELL_PATH, `${EXEC_CODE}\n`);
    source(KEY_PATH, `${KEY_CODE}\n`);
    const findings = toFindings(
      [result(RULE, SHELL_PATH, 1, EXEC_CODE), result(OTHER_RULE, KEY_PATH, 1, KEY_CODE)],
      readSource,
    );
    const previous = {
      findings: [
        entry(RULE, SHELL_PATH, EXEC_CODE, 'kept reason'),
        entry(RULE, 'lib/gone.ts', 'exec(gone)'),
      ],
    };
    const next = buildBaseline(previous, findings, 'new reason');
    expect(next.findings.map((item) => [item.path, item.why])).toEqual([
      [KEY_PATH, 'new reason'],
      [SHELL_PATH, 'kept reason'],
    ]);
    expect(parseBaseline(serializeBaseline(next)).findings).toHaveLength(2);
  });
});

describe('interpretScan', () => {
  const clean = JSON.stringify({ results: [], errors: [], paths: { scanned: ['a.ts'] } });

  it('accepts a scan that read files, warnings included', () => {
    const warned = JSON.stringify({
      results: [],
      errors: [{ level: 'warn', type: 'Timeout', message: 'timed out' }],
      paths: { scanned: ['a.ts'] },
    });
    expect(interpretScan(0, warned, '').ok).toBe(true);
    expect(interpretScan(0, clean, '').ok).toBe(true);
  });

  it('reports infra for a non-zero exit, bad JSON, a fatal error and an empty scan', () => {
    const fatal = JSON.stringify({
      results: [],
      errors: [{ level: 'error', message: 'boom' }],
      paths: { scanned: ['a.ts'] },
    });
    const empty = JSON.stringify({ results: [], errors: [], paths: { scanned: [] } });
    expect(interpretScan(2, clean, 'bad rule')).toMatchObject({ ok: false });
    expect(interpretScan(null, clean, '')).toMatchObject({ ok: false });
    expect(interpretScan(0, 'not json', '')).toMatchObject({
      ok: false,
      reason: expect.stringContaining('unparseable'),
    });
    expect(interpretScan(0, fatal, '')).toMatchObject({
      ok: false,
      reason: expect.stringContaining('boom'),
    });
    expect(interpretScan(0, empty, '')).toMatchObject({
      ok: false,
      reason: expect.stringContaining('no files'),
    });
  });
});

describe('parseArgs', () => {
  it('defaults to the shared scan paths and the committed baseline, and reads the flags', () => {
    const args: Args = parseArgs([]);
    expect(args.baseline).toBe(BASELINE_FILE);
    expect(args.paths).toContain('app');
    expect(args.update).toBe(false);
    const flagged = parseArgs(['--sarif', 's.sarif', '--update', '--why', 'because', 'lib']);
    expect(flagged).toMatchObject({
      sarif: 's.sarif',
      update: true,
      why: 'because',
      paths: ['lib'],
    });
    expect(() => parseArgs(['--sarif'])).toThrow(/requires an argument/);
  });
});

describe('run', () => {
  const file = `x\n${EXEC_CODE}\n`;

  it('exits 1 and lists a new finding in readable form', () => {
    source(SHELL_PATH, file);
    const h = harness([], scanOf([result(RULE, SHELL_PATH, 2, EXEC_CODE)]));
    run(h.options);
    expect(h.exitCode()).toBe(1);
    expect(h.errs.join('\n')).toContain('NEW: 1 finding(s)');
    expect(h.errs.join('\n')).toContain(`${SHELL_PATH}:2`);
  });

  it('exits 0 for a baseline finding, even on another line', () => {
    source(SHELL_PATH, `a\nb\nc\n${EXEC_CODE}\n`);
    const h = harness(
      [entry(RULE, SHELL_PATH, EXEC_CODE)],
      scanOf([result(RULE, SHELL_PATH, 4, EXEC_CODE)]),
    );
    run(h.options);
    expect(h.exitCode()).toBe(0);
    expect(h.logs.join('\n')).toContain('1 matched');
  });

  it('exits 0 and reports a fixed finding so the baseline can shrink', () => {
    const h = harness([entry(RULE, SHELL_PATH, EXEC_CODE)], scanOf([]));
    run(h.options);
    expect(h.exitCode()).toBe(0);
    expect(h.logs.join('\n')).toContain('FIXED: 1 baseline finding(s)');
    expect(h.logs.join('\n')).toContain('--update');
  });

  it('warns that a missing finding may be unscanned when the scan timed out', () => {
    const h = harness(
      [entry(RULE, SHELL_PATH, EXEC_CODE)],
      scanOf([], { errors: [{ level: 'warn', type: 'Timeout', message: 't' }] }),
    );
    run(h.options);
    expect(h.logs.join('\n')).toContain('1 analysis timeout(s)');
  });

  it('exits 2, not 1, when the scan itself failed', () => {
    const h = harness([], { ok: false, reason: 'semgrep not found' });
    run(h.options);
    expect(h.exitCode()).toBe(2);
    expect(h.errs.join('\n')).toContain('INFRA: semgrep not found');
  });

  it('exits 2 when the baseline is unreadable or invalid', () => {
    const h = harness([], scanOf([]));
    h.options.readText = () => '{ nope';
    run(h.options);
    expect(h.exitCode()).toBe(2);
  });

  it('emits a GitHub annotation per new finding when asked', () => {
    source(SHELL_PATH, file);
    const h = harness([], scanOf([result(RULE, SHELL_PATH, 2, EXEC_CODE)]));
    run({ ...h.options, annotate: true });
    expect(h.errs.join('\n')).toContain(
      `::error file=${SHELL_PATH},line=2,title=New Semgrep finding::${RULE}`,
    );
  });

  it('--update refuses to accept a new finding without a reason', () => {
    source(SHELL_PATH, file);
    const h = harness([], scanOf([result(RULE, SHELL_PATH, 2, EXEC_CODE)]), ['--update']);
    run(h.options);
    expect(h.exitCode()).toBe(2);
    expect(h.written()).toBeUndefined();
  });

  it('--update writes the new finding with its reason and drops a fixed one', () => {
    source(SHELL_PATH, file);
    const h = harness(
      [entry(OTHER_RULE, KEY_PATH, KEY_CODE)],
      scanOf([result(RULE, SHELL_PATH, 2, EXEC_CODE)]),
      ['--update', '--why', 'constant command'],
    );
    run(h.options);
    expect(h.exitCode()).toBe(0);
    const written = parseBaseline(h.written() ?? '');
    expect(written.findings.map((item) => [item.rule, item.why])).toEqual([
      [RULE, 'constant command'],
    ]);
  });
});

describe('the command the semgrep baseline gate runs', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  function scanTree(results: readonly object[]) {
    const root = mkdtempSync(join(tmpdir(), 'semgrep-baseline-command-'));
    const tree = { [BASELINE_FILE]: JSON.stringify({ findings: [] }), [SHELL_PATH]: EXEC_CODE };
    for (const [file, text] of Object.entries(tree)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    const report = JSON.stringify({ results, paths: { scanned: [SHELL_PATH] } });
    const scanner = fakeBinary(
      root,
      'semgrep',
      `const out = process.argv[process.argv.indexOf('--json-output') + 1];
require('node:fs').writeFileSync(out, ${JSON.stringify(report)});
`,
    );
    const result = runGate('semgrep-baseline', { cwd: root, env: { SEMGREP_BIN: scanner } });
    rmSync(root, { recursive: true, force: true });
    return result;
  }

  it('exits 1 and names a finding the baseline does not hold', () => {
    const finding = {
      check_id: RULE,
      path: SHELL_PATH,
      start: { line: 1, offset: 0 },
      end: { line: 1, offset: EXEC_CODE.length },
    };
    const { status, output } = scanTree([finding]);

    expect(output).toContain(SHELL_PATH);
    expect(status).toBe(1);
  });

  it('exits 0 on a tree with no finding', () => {
    const { status, output } = scanTree([]);

    expect(status, output).toBe(0);
  });
});
