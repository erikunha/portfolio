import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type IntersectionObserverStub,
  installIntersectionObserver,
} from '@/tests/support/intersection-observer';
import { PAUSE_REASON, pauseWhileHidden } from './pause-when-hidden';

let stub: IntersectionObserverStub;

function setHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

const host = document.createElement('div');

beforeEach(() => {
  stub = installIntersectionObserver();
  setHidden(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pauseWhileHidden', () => {
  it('pauses and resumes under the tab reason with the tab', () => {
    const target = { pause: vi.fn(), resume: vi.fn() };
    pauseWhileHidden(host, target);

    setHidden(true);
    expect(target.pause).toHaveBeenCalledWith(PAUSE_REASON.Tab);

    setHidden(false);
    expect(target.resume).toHaveBeenCalledWith(PAUSE_REASON.Tab);
  });

  it('pauses and resumes under the viewport reason with the element', () => {
    const target = { pause: vi.fn(), resume: vi.fn() };
    pauseWhileHidden(host, target);
    stub.intersectAll(host, false);
    expect(target.pause).toHaveBeenCalledWith(PAUSE_REASON.Viewport);

    stub.intersectAll(host, true);
    expect(target.resume).toHaveBeenCalledWith(PAUSE_REASON.Viewport);
  });

  it('observes the host', () => {
    pauseWhileHidden(host, { pause: vi.fn(), resume: vi.fn() });

    expect(stub.latest().observed).toContain(host);
  });

  it('never pauses for the viewport without IntersectionObserver', () => {
    installIntersectionObserver({ supported: false });
    const target = { pause: vi.fn(), resume: vi.fn() };

    const unwatch = pauseWhileHidden(host, target);
    unwatch();

    expect(target.pause).not.toHaveBeenCalled();
    expect(target.resume).not.toHaveBeenCalled();
  });

  it('stops listening and observing once released', () => {
    const target = { pause: vi.fn(), resume: vi.fn() };
    const unwatch = pauseWhileHidden(host, target);

    unwatch();
    setHidden(true);

    expect(stub.latest().disconnected).toBe(true);
    expect(target.pause).not.toHaveBeenCalled();
  });
});
