import { afterEach, beforeEach, vi } from 'vitest';
import {
  type AmbientState,
  captureAmbientState,
  diffAmbientState,
  restoreAmbientState,
} from './ambient-state';

export interface GuardOptions {
  // Vitest undoes vi.stubEnv itself after the afterEach hooks when the config sets
  // unstubEnvs. Set this to mirror that config so a stub is not reported as a
  // leak a moment before vitest removes it. Direct process.env writes stay flagged.
  unstubEnvs?: boolean;
}

export function guardAmbientState({ unstubEnvs = false }: GuardOptions = {}): void {
  let before: AmbientState | undefined;

  beforeEach(() => {
    before = captureAmbientState();
  });

  afterEach(() => {
    const start = before;
    before = undefined;
    if (start === undefined) return;
    if (unstubEnvs) vi.unstubAllEnvs();
    const leaks = diffAmbientState(start);
    if (leaks.length === 0) return;
    restoreAmbientState(start);
    throw new Error(
      `the test left ambient state behind: ${leaks.join(', ')}. Restore it with vi.stubEnv and vi.unstubAllEnvs, vi.stubGlobal and vi.unstubAllGlobals, or vi.useRealTimers, in an afterEach that runs even when the test fails`,
    );
  });
}
