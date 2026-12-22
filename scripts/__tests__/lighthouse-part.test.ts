import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const ROOT = process.cwd();
const SCRIPT = join(ROOT, 'scripts', 'ci', 'lighthouse-part.ts');
const PARTS = ['1/2', '2/2'];
const LEGS = [
  { id: 'performance-desktop', config: 'lighthouserc.json', lhci: 'pnpm lhci' },
  { id: 'performance-mobile', config: 'lighthouserc.mobile.json', lhci: 'pnpm lhci:mobile' },
];

interface Config {
  ci: { collect: { url: string[] } };
}

const workflow = parse(readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')) as {
  jobs: Record<
    string,
    { strategy?: { matrix?: { shard?: string[] } }; steps: Array<{ run?: string }> }
  >;
};

const workDirs: string[] = [];

afterEach(() => {
  for (const dir of workDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const read = (path: string): Config => JSON.parse(readFileSync(path, 'utf8')) as Config;

function copyOf(config: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'lighthouse-part-'));
  workDirs.push(dir);
  copyFileSync(join(ROOT, config), join(dir, config));
  return join(dir, config);
}

const select = (args: string[]) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

describe.each(LEGS)('the Lighthouse parts of $id', ({ id, config, lhci }) => {
  const job = workflow.jobs[id];
  const parts = job?.strategy?.matrix?.shard ?? [];

  it('declares each part once', () => {
    expect(parts).toEqual(PARTS);
  });

  it('collects every URL of the config exactly once across the parts ci.yml declares', {
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  }, () => {
    const command = `node scripts/ci/lighthouse-part.ts ${config} \${{ matrix.shard }}`;
    const runs = job?.steps.map((step) => step.run) ?? [];
    expect(runs).toContain(command);
    expect(runs.indexOf(command)).toBeLessThan(runs.indexOf(lhci));
    const source = read(join(ROOT, config));
    const selected = parts.map((part) => {
      const path = copyOf(config);
      const run = select([path, part]);
      expect(run.status, run.stderr).toBe(0);
      const result = read(path);
      expect({ ...result.ci, collect: { ...result.ci.collect, url: [] } }).toEqual({
        ...source.ci,
        collect: { ...source.ci.collect, url: [] },
      });
      return result.ci.collect.url;
    });
    expect(selected).toHaveLength(PARTS.length);
    expect(selected.flat().sort()).toEqual([...source.ci.collect.url].sort());
    const sizes = selected.map((urls) => urls.length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  });
});

describe('lighthouse-part refuses a selection that would drop URLs silently', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it.each(['0/2', '3/2', '1', '1/0', 'a/b', '1/2/3'])('rejects the part %s', (part) => {
    const path = copyOf('lighthouserc.json');
    const before = readFileSync(path, 'utf8');
    const run = select([path, part]);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('part must be');
    expect(readFileSync(path, 'utf8')).toBe(before);
  });

  it('rejects a part that would collect no URL', () => {
    const path = copyOf('lighthouserc.json');
    writeFileSync(path, JSON.stringify({ ci: { collect: { url: ['http://localhost:3000'] } } }));
    const run = select([path, '2/2']);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('no URL');
  });
});
