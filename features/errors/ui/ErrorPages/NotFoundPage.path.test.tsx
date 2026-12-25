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

  it('prints the requested path in the command and in the shell error', () => {
    pathnameMock.mockReturnValue('/no/such/page');
    render(<NotFound />);
    expect(screen.getByText(/^cd /).textContent).toContain('cd /no/such/page');
    expect(screen.getByText(/^bash: /).textContent).toContain(
      'bash: /no/such/page: no such file or directory',
    );
    expect(screen.queryByText(/<requested address>/)).toBeNull();
  });

  it('prints the pt path with the pt error text', () => {
    pathnameMock.mockReturnValue('/pt/nada');
    render(<PtNotFound />);
    expect(screen.getByText(/^cd /).textContent).toContain('cd /pt/nada');
    expect(screen.getByText(/^bash: /).textContent).toContain(
      'bash: /pt/nada: arquivo ou diretório inexistente',
    );
  });

  it('decodes an encoded path and shows it as plain text, never as markup', () => {
    pathnameMock.mockReturnValue('/%3Cb%3Ex%3C%2Fb%3E');
    render(<NotFound />);
    const command = screen.getByText(/^cd /);
    expect(command.textContent).toContain('cd /<b>x</b>');
    expect(command.children).toHaveLength(0);
  });

  it('keeps a malformed escape readable instead of throwing', () => {
    pathnameMock.mockReturnValue('/bad%E0%A4%A');
    render(<NotFound />);
    expect(screen.getByText(/^cd /).textContent).toContain('cd /bad%E0%A4%A');
  });

  it('shortens a very long path so the panel stays inside the viewport', () => {
    pathnameMock.mockReturnValue(`/${'a'.repeat(500)}`);
    render(<NotFound />);
    const text = screen.getByText(/^cd /).textContent ?? '';
    expect(text.length).toBeLessThan(300);
    expect(text).toContain('...');
  });

  it('falls back to the generic route when the router gives no path', () => {
    pathnameMock.mockReturnValue(null);
    render(<NotFound />);
    expect(screen.getByText(/bash: <requested address>: no such file or directory/)).not.toBeNull();
  });

  it('keeps the fallback path in content, one per language', () => {
    expect(errorsContent[SITE_LOCALE.en].notFound.pathFallback).toBe('<requested address>');
    expect(errorsContent[SITE_LOCALE.pt].notFound.pathFallback).toBe('<endereço pedido>');
  });

  it.each([
    [NotFound, 'bash: &lt;requested address&gt;: no such file or directory'],
    [PtNotFound, 'bash: &lt;endereço pedido&gt;: '],
  ])('writes the placeholder as escaped text in the server HTML', (Page, line) => {
    pathnameMock.mockReturnValue(null);
    expect(renderToStaticMarkup(<Page />)).toContain(line);
  });
});
