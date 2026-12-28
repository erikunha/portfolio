import { format } from 'node:util';
import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { installDialogShim } from './dialog-shim';
import { guardNetwork } from './network-guard';

const ACT_WARNING_FRAGMENT = 'not wrapped in act';
const ACT_ENVIRONMENT_FLAG = 'IS_REACT_ACT_ENVIRONMENT';

const COLD_MODULE_WAIT_MS = 4000;

Reflect.set(globalThis, ACT_ENVIRONMENT_FLAG, true);
configure({ asyncUtilTimeout: COLD_MODULE_WAIT_MS });
installDialogShim();
guardNetwork();

const actWarnings: string[] = [];
const originalConsoleError = console.error;
console.error = (...args: unknown[]) => {
  const first = args[0];
  if (typeof first === 'string' && first.includes(ACT_WARNING_FRAGMENT)) {
    actWarnings.push(format(...args));
    return;
  }
  originalConsoleError(...args);
};

function noMatchMediaQueryList(query: string): MediaQueryList {
  return {
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  };
}

class IdleResizeObserver implements ResizeObserver {
  observe = () => undefined;
  unobserve = () => undefined;
  disconnect = () => undefined;
}

beforeEach(({ onTestFinished }) => {
  onTestFinished(() => cleanup());
  if (typeof window === 'undefined') return;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: noMatchMediaQueryList,
  });
  Object.defineProperty(window, 'ResizeObserver', {
    configurable: true,
    writable: true,
    value: IdleResizeObserver,
  });
});

afterEach(() => {
  cleanup();
  if (actWarnings.length === 0) return;
  const seen = actWarnings.splice(0).map((message) => message.split('\n')[0]);
  throw new Error(`React state updates ran outside act(): ${seen.join(' | ')}`);
});

Element.prototype.scrollIntoView ??= () => undefined;

vi.mock('@/features/chrome/ui/SectionMenu/follow', () => ({
  follow: async () => ({ leave: () => undefined, stop: () => undefined }),
}));
