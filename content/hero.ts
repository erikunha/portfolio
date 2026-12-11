import { OPENS_IN_NEW_TAB } from './company-link';
import { FACT_SEPARATOR } from './fact-separator';
import { HIRE_ACCESSIBLE_NAME, NAV_VOCABULARY } from './nav';
import { perfReceipts } from './perf-receipts';
import {
  localizeDecimals,
  profile,
  profilePresentation,
  YEARS_OF_EXPERIENCE,
  YEARS_OF_EXPERIENCE_LABEL,
} from './profile';
import { type HeroContent, HeroContentSchema } from './schemas';
import { localizedPath, SITE_LOCALE, type SiteLocale } from './site-locale';
import { social } from './social';

const EXTERNAL_PROTOCOL = 'https://';
const NO_BREAK_SPACE = '\u00a0';

// The LLM judge of this site's CI eval harness, calibrated against human labels.
// Published as the CI agreement floor in public/llms.txt and content/projects.ts.
const LLM_JUDGE_AGREEMENT_FLOOR = '0.85';

const receiptDelta = (locale: SiteLocale, metric: string): string => {
  const delta = perfReceipts[locale].find((receipt) => receipt.metric === metric)?.delta;
  if (!delta) throw new Error(`hero: perf receipt "${metric}" has no delta`);
  return delta;
};

const heroContentFor = (locale: SiteLocale): HeroContent => {
  const pt = locale === SITE_LOCALE.pt;
  return HeroContentSchema.parse({
    locationLabel: pt ? 'LOCAL:' : 'LOC:',
    employerLabel: pt ? 'AGORA:' : 'NOW:',
    languageLabel: pt ? 'IDIOMA:' : 'LANG:',
    statsLabel: pt ? 'Números-chave' : 'Key numbers',
    hire: {
      label: NAV_VOCABULARY[locale].hire,
      href: social.linkedin,
      accessibleLabel: HIRE_ACCESSIBLE_NAME[locale],
    },
    actions: [
      ...profile.actions,
      { label: pt ? 'VER_CV' : 'VIEW_CV', href: localizedPath(locale, '/cv'), hiddenOnWide: true },
      { label: pt ? 'RESUMO_30S' : '30S_SUMMARY', href: localizedPath(locale, '/summary') },
    ].map((action) => ({
      ...action,
      accessibleLabel: action.href.startsWith(EXTERNAL_PROTOCOL)
        ? `${action.label}, ${OPENS_IN_NEW_TAB[locale]}`
        : action.label,
      external: action.href.startsWith(EXTERNAL_PROTOCOL),
    })),
    stats: [
      {
        value: pt ? `2,5s →${NO_BREAK_SPACE}1,3s` : `2.5s →${NO_BREAK_SPACE}1.3s`,
        label: `LCP, −49%,${NO_BREAK_SPACE}Raylu`,
      },
      {
        value: receiptDelta(locale, 'CONVERSION'),
        label: pt ? 'conversão, Grupo SBF' : 'conversion, Grupo SBF',
      },
      {
        value: '40s → <2s',
        label: pt ? 'tempo de consulta ao banco, −95%' : 'database query time, −95%',
      },
      {
        value: localizeDecimals(LLM_JUDGE_AGREEMENT_FLOOR, locale),
        label: pt ? 'juiz LLM, piso de concordância' : 'LLM-judge minimum agreement',
      },
    ],
  });
};

export const heroContent: Record<SiteLocale, HeroContent> = {
  [SITE_LOCALE.en]: heroContentFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: heroContentFor(SITE_LOCALE.pt),
};

export const heroAvailability = (locale: SiteLocale): string =>
  profilePresentation[locale].availability.split(FACT_SEPARATOR)[0] ?? '';

export const heroTagline = (locale: SiteLocale): string => {
  const years =
    locale === SITE_LOCALE.pt ? `mais de ${YEARS_OF_EXPERIENCE} anos` : YEARS_OF_EXPERIENCE_LABEL;
  return `${profilePresentation[locale].title} · ${years} · ${profile.technologyLine}`;
};
