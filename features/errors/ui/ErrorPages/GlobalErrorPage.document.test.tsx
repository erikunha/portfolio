import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';

let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

describe('the document the last-resort error page renders', () => {
  afterEach(() => {
    pathname = '/';
  });

  it.each([
    ['/', 'en-US'],
    ['/pt', 'pt-BR'],
  ])('has a title and a device width viewport in the head on %s', (path, lang) => {
    pathname = path;
    const markup = renderToStaticMarkup(
      <GlobalErrorPage error={new Error('boom')} retry={vi.fn()} />,
    );
    const head = markup.slice(markup.indexOf('<head>'), markup.indexOf('</head>'));

    expect(markup).toContain(`<html lang="${lang}">`);
    expect(head).toContain('<title>500 · erikunha.dev</title>');
    expect(head).toContain('<meta name="viewport" content="width=device-width, initial-scale=1"/>');
  });

  it('shows the code as large text for the eye only, above the title', () => {
    const markup = renderToStaticMarkup(
      <GlobalErrorPage error={new Error('boom')} retry={vi.fn()} />,
    );

    expect(markup).toContain('<div aria-hidden="true" class="err-code">500</div><h1');
  });
});
