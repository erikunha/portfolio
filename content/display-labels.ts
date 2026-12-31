import { profileStack } from './profile';
import { CONFIDENTIAL_COMPANY } from './schemas';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

export const engineeringAreas = {
  [SITE_LOCALE.en]: ['FRONTEND', 'BACKEND', 'Applied AI'],
  [SITE_LOCALE.pt]: ['FRONTEND', 'BACKEND', 'IA aplicada'],
} as const;

const CONFIDENTIAL_PT = 'Confidencial';

const RECEIPT_METRIC_PT: Record<string, string> = {
  API_LATENCY: 'LATÊNCIA_API',
  BUNDLE_CSS: 'CSS_DO_BUNDLE',
  INITIAL_LOAD: 'CARGA_INICIAL',
  CONVERSION: 'CONVERSÃO',
  RELEASE_TIME: 'TEMPO_RELEASE',
};

const CREDENTIAL_KEY_PT: Record<string, string> = {
  ANGULAR_DEVELOPER: 'DESENVOLVEDOR_ANGULAR',
  ENGLISH: 'INGLÊS',
  INTL_DEGREE: 'DIPLOMA_INTERNACIONAL',
  MBA_AI_ENG: 'MBA_ENG_IA',
  CO_OP_DIPLOMA: 'DIPLOMA_CO_OP',
  BS_INFO_SYSTEMS: 'BACHARELADO_SI',
};

export const credentialKeyLabel = (locale: SiteLocale, key: string): string =>
  locale === SITE_LOCALE.pt ? (CREDENTIAL_KEY_PT[key] ?? key) : key;

const AI_TERM_PT: Record<string, string> = {
  'LLM Systems': 'Sistemas de LLM',
  Agents: 'Agentes',
};

export const receiptMetricLabel = (locale: SiteLocale, metric: string): string =>
  locale === SITE_LOCALE.pt ? (RECEIPT_METRIC_PT[metric] ?? metric) : metric;

export const companyLabel = (locale: SiteLocale, company: string): string => {
  if (locale !== SITE_LOCALE.pt) return company;
  return company
    .replace(CONFIDENTIAL_COMPANY, CONFIDENTIAL_PT)
    .replace(CONFIDENTIAL_COMPANY.toUpperCase(), CONFIDENTIAL_PT.toUpperCase());
};

const aiItemsFor = (locale: SiteLocale): string[] =>
  locale === SITE_LOCALE.pt
    ? profileStack.ai.map((item) => AI_TERM_PT[item] ?? item)
    : profileStack.ai;

export const aiStack: Record<SiteLocale, string[]> = {
  [SITE_LOCALE.en]: aiItemsFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: aiItemsFor(SITE_LOCALE.pt),
};

export const technologyLine = (locale: SiteLocale, separator: string): string =>
  [profileStack.core.join(', '), aiStack[locale].join(', ')].join(separator);
