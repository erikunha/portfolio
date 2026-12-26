import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteErrorPage } from '@/app/_composition/RouteErrorPage.client';
import { serverErrorCore } from '@/content/server-error-core';
import { SITE_LOCALE } from '@/content/site-locale';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const BRIDGE_STATE_KEY = Symbol.for('erikunha.dev/error-bridge');

function throwingGetter(key: string): Error {
  return Object.defineProperty(new Error('boom'), key, {
    get(): never {
      throw new Error('hostile getter');
    },
  });
}

function revokedProxy(): object {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
}

const VALUES: ReadonlyArray<readonly [string, () => unknown, string]> = [
  ['null', () => null, 'null'],
  ['undefined', () => undefined, 'undefined'],
  ['a string', () => 'thrown text', 'thrown text'],
  ['a number', () => 42, '42'],
  ['a plain object', () => ({ secret: 'value' }), '[object Object]'],
  ['a throwing name getter', () => throwingGetter('name'), 'boom'],
  ['a throwing message getter', () => throwingGetter('message'), '[object Error]'],
  ['a throwing digest getter', () => throwingGetter('digest'), 'boom'],
  ['a throwing stack getter', () => throwingGetter('stack'), 'boom'],
  [
    'a symbol message',
    () => Object.assign(new Error(), { message: Symbol('s') }),
    '[object Error]',
  ],
  ['a revoked proxy', revokedProxy, '[unreadable]'],
];
const SCREENS = [
  ['route', RouteErrorPage, '[RouteError]'],
  ['global', GlobalErrorPage, '[GlobalError]'],
] as const;
const CASES = SCREENS.flatMap(([surface, Screen, prefix]) =>
  VALUES.map(([label, make, text]) => [surface, label, make, text, Screen, prefix] as const),
);

const fetchSpy = vi.fn(
  async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }),
);
const reportedMessages = () =>
  fetchSpy.mock.calls.map(
    ([, init]) => (JSON.parse(String(init.body)) as { message: string }).message,
  );

describe('a thrown value that cannot be trusted', () => {
  beforeEach(() => {
    Reflect.deleteProperty(window, BRIDGE_STATE_KEY);
    vi.stubGlobal('fetch', fetchSpy);
  });
  afterEach(() => {
    fetchSpy.mockClear();
    vi.unstubAllGlobals();
  });

  it.each(CASES)(
    'keeps the %s screen up with %s and reports it',
    async (_surface, _label, make, text, Screen, prefix) => {
      render(<Screen error={make() as Error} retry={vi.fn()} />);
      await act(() => vi.dynamicImportSettled());
      const { retryLabel } = serverErrorCore[SITE_LOCALE.en];
      expect(screen.getByRole('button', { name: retryLabel })).toBeTruthy();
      await waitFor(() => expect(reportedMessages()).toEqual([`${prefix} ${text}`]));
    },
  );
});
