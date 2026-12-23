import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteErrorPage } from '@/app/_composition/RouteErrorPage.client';
import { serverErrorContent } from '@/content/server-error-detail';
import { SITE_LOCALE } from '@/content/site-locale';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';
import { setupUser } from '@/tests/support/user';

const retryLabel = serverErrorContent[SITE_LOCALE.en].retryLabel;

function props() {
  return { error: new Error('boom'), retry: vi.fn(), reset: vi.fn() };
}

describe('error pages recover through retry', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('global error page calls retry and never reset, before and after its body loads', async () => {
    const user = setupUser();
    const handlers = props();
    const frame = document.body.appendChild(document.createElement('iframe'));
    const page = frame.contentDocument as Document;
    render(<GlobalErrorPage {...handlers} />, { container: page });
    const view = within(page.documentElement);
    const fallbackRetry = view.getByRole('button', { name: retryLabel });
    fallbackRetry.click();
    expect(handlers.retry, 'the static fallback').toHaveBeenCalledTimes(1);
    await waitFor(() => expect(fallbackRetry.isConnected).toBe(false));
    await user.click(view.getByRole('button', { name: retryLabel }));
    expect(handlers.retry, 'the loaded body').toHaveBeenCalledTimes(2);
    expect(handlers.reset).not.toHaveBeenCalled();
    cleanup();
    frame.remove();
  });

  it('route error page calls retry and never reset', async () => {
    const user = setupUser();
    const handlers = props();
    render(<RouteErrorPage {...handlers} />);
    await user.click(screen.getByRole('button', { name: retryLabel }));
    expect(handlers.retry).toHaveBeenCalledTimes(1);
    expect(handlers.reset).not.toHaveBeenCalled();
  });
});
