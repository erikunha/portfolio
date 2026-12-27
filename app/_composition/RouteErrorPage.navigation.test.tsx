import { act, render } from '@testing-library/react';
import { type ReactNode, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { RouteError } from './RouteError.client';
import { RouteErrorPage } from './RouteErrorPage.client';

const reload = vi.fn();

const address = () => window.location.href.replace(window.location.origin, '');

function go(path: string) {
  window.history.pushState(null, '', path);
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

function mount(path = '/') {
  window.history.replaceState(null, '', path);
  return render(<RouteErrorPage error={new Error('boom')} retry={vi.fn()} />);
}

describe('route error page address', () => {
  beforeEach(() => {
    const real = window.location;
    vi.stubGlobal('location', {
      reload,
      get href() {
        return real.href;
      },
      get origin() {
        return real.origin;
      },
      get pathname() {
        return real.pathname;
      },
      get search() {
        return real.search;
      },
      get hash() {
        return real.hash;
      },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    reload.mockReset();
  });

  it.each([
    ['/', '/?error=1'],
    ['/#sec-projects', '/?error=1#sec-projects'],
    ['/pt', '/pt?error=1'],
    ['/?utm_source=x', '/?utm_source=x'],
  ])('shows %s as %s, so a section link is a different document', (opened, shown) => {
    mount(opened);
    expect(address()).toBe(shown);
  });

  it('marks an address of this page reached through history, adding no entry', () => {
    mount();
    window.history.pushState(null, '', '/#main-content');
    const entries = window.history.length;
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(address()).toBe('/?error=1#main-content');
    expect(window.history.length).toBe(entries);
    expect(reload).not.toHaveBeenCalled();
  });

  it('loads another page reached through history', () => {
    mount();
    go('/cv');
    expect(reload).toHaveBeenCalledOnce();
    expect(address()).toBe('/cv');
  });

  it.each([
    ['/#sec-projects', '/#sec-projects'],
    ['/?utm_source=x', '/?utm_source=x'],
  ])('leaves %s as %s once the screen is gone', (opened, left) => {
    mount(opened).unmount();
    expect(address()).toBe(left);
  });

  it('removes the mark from an entry reached by Back once the screen is gone', () => {
    const screen = mount();
    window.history.pushState(null, '', '/?error=1#main-content');
    screen.unmount();
    expect(address()).toBe('/#main-content');
    go('/?error=1');
    expect(address()).toBe('/');
  });

  it('keeps the mark on a failure that follows a retry', () => {
    mount().unmount();
    mount();
    go('/?error=1');
    expect(address()).toBe('/?error=1');
  });

  it('stops listening once the screen is gone', () => {
    mount().unmount();
    go('/cv');
    expect(reload).not.toHaveBeenCalled();
  });

  it('marks the address through the history the router has patched', async () => {
    window.history.replaceState(null, '', '/');
    let told: MockInstance<History['replaceState']> | undefined;
    function Router({ children }: { children: ReactNode }) {
      useEffect(() => {
        told = vi.spyOn(window.history, 'replaceState');
      }, []);
      return children;
    }
    render(
      <Router>
        <RouteError error={new Error('boom')} retry={vi.fn()} />
      </Router>,
    );
    await vi.waitFor(() => expect(told).toHaveBeenCalledWith(null, '', '?error=1'));
  });
});
