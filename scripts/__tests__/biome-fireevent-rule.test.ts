import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const BIOME = join(process.cwd(), 'node_modules', '.bin', 'biome');
const RULE = 'lint/style/noRestrictedImports';
const FIRE_EVENT = 'fireEvent';

function lint(name: string, library: string, extension: string) {
  const cwd = mkdtempSync(join(tmpdir(), 'biome-input-'));
  const config = JSON.parse(readFileSync('biome.json', 'utf8'));
  config.vcs = { enabled: false };
  delete config.plugins;
  const file = `example.test.${extension}`;
  const configFile = join(cwd, 'biome.json');
  writeFileSync(configFile, JSON.stringify(config));
  writeFileSync(
    join(cwd, file),
    `import { ${name} as subject } from '@testing-library/${library}';\nexport { subject };\n`,
  );
  try {
    return spawnSync(BIOME, ['lint', `--only=${RULE}`, '--colors=off', file], {
      cwd,
      encoding: 'utf8',
    });
  } finally {
    unlinkSync(join(cwd, file));
    unlinkSync(configFile);
    rmdirSync(cwd);
  }
}

describe('unit interaction imports', () => {
  it.each([
    ['react', 'tsx'],
    ['dom', 'ts'],
  ])('restricts direct event dispatch from %s in %s tests', (library, extension) => {
    const allowed = lint('within', library, extension);
    expect(allowed.status, allowed.stderr).toBe(0);
    const forbidden = lint(FIRE_EVENT, library, extension);
    expect(forbidden.status).toBe(1);
    expect(forbidden.stderr).toContain(RULE);
    expect(forbidden.stderr).toContain(FIRE_EVENT);
  });
});
