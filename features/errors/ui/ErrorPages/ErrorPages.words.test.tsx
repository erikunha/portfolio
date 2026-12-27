import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorsContent } from '@/content/errors';
import { SITE_LOCALES } from '@/content/site-locale';
import { ServerErrorMain } from './ErrorPages.client';
import { NotFoundPage } from './NotFoundPage';

const pathnameMock = vi.fn<() => string | null>(() => '/nothing');

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => pathnameMock(),
}));

const heading = () => screen.getByRole('heading', { level: 1 });

afterEach(() => {
  document.title = '';
  pathnameMock.mockReset();
  pathnameMock.mockReturnValue('/nothing');
});

describe.each(SITE_LOCALES)('the error said in words, %s', (locale) => {
  const { notFound, serverError } = errorsContent[locale];

  it('describes the 404 heading with the error it is', () => {
    render(<NotFoundPage locale={locale} />);

    expect(heading()).toHaveAccessibleDescription(notFound.codeLabel);
  });

  it('describes the 500 heading with the error, then the lost text warning, without a live alert', () => {
    render(<ServerErrorMain content={serverError} retry={vi.fn()} />);

    expect(heading()).toHaveAccessibleDescription(
      `${serverError.codeLabel} ${serverError.warning}`,
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('titles the document of the 500 page and gives the old title back', () => {
    document.title = 'the page that broke';
    const { unmount } = render(<ServerErrorMain content={serverError} retry={vi.fn()} />);
    expect(document.title).toBe(serverError.metaTitle);

    unmount();

    expect(document.title).toBe('the page that broke');
  });

  it('says a plain sentence in place of the address before the address is known', () => {
    pathnameMock.mockImplementation(() => {
      throw new Promise<never>(() => undefined);
    });

    const html = renderToStaticMarkup(<NotFoundPage locale={locale} />);

    expect(html).toContain(notFound.askedFallback);
    expect(html).not.toContain(notFound.askedLabel);
  });
});
