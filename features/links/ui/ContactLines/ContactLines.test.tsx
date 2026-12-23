import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import { COPY_FEEDBACK_RESET_MS } from '@/lib/hooks/use-copy-feedback.client';
import { ContactLines } from './ContactLines';

const PAGE_URL = 'https://www.erikunha.dev/links';

describe('ContactLines', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is a labelled section with its own heading', () => {
    render(<ContactLines locale={SITE_LOCALE.pt} url={PAGE_URL} />);
    const section = screen.getByRole('region', { name: 'contato' });
    expect(section).toHaveAttribute('data-col', 'contact');
    const heading = within(section).getByRole('heading', { level: 2, name: 'contato' });
    expect(heading?.textContent).toBe('contato');
    expect(section?.getAttribute('aria-labelledby')).toBe(heading?.id);
  });

  it('leaves the mailto row untagged, because utm on a mailto is a broken address', () => {
    render(<ContactLines locale={SITE_LOCALE.pt} url={PAGE_URL} />);
    const email = screen.getByRole('link', { name: /e-mail/i });
    expect(email?.getAttribute('href')).toMatch(/^mailto:[^?]+$/);
  });

  it('does not announce a new tab for the mailto row, and does not open one', () => {
    render(<ContactLines locale={SITE_LOCALE.en} url={PAGE_URL} />);
    const email = screen.getByRole('link', { name: /e-mail/i });
    expect(email?.textContent).not.toMatch(/new tab/i);
    expect(email?.getAttribute('target')).toBeNull();
  });

  it('offers the copy-link control as the second row, showing the page address', () => {
    const { container } = render(<ContactLines locale={SITE_LOCALE.pt} url={PAGE_URL} />);
    const rows = container.querySelectorAll('li > :is(a, button)');
    expect(rows).toHaveLength(2);
    expect(rows[1]?.tagName).toBe('BUTTON');
    expect(rows[1]?.querySelector('.links-line-host')?.textContent).toBe('erikunha.dev/links');
  });

  it.each([
    [SITE_LOCALE.pt, 'copiado', 'Falha ao copiar'],
    [SITE_LOCALE.en, 'copied', 'Copy failed'],
  ] as const)('words the copy outcome in the page language (%s)', async (locale, done, failed) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    render(<ContactLines locale={locale} url={PAGE_URL} />);
    const button = screen.getByRole('button', { name: /copiar link|copy link/i });
    const status = () => screen.getByRole('status').textContent ?? '';

    await act(async () => button.click());
    expect(status()).toContain(done);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(COPY_FEEDBACK_RESET_MS);
    });
    await act(async () => button.click());
    expect(status(), 'a failed copy says what to do next, in the page language').toContain(failed);
    expect(status()).toMatch(/endereço|address/);
  });
});
