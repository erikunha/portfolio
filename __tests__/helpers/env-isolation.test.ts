import { describe, expect, it, vi } from 'vitest';

const PROBE = 'ENV_ISOLATION_PROBE';

describe('an env stub does not outlive the test that made it', () => {
  it('stubs a variable and leaves it stubbed', () => {
    vi.stubEnv(PROBE, 'stubbed');
    expect(process.env[PROBE]).toBe('stubbed');
  });

  it('starts the next test without it', () => {
    expect(process.env[PROBE]).toBeUndefined();
  });
});
