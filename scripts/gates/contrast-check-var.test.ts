import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const SCRIPT = join(process.cwd(), 'scripts/gates/contrast-check.ts');

const PALETTE = `
  --color-carbon-950: #000000;
  --color-carbon-900: #000000;
  --color-sage-50: #e6ffe6;
  --color-sage-400: #e6ffe6;
  --color-sage-500: #e6ffe6;
  --color-coral-300: #e6ffe6;
  --color-signal-500: #00ff41;
  --color-signal-400: #e6ffe6;
  --color-signal-700: #e6ffe6;
  --color-signal-300: #e6ffe6;
  --color-text-secondary: #e6ffe6;
`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'contrast-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const run = (aliases: string) => {
  const theme = join(dir, 'theme.css');
  writeFileSync(theme, `@theme {\n${PALETTE}\n${aliases}\n}\n`);
  return spawnSync('node', [SCRIPT, theme], { encoding: 'utf8' });
};

describe('contrast-check theme parsing', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('resolves a color alias that points at another color token', () => {
    const result = run('--color-text: var(--color-sage-50);');
    expect(result.stderr).not.toContain('Cannot parse');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Contrast check passed.');
  });

  it('fails an alias whose target is missing', () => {
    const result = run('--color-text: var(--color-missing);');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Cannot parse --color-text');
  });
});

describe('the command the contrast gate runs', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const SOURCES = [
    'scripts/gates/contrast-check.ts',
    'scripts/lib/is-main.ts',
    'app/(en)/design-system/_lib/theme-tokens.ts',
    'app/css/theme.css',
  ];
  const BODY_COLOR = '--color-sage-50: #e6ffe6;';

  function gate(bodyColor: string) {
    for (const file of SOURCES) cpSync(file, join(dir, file), { recursive: true });
    const theme = join(dir, 'app/css/theme.css');
    writeFileSync(theme, readFileSync(theme, 'utf8').replace(BODY_COLOR, bodyColor));
    return runGate('lint:contrast', { cwd: dir, inTree: true });
  }

  it('exits 1 on a text color that matches its background', () => {
    const { status, output } = gate('--color-sage-50: #000000;');

    expect(status).toBe(1);
    expect(output).toContain('FAIL');
  });

  it('exits 0 on the theme of the repository', () => {
    const { status, output } = gate(BODY_COLOR);

    expect(status, output).toBe(0);
  });
});
