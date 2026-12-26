import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const SHIM = './process-shim.cjs';
const load = createRequire(import.meta.url);

describe('the browser process shim', () => {
  it('gives a package that calls require an env to read', () => {
    expect(load(SHIM).env).toEqual({});
  });

  it('gives a package that imports the default an env to read', async () => {
    const { default: processShim } = await import(SHIM);

    expect(processShim.env).toEqual({});
  });
});
