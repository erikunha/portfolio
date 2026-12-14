import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  captureAmbientState,
  diffAmbientState,
  restoreAmbientState,
} from '../../tests/mocks/ambient-state';
import { guardAmbientState } from '../../tests/mocks/leak-guard';

const PROBE = 'AMBIENT_STATE_PROBE';
const EXISTING = 'AMBIENT_STATE_EXISTING';

guardAmbientState();

describe('ambient state diff', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reports nothing when a test touches nothing', () => {
    const before = captureAmbientState();
    expect(diffAmbientState(before)).toEqual([]);
  });

  it('names an environment variable a test assigned directly', () => {
    const before = captureAmbientState();
    process.env[PROBE] = 'leaked';
    expect(diffAmbientState(before)).toEqual([`process.env.${PROBE}`]);
    restoreAmbientState(before);
    expect(process.env[PROBE]).toBeUndefined();
    expect(diffAmbientState(before)).toEqual([]);
  });

  it('names an existing variable that a test changed or deleted', () => {
    vi.stubEnv(EXISTING, 'kept');
    const before = captureAmbientState();
    process.env[EXISTING] = 'changed';
    expect(diffAmbientState(before)).toEqual([`process.env.${EXISTING}`]);
    delete process.env[EXISTING];
    expect(diffAmbientState(before)).toEqual([`process.env.${EXISTING}`]);
    restoreAmbientState(before);
    expect(process.env[EXISTING]).toBe('kept');
  });

  it('names a global a test stubbed and sees it clean once it is unstubbed', () => {
    const before = captureAmbientState();
    vi.stubGlobal('fetch', vi.fn());
    expect(diffAmbientState(before)).toEqual(['globalThis.fetch']);
    vi.unstubAllGlobals();
    expect(diffAmbientState(before)).toEqual([]);
  });

  it('names a global a test added and puts back one it replaced', () => {
    const original = globalThis.setTimeout;
    const before = captureAmbientState();
    Reflect.set(globalThis, PROBE, 1);
    globalThis.setTimeout = vi.fn() as unknown as typeof setTimeout;
    expect(diffAmbientState(before)).toEqual(
      expect.arrayContaining([`globalThis.${PROBE}`, 'globalThis.setTimeout']),
    );
    restoreAmbientState(before);
    expect(globalThis.setTimeout).toBe(original);
    expect(Reflect.has(globalThis, PROBE)).toBe(false);
  });

  it('names fake timers that were never switched back', () => {
    const before = captureAmbientState();
    vi.useFakeTimers();
    expect(diffAmbientState(before)).toContain('fake timers');
    restoreAmbientState(before);
    expect(vi.isFakeTimers()).toBe(false);
    expect(diffAmbientState(before)).toEqual([]);
  });

  it('leaves state that belongs to a library out of the report', () => {
    const before = captureAmbientState();
    Reflect.set(globalThis, '__zod_probe', {});
    expect(diffAmbientState(before)).toEqual([]);
    Reflect.deleteProperty(globalThis, '__zod_probe');
  });

  it('leaves the next/image import marker out of the report but still reports an unrelated global', () => {
    const before = captureAmbientState();
    Reflect.set(globalThis, '__NEXT_IMAGE_IMPORTED', true);
    Reflect.set(globalThis, '__NEXT_IMAGE_IMPORTED_UNRELATED', true);
    expect(diffAmbientState(before)).toEqual(['globalThis.__NEXT_IMAGE_IMPORTED_UNRELATED']);
    Reflect.deleteProperty(globalThis, '__NEXT_IMAGE_IMPORTED');
    Reflect.deleteProperty(globalThis, '__NEXT_IMAGE_IMPORTED_UNRELATED');
  });
});
