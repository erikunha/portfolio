import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactContent } from '@/content/contact';
import { SITE_LOCALE } from '@/content/site-locale';
import { ErrorBoundary } from './ErrorBoundary.client';

const WARNING = {
  [SITE_LOCALE.en]: 'What you typed and the answers on screen will not be kept.',
  [SITE_LOCALE.pt]: 'O que foi digitado e as respostas na tela não serão mantidos.',
};

function Broken(): never {
  throw new Error('section broke');
}

describe('a broken section that offers a reload', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'says what the reload throws away, in the words of the time zone panel (%s)',
    (locale) => {
      render(
        <ErrorBoundary locale={locale}>
          <Broken />
        </ErrorBoundary>,
      );

      expect(screen.getByRole('alert').textContent).toContain(WARNING[locale]);
      expect(contactContent[locale].timezone.stale).toContain(WARNING[locale]);
    },
  );
});
