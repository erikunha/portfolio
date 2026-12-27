import { render, screen } from '@testing-library/react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import '@/instrumentation-client';
import { serverErrorPage } from '@/content/server-error-page';
import { SITE_LOCALE } from '@/content/site-locale';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';

const attempts = vi.hoisted(() => {
  const seen: unknown[] = [];
  Object.defineProperty(globalThis, 'reportGlobalError', {
    configurable: true,
    get: () => undefined,
    set: (reporter: unknown) => {
      seen.push(reporter);
      throw new TypeError('the global object is locked');
    },
  });
  return seen;
});

describe('when the root reporter cannot be registered', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  afterAll(() => {
    Reflect.deleteProperty(globalThis, 'reportGlobalError');
  });

  it('starts the page, keeps the root failure screen and still reports uncaught errors', () => {
    const send = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', send);

    render(<GlobalErrorPage error={new Error('root broke')} retry={vi.fn()} />, {
      container: document,
    });
    window.dispatchEvent(new ErrorEvent('error', { message: 'later', error: new Error('later') }));

    expect(attempts, 'the registration was tried and refused').toHaveLength(1);
    expect(screen.getByText(serverErrorPage[SITE_LOCALE.en].warning)).toBeInTheDocument();
    expect(send.mock.calls.filter(([url]) => url === '/api/log')).toHaveLength(1);
  });
});
