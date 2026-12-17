import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = join(process.cwd(), 'scripts/gates/check-section-order.ts');
const TSX = join(process.cwd(), 'node_modules/.bin/tsx');
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const NESTED_SHEET = 'features/x/ui/deep/x.css';

function runAgainst(css: string, sheet = 'app/css/base.css') {
  const root = mkdtempSync(join(tmpdir(), 'section-order-dom-'));
  try {
    mkdirSync(join(root, 'components', 'sections'), { recursive: true });
    mkdirSync(join(root, 'app', 'css'), { recursive: true });
    writeFileSync(
      join(root, 'components', 'sections', 'Alpha.tsx'),
      '<section id="sec-alpha" /><section id="sec-beta" />',
    );
    mkdirSync(join(root, sheet, '..'), { recursive: true });
    writeFileSync(join(root, sheet), css);
    writeFileSync(join(root, 'app', 'css', 'home.css'), '');
    const specifier = relative(join(root, 'app'), join(root, sheet));
    const target = specifier.startsWith('.') ? specifier : `./${specifier}`;
    writeFileSync(join(root, 'app', 'globals.css'), `@import "${target}";\n`);
    return spawnSync(TSX, [SCRIPT], { cwd: root, encoding: 'utf8' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('check-section-order keeps the visual order equal to the DOM order', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('fails when a section rule reorders it with the CSS order property', () => {
    const result = runAgainst('@media (max-width: 767.98px) { #sec-alpha { order: 2; } }');

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/sec-alpha/);
    expect(result.stderr).toMatch(/DOM order/);
  });

  it('fails when a section rule in a stylesheet outside app/css reorders it', () => {
    const result = runAgainst('#sec-alpha { order: 2; }', NESTED_SHEET);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/sec-alpha/);
  });

  it('fails an orphaned section id in a stylesheet outside app/css', () => {
    const result = runAgainst('#sec-gone { min-height: 0; }', NESTED_SHEET);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Orphaned/);
    expect(result.stderr).toMatch(/sec-gone/);
  });

  it('passes when no section rule declares an order', () => {
    const result = runAgainst('#sec-alpha { min-height: 0; } #sec-beta { min-height: 0; }');

    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/\[check-section-order\] OK/);
  });
});
