import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mockSpecifiers } from '@/scripts/gates/unit-suite-counts';
import { trackedFiles } from '@/scripts/lib/git';

const MODULES = [
  'features/ask/server/budget',
  'features/ask/server/dedup',
  'features/ask/server/interaction-log',
  'lib/log/log',
  'lib/rate-limit/rate-limit',
  'lib/server/client-ip',
  'lib/server/ip-hash',
  'lib/motion/motion',
  'lib/hooks/use-breakpoint.client',
];

function mockedModules(file: string, source: string): string[] {
  const matches: string[] = [];
  for (const id of mockSpecifiers(file, source)) {
    if (!id || !(id.startsWith('@/') || id.startsWith('.'))) continue;
    const path = id.startsWith('@/') ? id.slice(2) : join(dirname(file), id);
    const name = path.replace(/\.tsx?$/, '');
    if (MODULES.includes(name)) matches.push(name);
  }
  return matches;
}

function sharedMock(name: string) {
  return `vi.mock('${name}', sharedFactory)`;
}

describe('unit tests exercise owned logic', () => {
  it.each(MODULES)('requires the real %s even with a shared factory', (name) => {
    expect(mockedModules('x.test.ts', sharedMock(`@/${name}`))).toEqual([name]);
  });

  it('recognizes a relative dynamic module reference', () => {
    expect(
      mockedModules('lib/server/example.test.ts', 'vi.doMock(import("./client-ip.ts"))'),
    ).toEqual(['lib/server/client-ip']);
  });

  it('allows the Redis test double', () => {
    expect(mockedModules('x.test.ts', sharedMock('@/lib/redis/redis'))).toEqual([]);
  });

  it('keeps the unit suite on real modules', () => {
    const violations = trackedFiles([], { cwd: process.cwd() })
      .filter(
        (file) =>
          /\.test\.tsx?$/.test(file) && file !== '__tests__/meta/owned-module-mocks.test.ts',
      )
      .flatMap((file) =>
        mockedModules(file, readFileSync(file, 'utf8')).map((name) => ({ file, name })),
      );
    expect(violations).toEqual([]);
  }, 60_000);
});
