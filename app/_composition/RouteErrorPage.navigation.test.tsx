import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteErrorPage } from './RouteErrorPage.client';

const load = vi.fn<(target: string, addressAtLoad: string) => void>();

function visit(hash: string): string {
  window.history.pushState(null, '', `/${hash}`);
  const target = window.location.href;
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  return target;
}

function mount() {
  const real = window.location;
  vi.stubGlobal('location', {
    replace: (target: string) => load(target, real.href),
    get hash() {
      return real.hash;
    },
    get href() {
      return real.href;
    },
  });
  return render(<RouteErrorPage error={new Error('boom')} retry={vi.fn()} />);
}

const withoutHash = (address: string) => address.split('#')[0];

describe('route error page navigation', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    load.mockReset();
  });

  it.each(['#sec-projects', '#bio'])('loads the address this screen cannot show: "%s"', (hash) => {
    mount();
    const target = visit(hash);
    expect(load).toHaveBeenCalledExactlyOnceWith(target, expect.any(String));
  });

  it('asks for a new document, not a hash jump or a reload, and adds no history entry', () => {
    mount();
    window.history.pushState(null, '', '/#sec-projects');
    const entries = window.history.length;
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const [[target, addressAtLoad]] = load.mock.calls as [[string, string]];
    expect(withoutHash(addressAtLoad)).not.toBe(withoutHash(target));
    expect(window.history.length).toBe(entries);
  });

  it('stays for a target on this screen, so the skip link does not load', () => {
    mount();
    visit('#main-content');
    expect(load).not.toHaveBeenCalled();
  });

  it('stays when Back returns to the failed page without a hash, as after the skip link', () => {
    mount();
    visit('#main-content');
    visit('');
    expect(load).not.toHaveBeenCalled();
  });

  it('loads the page again when Back drops the hash the page failed on', () => {
    window.history.replaceState(null, '', '/#sec-projects');
    mount();
    const target = visit('');
    expect(load).toHaveBeenCalledExactlyOnceWith(target, expect.any(String));
  });

  it('stays when Back returns to the hash the page failed on', () => {
    window.history.replaceState(null, '', '/#sec-projects');
    mount();
    visit('#main-content');
    visit('#sec-projects');
    expect(load).not.toHaveBeenCalled();
  });

  it('loads another page reached through history, even without a hash', () => {
    mount();
    window.history.pushState(null, '', '/cv');
    const target = window.location.href;
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(load).toHaveBeenCalledExactlyOnceWith(target, expect.any(String));
  });

  it('stops listening once the screen is gone', () => {
    mount().unmount();
    visit('#sec-projects');
    expect(load).not.toHaveBeenCalled();
  });
});
