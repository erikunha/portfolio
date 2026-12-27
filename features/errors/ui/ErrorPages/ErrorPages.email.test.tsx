import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteErrorPage } from '@/app/_composition/RouteErrorPage.client';
import { serverErrorPage } from '@/content/server-error-page';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { EMAIL_ADDRESS } from '@/content/social-urls';
import { GlobalErrorPage } from '@/features/errors/ui/ErrorPages/GlobalErrorPage.client';
import { setupUser } from '@/tests/support/user';

let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

const DIGEST = '4d2c91aa7b30e8aa4d2c91aa';
const PLAIN_HREF = `mailto:${EMAIL_ADDRESS}`;
const HOME_PATHS: Record<SiteLocale, string> = { en: '/', pt: '/pt' };
const SENTENCE_NAMES: Record<SiteLocale, [string, string, string]> = {
  en: ['Try again', 'open my CV as a PDF', 'go home'],
  pt: ['Tente de novo', 'abra meu CV em PDF', 'vá para o início'],
};

function makeError(digest?: string): Error & { digest?: string } {
  const error: Error & { digest?: string } = new Error('boom');
  if (digest) error.digest = digest;
  return error;
}

const SCREENS = {
  route: (digest?: string) => render(<RouteErrorPage error={makeError(digest)} retry={vi.fn()} />),
  global: (digest?: string) =>
    render(<GlobalErrorPage error={makeError(digest)} retry={vi.fn()} />, { container: document }),
};

const CASES = Object.values(SITE_LOCALE).flatMap((locale) =>
  (['route', 'global'] as const).map((surface) => [surface, locale] as const),
);

describe.each(CASES)('the %s error screen in %s', (surface, locale) => {
  const copy = serverErrorPage[locale];
  const emailLink = () => screen.getByRole('link', { name: EMAIL_ADDRESS });

  beforeEach(() => {
    pathname = HOME_PATHS[locale];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(async () => {
    await act(() => vi.dynamicImportSettled());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('offers the site email as a labelled link', () => {
    SCREENS[surface]();
    expect(emailLink().getAttribute('href')).toBe(PLAIN_HREF);
    expect(emailLink().parentElement?.textContent).toBe(`${copy.mailLabel} ${EMAIL_ADDRESS}`);
  });

  it('reaches the email after the three ways out in the sentence', async () => {
    const user = setupUser();
    const [retry, cv, home] = SENTENCE_NAMES[locale];
    SCREENS[surface](DIGEST);
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: retry }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: cv }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: home }));
    await user.tab();
    expect(document.activeElement).toBe(emailLink());
  });

  it('keeps the link to the address alone when there is an error code', () => {
    SCREENS[surface](DIGEST);
    expect(emailLink().getAttribute('href')).toBe(PLAIN_HREF);
  });
});

describe.each(Object.values(SITE_LOCALE))('the global error screen code in %s', (locale) => {
  beforeEach(() => {
    pathname = HOME_PATHS[locale];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  });
  afterEach(async () => {
    await act(() => vi.dynamicImportSettled());
    vi.unstubAllGlobals();
  });

  it('is labelled and selectable as one piece', () => {
    SCREENS.global(DIGEST);
    const code = screen.getByText(DIGEST);
    expect(code.parentElement?.textContent).toBe(`${serverErrorPage[locale].refLabel} ${DIGEST}`);
    expect(code.classList.contains('select-all')).toBe(true);
  });

  it('leaves no label behind when there is no code', () => {
    SCREENS.global();
    const main = within(screen.getByRole('main'));
    expect(main.queryByText(serverErrorPage[locale].refLabel, { exact: false })).toBeNull();
    expect(main.queryByRole('code')).toBeNull();
  });
});
