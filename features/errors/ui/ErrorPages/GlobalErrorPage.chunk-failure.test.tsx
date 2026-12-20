import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverErrorContent } from '@/content/server-error-detail';
import { SITE_LOCALE } from '@/content/site-locale';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';
import { setupUser } from '@/tests/support/user';

vi.mock('@/features/errors/ui/ErrorPages/GlobalErrorBody.client', () => {
  throw new Error('ChunkLoadError');
});

describe('GlobalErrorPage when its body chunk cannot load', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps a readable page with a working retry and a way home', async () => {
    const user = setupUser();
    const retry = vi.fn();
    const copy = serverErrorContent[SITE_LOCALE.en];
    render(<GlobalErrorPage error={new Error('boom')} retry={retry} />, { container: document });
    const fallbackRetry = screen.getByRole('button', { name: copy.retryLabel });
    await waitFor(() => expect(fallbackRetry.isConnected).toBe(false));

    expect(
      screen.getByText(copy.message),
      'a failed body chunk must leave the last-resort page readable',
    ).not.toBeNull();
    expect(screen.queryByText(copy.bootRender, { exact: false })).toBeNull();
    await user.click(screen.getByRole('button', { name: copy.retryLabel }));
    expect(retry, 'retry must reach the router retry without the body chunk').toHaveBeenCalledTimes(
      1,
    );
    expect(screen.getByRole('link', { name: copy.home.label }).getAttribute('href')).toBe(
      copy.home.href,
    );
  });
});
