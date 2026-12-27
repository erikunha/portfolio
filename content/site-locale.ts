import {
  DEFAULT_SITE_LOCALE,
  localeOfPath,
  localizedPath,
  PT_PREFIX,
  SITE_HTML_LANG,
  SITE_LOCALE,
  type SiteLocale,
} from './site-locale-core';

export {
  DEFAULT_SITE_LOCALE,
  localeOfPath,
  localizedPath,
  SITE_HTML_LANG,
  SITE_LOCALE,
  SITE_LOCALES,
  SITE_OG_LOCALE,
  type SiteLocale,
} from './site-locale-core';

const HREFLANG_X_DEFAULT = 'x-default';

export function localeAlternates(
  path: string,
  defaultLocale: SiteLocale = DEFAULT_SITE_LOCALE,
): {
  en: string;
  pt: string;
  languages: Record<string, string>;
} {
  const pair = languageSwitchPaths(path);
  const enPath = pair?.[SITE_LOCALE.en] ?? localizedPath(SITE_LOCALE.en, path);
  const ptPath = pair?.[SITE_LOCALE.pt] ?? localizedPath(SITE_LOCALE.pt, path);
  const byLocale = { [SITE_LOCALE.en]: enPath, [SITE_LOCALE.pt]: ptPath };
  return {
    en: enPath,
    pt: ptPath,
    languages: {
      [SITE_HTML_LANG[SITE_LOCALE.pt]]: ptPath,
      [SITE_HTML_LANG[SITE_LOCALE.en]]: enPath,
      [HREFLANG_X_DEFAULT]: byLocale[defaultLocale],
    },
  };
}

const LANGUAGE_PAIRS: readonly Record<SiteLocale, string>[] = [
  { [SITE_LOCALE.en]: '/', [SITE_LOCALE.pt]: '/pt' },
  { [SITE_LOCALE.en]: '/cv', [SITE_LOCALE.pt]: '/pt/cv' },
  { [SITE_LOCALE.en]: '/summary', [SITE_LOCALE.pt]: '/pt/summary' },
  { [SITE_LOCALE.en]: '/privacy', [SITE_LOCALE.pt]: '/pt/privacy' },
  { [SITE_LOCALE.en]: '/links/en', [SITE_LOCALE.pt]: '/links' },
];

export const LANGUAGE_SWITCH_NAME: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'English',
  [SITE_LOCALE.pt]: 'Português',
};

export const LOCALE_HOME_PATH: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: '/',
  [SITE_LOCALE.pt]: PT_PREFIX,
};

export function headerLanguageSwitchPaths(pathname: string): Record<SiteLocale, string> {
  const pair = languageSwitchPaths(pathname);
  if (pair) return pair;
  return { ...LOCALE_HOME_PATH, [localeOfPath(pathname)]: pathname };
}

const HOME_PATHS: ReadonlySet<string> = new Set(['/', PT_PREFIX]);

export function withSectionHash(
  pathname: string,
  paths: Record<SiteLocale, string>,
  sectionId: string | null,
): Record<SiteLocale, string> {
  if (!sectionId || !HOME_PATHS.has(pathname)) return paths;
  return {
    [SITE_LOCALE.en]: `${paths[SITE_LOCALE.en]}#${sectionId}`,
    [SITE_LOCALE.pt]: `${paths[SITE_LOCALE.pt]}#${sectionId}`,
  };
}

export function languageSwitchPaths(pathname: string): Record<SiteLocale, string> | null {
  return (
    LANGUAGE_PAIRS.find(
      (pair) => pair[SITE_LOCALE.en] === pathname || pair[SITE_LOCALE.pt] === pathname,
    ) ?? null
  );
}
