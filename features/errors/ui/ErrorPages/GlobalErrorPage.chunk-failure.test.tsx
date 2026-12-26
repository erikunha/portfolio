import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/instrumentation-client';
import { serverErrorCore } from '@/content/server-error-core';
import { SITE_LOCALE } from '@/content/site-locale';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';
import { setupUser } from '@/tests/support/user';

const reporterLoads = vi.hoisted(() => vi.fn());

vi.mock('@/lib/errors/report-global-error.client', () => {
  reporterLoads();
  throw new Error('ChunkLoadError');
});

const DIGEST = '4d2c91aa7b30e8aa';

describe('GlobalErrorPage when the reporter chunk cannot load', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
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

  it('keeps the message, the reference, a working retry and a way home', async () => {
    const user = setupUser();
    const retry = vi.fn();
    const copy = serverErrorCore[SITE_LOCALE.en];
    const error = Object.assign(new Error('boom'), { digest: DIGEST });
    render(<GlobalErrorPage error={error} retry={retry} />, { container: document });
    await waitFor(() => expect(reporterLoads).toHaveBeenCalled());

    expect(screen.getByRole('alert').textContent).toBe(copy.message);
    expect(screen.getByText(DIGEST).tagName).toBe('CODE');
    expect(screen.getAllByRole('button'), 'retry is the only control to press').toHaveLength(1);
    await user.click(screen.getByRole('button', { name: copy.retryLabel }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: copy.home.label }).getAttribute('href')).toBe(
      copy.home.href,
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});
