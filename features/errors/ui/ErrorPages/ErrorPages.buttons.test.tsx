import { render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { serverErrorContent } from '@/content/server-error-detail';
import { SITE_LOCALE } from '@/content/site-locale';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const { ServerErrorMain } = await import('./ErrorPages.client');
const { GlobalErrorPage } = await import('./GlobalErrorPage.client');

describe('error page actions', () => {
  it('puts retry in the sentence as a button and the way home as a link', () => {
    render(<ServerErrorMain retry={vi.fn()} content={serverErrorContent[SITE_LOCALE.en]} />);
    const retry = screen.getByRole('button', { name: 'Try again' });
    const home = screen.getByRole('link', { name: 'go home' });
    expect(retry.getAttribute('type')).toBe('button');
    expect(retry.closest('p')).toBe(home.closest('p'));
    expect(retry.closest('p')?.textContent).toBe('Try again, open my CV as a PDF or go home.');
  });

  it('keeps the same sentence in the global error document', () => {
    const html = renderToStaticMarkup(<GlobalErrorPage error={new Error('x')} retry={vi.fn()} />);
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const body = within(document.importNode(parsed.body, true));
    const retry = body.getByRole('button', { name: 'Try again' });
    expect(retry.closest('p')?.textContent).toBe('Try again, open my CV as a PDF or go home.');
  });
});
