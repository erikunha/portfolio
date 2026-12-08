import { OPENS_IN_NEW_TAB } from './company-link';
import { HIRE_ACCESSIBLE_NAME, NAV_VOCABULARY } from './nav';
import {
  localizeDecimals,
  PROFILE_FACT,
  profile,
  profilePresentation,
  YEARS_OF_EXPERIENCE,
  YEARS_OF_EXPERIENCE_LABEL,
} from './profile';
import { type HeroContent, HeroContentSchema } from './schemas';
import { localizedPath, SITE_LOCALE, type SiteLocale } from './site-locale';
import { social } from './social';

const EXTERNAL_PROTOCOL = 'https://';

// The LLM judge of this site's CI eval harness, calibrated against human labels.
// Published as the CI agreement floor in public/llms.txt and content/projects.ts.
const LLM_JUDGE_AGREEMENT_FLOOR = '0.85';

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
        value: pt ? 'US$ 500B+' : '$500B+',
        label: pt ? 'ativos de fundos, Raylu' : 'fund assets, Raylu',
      },
      {
        value: PROFILE_FACT.txPerYear,
        label: pt
          ? 'transações/ano, cashier de pagamentos, Betsson'
          : 'tx/yr, payments cashier, Betsson',
      },
      { value: '40s → <1s', label: pt ? 'API de relatórios, Venturus' : 'reporting API, Venturus' },
      {
        value: localizeDecimals(LLM_JUDGE_AGREEMENT_FLOOR, locale),
        label: pt
          ? 'piso de concordância do juiz LLM, este site'
          : 'LLM-judge agreement floor, this site',
      },
    ],
  });
};

export const heroContent: Record<SiteLocale, HeroContent> = {
  [SITE_LOCALE.en]: heroContentFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: heroContentFor(SITE_LOCALE.pt),
};

export const heroTagline = (locale: SiteLocale): string => {
  const years =
    locale === SITE_LOCALE.pt ? `mais de ${YEARS_OF_EXPERIENCE} anos` : YEARS_OF_EXPERIENCE_LABEL;
  return `${profilePresentation[locale].title} · ${years} · ${profile.technologyLine}`;
};
