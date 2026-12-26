import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverErrorCore } from '@/content/server-error-core';
import { SITE_LOCALE } from '@/content/site-locale';
import { EMAIL_ADDRESS } from '@/content/social-urls';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';
import { setupUser } from '@/tests/support/user';

const NOT_TABBABLE = '-1';

describe('the last-resort error page after a root crash', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('focuses its heading first, then tabs to retry, the way home and the email', async () => {
    const user = setupUser();
    const copy = serverErrorCore[SITE_LOCALE.en];
    render(<GlobalErrorPage error={new Error('boom')} retry={vi.fn()} />, {
      container: document,
    });
    await act(() => vi.dynamicImportSettled());
    const heading = screen.getByRole('heading', { level: 1, name: copy.code });

    expect(
      document.activeElement,
      'a screen reader user must land on the error heading, as on the 404 and route error pages',
    ).toBe(heading);
    expect(heading.getAttribute('tabindex')).toBe(NOT_TABBABLE);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: copy.retryLabel }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: copy.home.label }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: EMAIL_ADDRESS }));
  });
});
