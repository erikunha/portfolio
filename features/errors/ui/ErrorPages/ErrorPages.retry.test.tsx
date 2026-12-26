import { render, screen } from '@testing-library/react';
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

  it('global error page calls retry and never reset', async () => {
    const user = setupUser();
    const handlers = props();
    render(<GlobalErrorPage {...handlers} />, { container: document });
    await user.click(screen.getByRole('button', { name: retryLabel }));
    expect(handlers.retry).toHaveBeenCalledTimes(1);
    expect(handlers.reset).not.toHaveBeenCalled();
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
