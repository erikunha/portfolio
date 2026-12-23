import { describe, expect, it, vi } from 'vitest';
import { inMutateSet } from '@/scripts/gates/check-mutation-changed.ts';
import {
  assignShards,
  main,
  mutateCandidates,
  type SizedFile,
  shardOf,
} from '@/scripts/gates/mutation-shard.ts';
import { trackedFiles } from '@/scripts/lib/git.ts';
import strykerConfig from '@/stryker.config.mjs';

const EXIT_OK = 0;
const EXIT_BAD_ARGUMENTS = 2;

function sized(sizes: Record<string, number>): SizedFile[] {
  return Object.entries(sizes).map(([path, size]) => ({ path, size }));
}

describe('assignShards', () => {
  const files = sized({
    'lib/a.ts': 900,
    'lib/b.ts': 500,
    'lib/c.ts': 400,
    'lib/d.ts': 300,
    'lib/e.ts': 100,
  });

  it('puts every file in exactly one shard', () => {
    const shards = assignShards(files, 3);
    expect(shards).toHaveLength(3);
    expect(shards.flat().sort()).toEqual(files.map(({ path }) => path).sort());
  });

  it('keeps the largest shard within one file of the mean size', () => {
    const shards = assignShards(files, 2);
    const total = files.reduce((sum, { size }) => sum + size, 0);
    const sizeOf = (shard: string[]) =>
      shard.reduce((sum, path) => sum + (files.find((file) => file.path === path)?.size ?? 0), 0);
    expect(Math.max(...shards.map(sizeOf))).toBeLessThanOrEqual(total / 2 + 900);
    expect(Math.min(...shards.map(sizeOf))).toBeGreaterThan(0);
  });

  it('gives the same shards whatever order the files arrive in', () => {
    expect(assignShards([...files].reverse(), 3)).toEqual(assignShards(files, 3));
  });

  it('leaves a shard empty when there are more shards than files', () => {
    const shards = assignShards(sized({ 'lib/a.ts': 1 }), 3);
    expect(shards.map((shard) => shard.length).sort()).toEqual([0, 0, 1]);
  });

  it('rejects a shard count below one', () => {
    expect(() => assignShards(files, 0)).toThrow('shard count');
  });
});

describe('shardOf', () => {
  it('rejects an index outside the shard count', () => {
    expect(() => shardOf(sized({ 'lib/a.ts': 1 }), 3, 3)).toThrow('shard index');
    expect(() => shardOf(sized({ 'lib/a.ts': 1 }), -1, 3)).toThrow('shard index');
  });
});

describe('the shards of the real mutate set', () => {
  const COUNT = 16;
  const candidates = mutateCandidates();

  it('cover exactly the files Stryker would mutate, once each', () => {
    const covered = Array.from({ length: COUNT }, (_, index) =>
      shardOf(candidates, index, COUNT),
    ).flat();
    const expected = trackedFiles(['app/api', 'evals', 'features', 'lib'])
      .filter((path) => inMutateSet(path, strykerConfig.mutate))
      .sort();
    expect(covered.sort()).toEqual(expected);
    expect(new Set(covered).size).toBe(covered.length);
  });

  it('leave no shard empty', () => {
    for (let index = 0; index < COUNT; index += 1) {
      expect(shardOf(candidates, index, COUNT).length).toBeGreaterThan(0);
    }
  });
});

describe('main', () => {
  it('prints the shard as a JSON array of paths', () => {
    const log = vi.fn();
    expect(main(['0', '16'], { log, err: vi.fn() })).toBe(EXIT_OK);
    const printed = JSON.parse(String(log.mock.calls[0]?.[0])) as string[];
    expect(printed.length).toBeGreaterThan(0);
    expect(printed.every((path) => /^(?:app\/api|evals|features|lib)\//.test(path))).toBe(true);
  });

  it.each([[[]], [['0']], [['x', '4']], [['4', '4']], [['0', '0']], [['0', '2.5']]])(
    'rejects the arguments %j',
    (argv) => {
      const err = vi.fn();
      expect(main(argv, { log: vi.fn(), err })).toBe(EXIT_BAD_ARGUMENTS);
      expect(err).toHaveBeenCalled();
    },
  );
});
