import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/instrumentation-client';
import { serverErrorPage } from '@/content/server-error-page';
import { SITE_LOCALE } from '@/content/site-locale';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';
import { setupUser } from '@/tests/support/user';

const report = vi.fn(() => {
  throw new Error('report failed');
});

const DIGEST = '4d2c91aa7b30e8aa';

describe('GlobalErrorPage when the reporter throws', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    vi.stubGlobal('reportGlobalError', report);
  });
  afterEach(() => {
    vi.useRealTimers();
    window.sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it('still reloads once for a stale chunk', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const error = new Error(
      'Failed to load chunk /_next/static/immutable/chunks/3pjezcwcinob5.js from module 44391',
    );
    error.name = 'ChunkLoadError';
    render(<GlobalErrorPage error={error} retry={vi.fn()} />, { container: document });
    await vi.advanceTimersByTimeAsync(0);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps the warning, the reference, a working retry and a way home', async () => {
    const user = setupUser();
    const retry = vi.fn();
    const copy = serverErrorPage[SITE_LOCALE.en];
    const error = Object.assign(new Error('boom'), { digest: DIGEST });
    render(<GlobalErrorPage error={error} retry={retry} />, { container: document });
    await waitFor(() => expect(report).toHaveBeenCalledWith(error));

    expect(screen.getByText(copy.warning)).toBeInTheDocument();
    expect(screen.getByText(DIGEST).tagName).toBe('CODE');
    expect(screen.getAllByRole('button'), 'retry is the only control to press').toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: 'go home' }).getAttribute('href')).toBe('/');
    expect(fetch).not.toHaveBeenCalled();
  });
});
