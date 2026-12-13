import { afterEach, beforeEach } from 'vitest';
import {
  type AmbientState,
  captureAmbientState,
  diffAmbientState,
  restoreAmbientState,
} from './ambient-state';

export function guardAmbientState(): void {
  let before: AmbientState | undefined;

  beforeEach(() => {
    before = captureAmbientState();
  });

  afterEach(() => {
    const start = before;
    before = undefined;
    if (start === undefined) return;
    const leaks = diffAmbientState(start);
    if (leaks.length === 0) return;
    restoreAmbientState(start);
    throw new Error(
      `the test left ambient state behind: ${leaks.join(', ')}. Restore it with vi.stubEnv and vi.unstubAllEnvs, vi.stubGlobal and vi.unstubAllGlobals, or vi.useRealTimers, in an afterEach that runs even when the test fails`,
    );
  });
}
