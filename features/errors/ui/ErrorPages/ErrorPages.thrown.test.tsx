import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteErrorPage } from '@/app/_composition/RouteErrorPage.client';
import { serverErrorCore } from '@/content/server-error-core';
import { SITE_LOCALE } from '@/content/site-locale';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const BRIDGE_STATE_KEY = Symbol.for('erikunha.dev/error-bridge');
const SCREENS = [
  ['route', RouteErrorPage, '[RouteError]'],
  ['global', GlobalErrorPage, '[GlobalError]'],
] as const;
const CASES = SCREENS.flatMap(([surface, Screen, prefix]) =>
  [null, undefined, 'thrown text', 42].map(
    (thrown) => [surface, String(thrown), thrown, Screen, prefix] as const,
  ),
);

const fetchSpy = vi.fn(
  async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }),
);
const reportedMessages = () =>
  fetchSpy.mock.calls.map(
    ([, init]) => (JSON.parse(String(init.body)) as { message: string }).message,
  );

describe('a thrown value that is not an object', () => {
  beforeEach(() => {
    Reflect.deleteProperty(window, BRIDGE_STATE_KEY);
    vi.stubGlobal('fetch', fetchSpy);
  });
  afterEach(() => {
    fetchSpy.mockClear();
    vi.unstubAllGlobals();
  });

  it.each(CASES)(
    'keeps the %s screen up and reports %s',
    async (_s, text, thrown, Screen, prefix) => {
      render(<Screen error={thrown as unknown as Error} retry={vi.fn()} />);
      await act(() => vi.dynamicImportSettled());
      const { retryLabel } = serverErrorCore[SITE_LOCALE.en];
      expect(screen.getByRole('button', { name: retryLabel })).toBeTruthy();
      await waitFor(() => expect(reportedMessages()).toEqual([`${prefix} ${text}`]));
    },
  );
});
