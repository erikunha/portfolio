import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NotFound from '@/app/(en)/[...missing]/not-found';
import PtNotFound from '@/app/(pt)/pt/[...missing]/not-found';
import { errorsContent } from '@/content/errors';
import { SITE_LOCALE } from '@/content/site-locale';

const pathnameMock = vi.fn<() => string | null>();

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => pathnameMock(),
}));

describe('404 page names the path the visitor asked for', () => {
  beforeEach(() => {
    pathnameMock.mockReset();
  });

  it('prints the requested path after its label', () => {
    pathnameMock.mockReturnValue('/no/such/page');
    render(<NotFound />);
    expect(screen.getByText('/no/such/page').parentElement?.textContent).toBe(
      'You asked for: /no/such/page',
    );
  });

  it('prints the pt path with the pt label', () => {
    pathnameMock.mockReturnValue('/pt/nada');
    render(<PtNotFound />);
    expect(screen.getByText('/pt/nada').parentElement?.textContent).toBe('Você pediu: /pt/nada');
  });

  it('decodes an encoded path and shows it as plain text, never as markup', () => {
    pathnameMock.mockReturnValue('/%3Cb%3Ex%3C%2Fb%3E');
    render(<NotFound />);
    expect(screen.getByText('/<b>x</b>').children).toHaveLength(0);
  });

  it('keeps a malformed escape readable instead of throwing', () => {
    pathnameMock.mockReturnValue('/bad%E0%A4%A');
    render(<NotFound />);
    expect(screen.getByText('/bad%E0%A4%A')).not.toBeNull();
  });

  it('shortens a very long path so the line stays inside the viewport', () => {
    pathnameMock.mockReturnValue(`/${'a'.repeat(500)}`);
    render(<NotFound />);
    const text = screen.getByText(/^\/a+\.\.\.$/).textContent ?? '';
    expect(text.length).toBeLessThan(100);
  });

  it('falls back to the generic route when the router gives no path', () => {
    pathnameMock.mockReturnValue(null);
    render(<NotFound />);
    expect(screen.getByText('<requested address>')).not.toBeNull();
  });

  it('keeps the fallback path in content, one per language', () => {
    expect(errorsContent[SITE_LOCALE.en].notFound.pathFallback).toBe('<requested address>');
    expect(errorsContent[SITE_LOCALE.pt].notFound.pathFallback).toBe('<endereço pedido>');
  });

  it.each([
    [NotFound, '<code>&lt;requested address&gt;</code>'],
    [PtNotFound, '<code>&lt;endereço pedido&gt;</code>'],
  ])('writes the placeholder as escaped text in the server HTML', (Page, line) => {
    pathnameMock.mockReturnValue(null);
    expect(renderToStaticMarkup(<Page />)).toContain(line);
  });
});
