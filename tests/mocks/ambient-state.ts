import { vi } from 'vitest';

export interface AmbientState {
  envObject: NodeJS.ProcessEnv;
  env: Record<string, string | undefined>;
  globals: Map<string, unknown>;
  fakeTimers: boolean;
}

// Flags a library sets once when its module loads (zod registries, next/image's
// import marker). A test cannot unset them: the module cache keeps the module.
const LIBRARY_OWNED_GLOBAL = /^(__zod_|__NEXT_IMAGE_IMPORTED$)/;

function dataProperties(target: object): Map<string, unknown> {
  const properties = new Map<string, unknown>();
  for (const [name, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(target))) {
    if ('value' in descriptor && !LIBRARY_OWNED_GLOBAL.test(name)) {
      properties.set(name, descriptor.value);
    }
  }
  return properties;
}

export function captureAmbientState(): AmbientState {
  return {
    envObject: process.env,
    env: { ...process.env },
    globals: dataProperties(globalThis),
    fakeTimers: vi.isFakeTimers(),
  };
}

export function diffAmbientState(
  before: AmbientState,
  after: AmbientState = captureAmbientState(),
): string[] {
  const leaks: string[] = [];
  if (before.envObject !== after.envObject) leaks.push('process.env replaced');
  for (const name of new Set([...Object.keys(before.env), ...Object.keys(after.env)])) {
    if (before.env[name] !== after.env[name]) leaks.push(`process.env.${name}`);
  }
  for (const name of new Set([...before.globals.keys(), ...after.globals.keys()])) {
    if (!Object.is(before.globals.get(name), after.globals.get(name)))
      leaks.push(`globalThis.${name}`);
  }
  if (before.fakeTimers !== after.fakeTimers) leaks.push('fake timers');
  return leaks;
}

export function restoreAmbientState(before: AmbientState): void {
  if (process.env !== before.envObject) process.env = before.envObject;
  for (const name of Object.keys(process.env)) {
    if (!(name in before.env)) delete process.env[name];
  }
  for (const [name, value] of Object.entries(before.env)) {
    if (value !== undefined) process.env[name] = value;
  }
  if (!before.fakeTimers && vi.isFakeTimers()) vi.useRealTimers();
  const current = dataProperties(globalThis);
  for (const name of current.keys()) {
    if (!before.globals.has(name)) Reflect.deleteProperty(globalThis, name);
  }
  for (const [name, value] of before.globals) {
    if (!Object.is(current.get(name), value)) {
      Object.defineProperty(globalThis, name, {
        value,
        configurable: true,
        writable: true,
        enumerable: true,
      });
    }
  }
}
