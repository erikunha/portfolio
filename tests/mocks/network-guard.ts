import { relative } from 'node:path';
import { afterAll, afterEach, expect } from 'vitest';

export function guardNetwork(): void {
  const refused: string[] = [];

  globalThis.fetch = (input) => {
    const url = input instanceof Request ? input.url : String(input);
    refused.push(url);
    return Promise.reject(new TypeError(`the network is closed in this test: ${url}`));
  };

  const report = (): void => {
    if (refused.length === 0) return;
    const file = relative(process.cwd(), expect.getState().testPath ?? '');
    throw new Error(
      `${file} reached the real fetch: ${refused.splice(0).join(', ')}. Stub fetch with vi.stubGlobal and await the work that calls it before the stub is removed. An earlier case of this file may have left the call`,
    );
  };

  afterEach(report);
  afterAll(report);
}
