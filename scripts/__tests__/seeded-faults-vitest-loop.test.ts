import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import {
  FILES,
  registerSeededVitestRepo,
  SUBPROCESS_TEST_TIMEOUT_MS,
  seeded,
} from '@/__tests__/helpers/seeded-faults-vitest';

const LOOP_DEADLINES = { cleanRunMs: 60_000, faultedFloorMs: 5_000 };

registerSeededVitestRepo();

describe('seeded faults with Vitest itself', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('stops a fault that never leaves a synchronous loop, names it and restores the file', async ({
    expect,
  }) => {
    const { repo, code, verdict, lines } = await seeded(
      expect,
      ['a.js', 'stride = 1', 'stride = 0'],
      LOOP_DEADLINES,
    );
    expect({ code, verdict }).toEqual({ code: 2, verdict: null });
    expect(lines).toEqual([
      expect.stringContaining('seeded-faults: F1: not measured, still running at the'),
    ]);
    expect(readFileSync(join(repo, 'a.js'), 'utf8')).toBe(FILES['a.js']);
  });
});
