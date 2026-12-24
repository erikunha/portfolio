import { describe, expect, it, vi } from 'vitest';
import { executeStep } from '../ci/verify';
import { runSelected } from '../ci/verify-push';

describe('the environment of a verify step', () => {
  it('is the one the command started with, not one a library changed while it ran', async () => {
    const started = process.env.NODE_ENV;
    vi.stubEnv('NODE_ENV', 'development');
    const step = { id: 'print', command: 'node -p process.env.NODE_ENV', needs: [] };
    expect((await executeStep(step)).output.trim()).toBe(started);
  });

  it('reaches the selected tests the same way, without the shard of a CI job', async () => {
    const started = process.env.NODE_ENV;
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('UNIT_SHARD', '1/3');
    const print = ['node', '-p', "[process.env.NODE_ENV, process.env.UNIT_SHARD].join('/')"];
    const result = await runSelected(print, ['exec']);
    expect(result.output.trim().split('\n').at(-1)).toBe(`${started}/`);
  });
});
