import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverErrorContent } from '@/content/server-error-detail';
import { SITE_LOCALE } from '@/content/site-locale';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';

vi.mock('@/features/errors/ui/ErrorPages/GlobalErrorBody.client', () => {
  throw new Error('ChunkLoadError');
});

const NOT_TABBABLE = '-1';

describe('the last-resort error page after a root crash', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('moves focus to its heading while the body chunk loads and after it fails', async () => {
    const copy = serverErrorContent[SITE_LOCALE.en];
    render(<GlobalErrorPage error={new Error('boom')} retry={vi.fn()} />, {
      container: document,
    });
    const heading = screen.getByRole('heading', { level: 1, name: copy.code });

    expect(
      document.activeElement,
      'a screen reader user must land on the error heading, as on the 404 and route error pages',
    ).toBe(heading);
    expect(heading.getAttribute('tabindex')).toBe(NOT_TABBABLE);

    await waitFor(() => expect(heading.isConnected).toBe(false));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('heading', { level: 1, name: copy.code }),
      ),
    );
  });
});
