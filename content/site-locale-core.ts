export const SITE_LOCALE = { en: 'en', pt: 'pt' } as const;

export type SiteLocale = (typeof SITE_LOCALE)[keyof typeof SITE_LOCALE];

export const SITE_LOCALES: readonly SiteLocale[] = [SITE_LOCALE.en, SITE_LOCALE.pt];

export const DEFAULT_SITE_LOCALE: SiteLocale = SITE_LOCALE.en;

export const SITE_HTML_LANG = {
  [SITE_LOCALE.en]: 'en-US',
  [SITE_LOCALE.pt]: 'pt-BR',
} as const satisfies Record<SiteLocale, string>;

export const SITE_OG_LOCALE = {
  [SITE_LOCALE.en]: 'en_US',
  [SITE_LOCALE.pt]: 'pt_BR',
} as const satisfies Record<SiteLocale, string>;

export function localizedPath(locale: SiteLocale, path: string): string {
  if (locale === SITE_LOCALE.en) return path;
  if (path === '/') return '/pt';
  if (path.startsWith('/#')) return `/pt${path.slice(1)}`;
  return `/pt${path}`;
}

export const PT_PREFIX = '/pt';

export function localeOfPath(pathname: string | null): SiteLocale {
  if (pathname === PT_PREFIX || pathname?.startsWith(`${PT_PREFIX}/`)) return SITE_LOCALE.pt;
  return SITE_LOCALE.en;
}
