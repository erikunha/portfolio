import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DERIVED_STEPS, NEEDS_BUILD, REGENERATE_COMMAND, regenerate } from '../codegen/regenerate';
import { GATES } from '../gates/manifest';

const { scripts } = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};
const ASSET_GENERATORS = ['generate:og', 'generate:icons'];
const CODEGEN = /scripts\/(?:codegen|baseline)\/(?!regenerate|capture|compare|classify)/;
const names = DERIVED_STEPS.map(({ command }) => command.split(' ')[0] ?? '');

describe('pnpm regenerate', () => {
  it('names only scripts that exist, and every text generator in package.json', () => {
    const generators = Object.keys(scripts).filter(
      (name) =>
        !name.startsWith('check:') &&
        !ASSET_GENERATORS.includes(name) &&
        CODEGEN.test(scripts[name] ?? ''),
    );
    expect(names.filter((name) => scripts[name] === undefined)).toEqual([]);
    expect(names).toEqual(expect.arrayContaining(generators));
  });

  it('is the script that the stale derived-file checks tell the reader to run', () => {
    expect(scripts[REGENERATE_COMMAND.replace('pnpm ', '')]).toContain(
      'scripts/codegen/regenerate.ts',
    );
    expect(GATES.find(({ id }) => id === 'check:decisions-index')?.remediation).toContain(
      REGENERATE_COMMAND,
    );
  });

  it('refreshes the sitemap ledger after the step that writes a page', () => {
    expect(names.indexOf('generate:lastmod')).toBeGreaterThan(names.indexOf('changelog:sync'));
  });

  it('runs every step, reports the one that failed and says what needs a build', () => {
    const ran: string[] = [];
    const lines: string[] = [];
    const code = regenerate(
      (command) => {
        ran.push(command);
        return command === 'changelog:sync' ? 1 : 0;
      },
      (line) => lines.push(line),
    );
    expect(code).toBe(1);
    expect(ran).toEqual(DERIVED_STEPS.map(({ command }) => command));
    expect(lines.filter((line) => line.startsWith('FAILED'))).toHaveLength(1);
    expect(lines).toContain(NEEDS_BUILD);
    expect(
      regenerate(
        () => 0,
        () => undefined,
      ),
    ).toBe(0);
  });
});
