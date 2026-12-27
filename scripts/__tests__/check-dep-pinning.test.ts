import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const SCRIPT = join(process.cwd(), 'scripts/gates/check-dep-pinning.ts');

function runOn(pkg: object, workspace?: string): { code: number; out: string } {
  const dir = mkdtempSync(join(tmpdir(), 'deppin-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg));
  if (workspace !== undefined) writeFileSync(join(dir, 'pnpm-workspace.yaml'), workspace);
  try {
    const out = execFileSync(
      process.execPath,
      ['--import', 'tsx', SCRIPT, join(dir, 'package.json')],
      { encoding: 'utf8' },
    );
    return { code: 0, out };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { code: err.status, out: `${err.stdout}${err.stderr}` };
  }
}

describe('check-dep-pinning', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('passes when every dependency is caret/tilde major-locked', () => {
    const r = runOn({
      dependencies: { next: '~16.2.6', react: '~19.2.0', clsx: '^2.1.1' },
      devDependencies: {},
    });
    expect(r.code).toBe(0);
  });

  it('fails when a dependency is "latest"', () => {
    const r = runOn({ dependencies: { next: 'latest' }, devDependencies: {} });
    expect(r.code).toBe(1);
    expect(r.out).toContain('next');
  });

  it('fails when a dependency is the "*" wildcard', () => {
    const r = runOn({ dependencies: {}, devDependencies: { typescript: '*' } });
    expect(r.code).toBe(1);
    expect(r.out).toContain('typescript');
  });

  it('fails when a stable dependency is pinned to an exact version', () => {
    const r = runOn({ dependencies: { clsx: '2.1.1' }, devDependencies: {} });
    expect(r.code).toBe(1);
    expect(r.out).toContain('clsx');
  });

  it('allows an exact pin only for a prerelease build, which no range can match', () => {
    const r = runOn({
      dependencies: {},
      devDependencies: { '@typescript/native-preview': '7.0.0-dev.20260707.2' },
    });
    expect(r.code).toBe(0);
  });

  it('requires a tilde range for a package whose minor releases break this repo', () => {
    const r = runOn({ dependencies: { zod: '^4.4.3' }, devDependencies: {} });
    expect(r.code).toBe(1);
    expect(r.out).toContain('zod');
  });
  it('requires a tilde range for a package whose patch is keyed to one version', () => {
    const r = runOn({ dependencies: { 'web-vitals': '^6.2.3' }, devDependencies: {} });
    expect(r.code).toBe(1);
    expect(r.out).toContain('web-vitals');
  });
  it('fails a range with trailing junk that npm cannot resolve', () => {
    const r = runOn({ dependencies: { clsx: '^2.1.1.4', zod: '~4.6.7 || 3' } });
    expect(r.code).toBe(1);
    expect(r.out).toContain('clsx');
    expect(r.out).toContain('zod');
  });

  it('accepts a prerelease range', () => {
    const r = runOn({ dependencies: { clsx: '^2.1.1-beta.2' } });
    expect(r.code).toBe(0);
  });

  it('fails when a pnpm override is an open >= range', () => {
    const r = runOn({}, "overrides:\n  postcss: '>=8.5.23'\n");
    expect(r.code).toBe(1);
    expect(r.out).toContain('overrides.postcss');
  });

  it('fails when a pnpm override is unbounded', () => {
    const r = runOn({}, 'overrides:\n  lodash: latest\n');
    expect(r.code).toBe(1);
    expect(r.out).toContain('overrides.lodash');
  });

  it('passes bounded overrides, including selector keys', () => {
    const r = runOn(
      {},
      "overrides:\n  'body-parser@1': ^1.20.9\n  '@lhci/cli>chrome-launcher': ^1.2.2\n",
    );
    expect(r.code).toBe(0);
  });

  it.each([
    ['a number', 4],
    ['a boolean', true],
    ['no value', null],
    ['an object', { version: '^4.0.0' }],
    ['an empty text', ''],
  ])('fails when a dependency is %s', (_form, value) => {
    const r = runOn({ dependencies: { lodash: value } });
    expect(r.code).toBe(1);
    expect(r.out).toContain('dependencies.lodash');
  });

  it.each(['lodash: 4', 'lodash:', "lodash: ''"])('fails when an override reads %s', (line) => {
    const r = runOn({}, `overrides:\n  ${line}\n`);
    expect(r.code).toBe(1);
    expect(r.out).toContain('overrides.lodash');
  });
});

describe('the command the dependency pinning gate runs', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  function gate(range: string) {
    const dir = mkdtempSync(join(tmpdir(), 'deppin-gate-'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { lodash: range } }));
    return runGate('check:dep-pinning', { cwd: dir });
  }

  it('exits 1 on a floating range', () => {
    const { status, output } = gate('latest');

    expect(status).toBe(1);
    expect(output).toContain('dependencies.lodash');
  });

  it('exits 0 on a major-locked range', () => {
    expect(gate('^4.17.21').status).toBe(0);
  });
});
