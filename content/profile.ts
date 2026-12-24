import { FACT_SEPARATOR } from './fact-separator';
import { perfReceipts } from './perf-receipts';
import {
  HEADLINE_TITLE,
  HEADLINE_TITLE_PT,
  PROFILE_TITLE,
  PROFILE_TITLE_PT,
} from './profile-title';
import { ContextFactsSchema, type Profile, ProfileSchema } from './schemas';
import { SITE_LOCALE, type SiteLocale } from './site-locale';
import { social } from './social';

export const YEARS_OF_EXPERIENCE = 8;
export const YEARS_OF_EXPERIENCE_LABEL = `${YEARS_OF_EXPERIENCE}+ years`;

export const PROFILE_FACT = {
  txPerYear: '40M+',
  groupRevenue: '€1.197B',
  peakMau: '10M+',
  labsDelivered: '2.1M+',
  bankingClients: '24.2M',
} as const;

const DECIMAL_POINT_PATTERN = /(\d)\.(\d)/g;
const PT_DECIMAL_SEPARATOR = ',';

export const localizeDecimals = (text: string, locale: SiteLocale): string =>
  locale === SITE_LOCALE.pt
    ? text.replace(DECIMAL_POINT_PATTERN, `$1${PT_DECIMAL_SEPARATOR}$2`)
    : text;

export const FUNDS_SERVED = 50;
export const ASSETS_UNDER_MANAGEMENT_BILLIONS = 500;
export const FUNDS_PHRASE = `${FUNDS_SERVED}+ funds holding $${ASSETS_UNDER_MANAGEMENT_BILLIONS}B+ in assets`;
export const RAYLU_FRONTEND_SCOPE =
  "the frontend platform behind a private-markets product's data-dense pages";
export const RAYLU_BUILT_CLAIM = `built, with one other engineer, ${RAYLU_FRONTEND_SCOPE}`;
export const RAYLU_SCREENS_CLAIM =
  'rebuilt the four main list screens investors work in, in Next.js, React and TypeScript on TanStack Table and Query, over Fastify, TypeORM and PostgreSQL';
export const RAYLU_SCREENS_CLAIM_PT =
  'reconstruí as quatro principais telas de listagem em que os investidores trabalham, em Next.js, React e TypeScript com TanStack Table e Query, sobre Fastify, TypeORM e PostgreSQL';

const profileFields = ProfileSchema.parse({
  fullName: 'Erik Henrique Alves Cunha',
  displayName: 'Erik Cunha',
  title: PROFILE_TITLE,
  stackLine: 'TypeScript, Python, Node.js, PostgreSQL, MongoDB, React, Next.js, Angular, AWS',
  aiLine: 'LLM Systems, Evals, Agents, RAG, LangChain, LangGraph, LangSmith',
  country: 'Brazil',
  city: 'São Paulo',
  timezone: 'UTC-3',
  availability: `open to relocation${FACT_SEPARATOR}any timezone overlap`,
  currentEmployer: {
    name: 'Raylu',
    url: 'https://raylu.ai',
    contextFacts: ['AI deal origination', 'private markets'],
  },
  languages: [
    {
      code: 'pt',
      label: 'PT-BR',
      name: 'Portuguese',
      level: 'native',
    },
    {
      code: 'en',
      label: 'EN',
      name: 'English',
      level: 'C1',
    },
    {
      code: 'es',
      label: 'ES',
      name: 'Spanish',
      level: 'B1',
    },
    {
      code: 'fr',
      label: 'FR',
      name: 'French',
      level: 'A2',
    },
  ],
  actions: [
    {
      label: 'GitHub ↗',
      href: social.github,
    },
  ],
});

const STACK_ITEM_SEPARATOR = ', ';
const stackItems = profileFields.stackLine.split(STACK_ITEM_SEPARATOR);
const aiItems = profileFields.aiLine.split(STACK_ITEM_SEPARATOR);

export const profileStack = {
  all: [...stackItems, ...aiItems],
  core: stackItems,
  ai: aiItems,
};

export const profile: Profile = {
  ...profileFields,
  technologyLine: [profileFields.stackLine, profileFields.aiLine].join(FACT_SEPARATOR),
};

const META_FOCUS: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: `${YEARS_OF_EXPERIENCE_LABEL} of production software. LLM systems, evals, agents, RAG. TypeScript, Python, Node.js, React`,
  [SITE_LOCALE.pt]: `mais de ${YEARS_OF_EXPERIENCE} anos em produção. LLM, avaliações, agentes, RAG. TypeScript, Python, Node.js, React`,
};

const LOGISTICS_PT = `aberto a relocação${FACT_SEPARATOR}qualquer sobreposição de fuso`;

const WORKING_LANGUAGE_LEVELS: readonly string[] = ['native', 'C2', 'C1'];

export type ProfilePresentation = {
  title: string;
  headline: string;
  country: string;
  availability: string;
  employerContextFacts: readonly string[];
  employerContext: string;
  workingLanguageLine: string;
  languagesLine: string;
  languageLevelsLine: string;
  location: string;
  tagline: string;
  summary: string;
  pageTitle: string;
  metaDescription: string;
};

const presentation = (locale: SiteLocale): ProfilePresentation => {
  const pt = locale === SITE_LOCALE.pt;
  const title = pt ? PROFILE_TITLE_PT : profile.title;
  const headline = pt ? HEADLINE_TITLE_PT : HEADLINE_TITLE;
  const country = pt ? 'Brasil' : profile.country;
  const availability = pt ? LOGISTICS_PT : profile.availability;
  const employerContextFacts = pt
    ? ContextFactsSchema.parse(['originação de negócios com IA', 'mercados privados'])
    : profile.currentEmployer.contextFacts;
  const employerContext = employerContextFacts.join(FACT_SEPARATOR);
  const levelWord = (level: string) => (pt && level === 'native' ? 'nativo' : level);
  const languageCell = (label: string, level: string) => `${label} ${levelWord(level)}`;
  const workingLanguageLine = profile.languages
    .filter((language) => WORKING_LANGUAGE_LEVELS.includes(language.level))
    .map((language) => languageCell(language.label, language.level))
    .join(FACT_SEPARATOR);
  const languagesLine = profile.languages
    .map((language) => `${language.label} (${levelWord(language.level)})`)
    .join(FACT_SEPARATOR);
  const languageLevelsLine = profile.languages
    .map((language) => languageCell(language.label, language.level))
    .join(FACT_SEPARATOR);
  const location = `${country} · ${profile.timezone} · ${availability}`;
  const tagline = `${title} · ${profile.technologyLine}`;
  const summary = `${title}. ${location}. ${profile.currentEmployer.name}: ${employerContext}.`;
  const metaDescription = `${headline}, ${META_FOCUS[locale]}. ${country}${FACT_SEPARATOR}${profile.timezone}${FACT_SEPARATOR}${availability.split(FACT_SEPARATOR)[0]}.`;
  return {
    title,
    headline,
    country,
    availability,
    employerContextFacts,
    employerContext,
    workingLanguageLine,
    languagesLine,
    languageLevelsLine,
    location,
    tagline,
    summary,
    pageTitle: `${profile.displayName} · ${headline}`,
    metaDescription,
  };
};

export const profilePresentation: Record<SiteLocale, ProfilePresentation> = {
  [SITE_LOCALE.en]: presentation(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: presentation(SITE_LOCALE.pt),
};

const englishPresentation = profilePresentation[SITE_LOCALE.en];

export const profileLocation = englishPresentation.location;

export const formatLanguages = (languages: typeof profile.languages) =>
  languages.map((language) => `${language.label} (${language.level})`).join(FACT_SEPARATOR);

export const profileLanguageLine = englishPresentation.languageLevelsLine;
export const profileSummary = englishPresentation.summary;
export const profilePageTitle = englishPresentation.pageTitle;
export const profileMetaDescription = englishPresentation.metaDescription;

const perfReceiptFor = (metric: string) => {
  const receipt = perfReceipts[SITE_LOCALE.en].find((entry) => entry.metric === metric);
  if (!receipt) throw new Error(`profile: unknown perf receipt "${metric}"`);
  return receipt;
};

export const receiptDelta = (metric: string): string => perfReceiptFor(metric).delta;

export const receiptDisplayValue = (metric: string): string => {
  const { displayValue } = perfReceiptFor(metric);
  if (!displayValue) throw new Error(`profile: perf receipt "${metric}" has no display value`);
  return displayValue;
};
