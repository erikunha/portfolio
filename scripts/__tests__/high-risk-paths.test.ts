import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HIGH_RISK_FILES,
  HIGH_RISK_PREFIXES,
  highRiskFiles,
  isHighRisk,
  parseFileList,
} from '../ci/high-risk-paths';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const ROOT = process.cwd();
const SCRIPT = join(ROOT, 'scripts', 'ci', 'high-risk-paths.ts');

describe('isHighRisk', () => {
  it.each([
    'app/api/ask/route.ts',
    'app/api/contact/route.ts',
    'lib/rate-limit/rate-limit.ts',
    'lib/env.ts',
    'lib/server/read-body.ts',
    'features/ask/server/system-prompt.ts',
    'features/ask/server/injection.ts',
    'features/ask/server/output-guard.ts',
    'lib/agent/mcp-tools.ts',
    '.github/workflows/ci.yml',
    '.github/workflows/high-risk-label.yml',
    'scripts/ci/ai-eval-markers.sh',
    'next.config.ts',
    'vercel.json',
    'package.json',
    'pnpm-lock.yaml',
    '.env.example',
    '.gitleaks.toml',
    '.husky/pre-push',
  ])('flags %s', (file) => {
    expect(isHighRisk([file])).toBe(true);
  });

  it.each([
    'components/Hero/Hero.tsx',
    'app/page.tsx',
    'app/css/theme.css',
    'content/profile.ts',
    'docs/07-workflows.md',
    'README.md',
    'lib/time/time.ts',
    'tests/e2e/contact.spec.ts',
    '__tests__/contact-route.test.ts',
    '.github/pull_request_template.md',
  ])('does not flag %s', (file) => {
    expect(isHighRisk([file])).toBe(false);
  });

  it('is false for an empty change set', () => {
    expect(isHighRisk([])).toBe(false);
  });

  it('is true when one file among many is high-risk', () => {
    expect(isHighRisk(['README.md', 'components/Hero/Hero.tsx', 'next.config.ts'])).toBe(true);
  });

  it('does not match a sibling that only shares a name prefix with a listed file', () => {
    expect(isHighRisk(['lib/env.ts.bak'])).toBe(false);
    expect(isHighRisk(['next.config.tsx'])).toBe(false);
    expect(isHighRisk(['package.json.md'])).toBe(false);
  });

  it('does not match a directory that only shares a name prefix with a listed directory', () => {
    expect(isHighRisk(['app/api-docs/page.tsx'])).toBe(false);
    expect(isHighRisk(['features/ask/servers/x.ts'])).toBe(false);
  });

  it('does not match a listed file name nested under another directory', () => {
    expect(isHighRisk(['docs/package.json'])).toBe(false);
    expect(isHighRisk(['components/next.config.ts'])).toBe(false);
  });
});

describe('highRiskFiles', () => {
  it('returns only the matching files, in input order', () => {
    expect(
      highRiskFiles(['README.md', 'app/api/ask/route.ts', 'components/A.tsx', 'package.json']),
    ).toEqual(['app/api/ask/route.ts', 'package.json']);
  });
});

describe('parseFileList', () => {
  it('splits lines, trims them and drops blanks', () => {
    expect(parseFileList('next.config.ts\n\n  lib/env.ts  \r\nREADME.md\n')).toEqual([
      'next.config.ts',
      'lib/env.ts',
      'README.md',
    ]);
  });
});

describe('the path list', () => {
  it('has no entry that points at nothing, so a rename cannot silently drop a surface', () => {
    const orphaned = [...HIGH_RISK_PREFIXES, ...HIGH_RISK_FILES].filter(
      (entry) => !existsSync(join(ROOT, entry)),
    );
    expect(orphaned).toEqual([]);
  });

  it('writes every directory entry with a trailing slash and no file entry with one', () => {
    expect(HIGH_RISK_PREFIXES.filter((entry) => !entry.endsWith('/'))).toEqual([]);
    expect(HIGH_RISK_FILES.filter((entry) => entry.endsWith('/'))).toEqual([]);
  });

  it('lists the surfaces CLAUDE.md and the API boundary rules name as high-risk', () => {
    expect(HIGH_RISK_PREFIXES).toEqual(
      expect.arrayContaining([
        'app/api/',
        '.github/workflows/',
        'lib/server/',
        'features/ask/server/',
        'features/ask/wire/',
      ]),
    );
    expect(HIGH_RISK_FILES).toEqual(
      expect.arrayContaining([
        'lib/rate-limit/rate-limit.ts',
        'lib/env.ts',
        'next.config.ts',
        'package.json',
        'pnpm-lock.yaml',
      ]),
    );
  });
});

describe('the command line', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const run = (stdin: string) =>
    execFileSync('node', [SCRIPT], { input: stdin, encoding: 'utf8' }).split('\n').filter(Boolean);

  it('prints the high-risk files from a file list on stdin', () => {
    expect(run('README.md\nnext.config.ts\ncomponents/A.tsx\napp/api/ask/route.ts\n')).toEqual([
      'next.config.ts',
      'app/api/ask/route.ts',
    ]);
  });

  it('prints nothing when no file is high-risk', () => {
    expect(run('README.md\ncomponents/A.tsx\n')).toEqual([]);
  });

  it('prints nothing for empty input', () => {
    expect(run('')).toEqual([]);
  });
});
