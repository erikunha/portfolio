import { z } from 'zod';
import { communityEvent, communityRoleSentence } from './community';
import {
  credentialSchemaOrg,
  credentials,
  institutionAddress,
  SCHEMA_CREDENTIAL_CATEGORY,
} from './credentials';
import { education } from './education';
import { TIKTOK_URL, YOUTUBE_CHANNEL_URL } from './links';
import {
  localizeDecimals,
  profile,
  profilePresentation,
  profileSummary,
  receiptDelta,
  YEARS_OF_EXPERIENCE,
  YEARS_OF_EXPERIENCE_LABEL,
} from './profile';
import type { Credential, Education } from './schemas';
import { SITE_HTML_LANG, SITE_LOCALE, type SiteLocale } from './site-locale';
import { social } from './social';
import { PHONE_NUMBER } from './social-urls';

export const isCompletedEducation = (entry: Education) => entry.expectedCompletion === null;

export const isSchemaCredential = (entry: Credential) => entry.label in credentialSchemaOrg;

export const OG_IMAGE_PATHS: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: '/og.png',
  [SITE_LOCALE.pt]: '/og-pt.png',
};
export const OG_IMAGE_PATH = OG_IMAGE_PATHS[SITE_LOCALE.en];
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

export function ogImage(alt: string, locale: SiteLocale = SITE_LOCALE.en) {
  return { url: OG_IMAGE_PATHS[locale], width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt };
}

export const PERSON_ID = `${social.site}/#person`;
const WEBSITE_ID = `${social.site}/#website`;

export const PERSON_SAME_AS: readonly string[] = [
  social.linkedin,
  social.github,
  YOUTUBE_CHANNEL_URL,
  TIKTOK_URL,
];

export const personSchema = {
  '@context': 'https://schema.org',
  '@type': 'Person',
  '@id': PERSON_ID,
  name: profile.fullName,
  alternateName: profile.displayName,
  jobTitle: profile.title,
  url: social.site,
  image: `${social.site}${OG_IMAGE_PATH}`,
  email: social.email,
  telephone: PHONE_NUMBER,
  knowsLanguage: profile.languages.map((language) => ({
    '@type': 'Language',
    name: language.name,
    alternateName: language.level,
  })),
  nationality: { '@type': 'Country', name: profile.country },
  address: {
    '@type': 'PostalAddress',
    addressLocality: profile.city,
    addressRegion: 'São Paulo',
    addressCountry: 'BR',
  },
  sameAs: PERSON_SAME_AS,
  worksFor: {
    '@type': 'Organization',
    name: profile.currentEmployer.name,
    url: profile.currentEmployer.url,
  },
  description: `${profileSummary} ${YEARS_OF_EXPERIENCE_LABEL} across regulated industries. Track record: ${receiptDelta('API_LATENCY')} API latency, ${receiptDelta('BUNDLE_CSS')} CSS bundle, ${receiptDelta('TTI')} TTI.`,
  knowsAbout: [
    'LLM Engineering',
    'LLM Evaluation',
    'LLM-as-Judge Calibration',
    'Model Context Protocol (MCP)',
    'Prompt-Injection Defense',
    'Agent Orchestration',
    'Retrieval-Augmented Generation (RAG)',
    'Generative AI',
    'Multi-Agent Orchestration',
    'AI Application Architecture',
    'Anthropic Claude',
    'Prompt Engineering',
    'Prompt Caching',
    'Streaming LLM Responses',
    'Function Calling',
    'Context Window Management',
    'LLM Cost Optimization',
    'AI Evaluation',
    'LangChain',
    'LangGraph',
    'LangSmith',
    'TypeScript',
    'TypeScript Strict Mode',
    'React 19',
    'React Server Components',
    'Next.js App Router',
    'Angular',
    'RxJS',
    'NgRx',
    'StencilJS',
    'Web Components',
    'Vue.js',
    'React Native',
    'SSR/SSG',
    'Micro-Frontend Architecture',
    'Node.js',
    'Express.js',
    'REST API Design',
    'WebSocket',
    'Python',
    'Docker',
    'AWS',
    'Amazon S3',
    'CloudFront',
    'PostgreSQL',
    'MongoDB',
    'Redis',
    'SQL',
    'Rate Limiting Architecture',
    'Backend for Frontend (BFF)',
    'Nx Monorepo',
    'Component-Driven Architecture',
    'PCI-DSS Systems',
    'Financial Technology',
    'Private Markets Technology',
    'AI-native SaaS',
    'Banking Technology',
    'E-commerce Platforms',
    'EdTech',
    'Performance Engineering',
    'Core Web Vitals',
    'Web Accessibility (WCAG 2.2 AA)',
    'ARIA',
    'CI/CD Pipelines',
    'GitHub Actions',
    'Playwright',
    'Jest',
    'React Testing Library',
    'MSW',
    'JavaScript (ES6+)',
    'Fastify',
    'TypeORM',
    'MS SQL Server',
    'Vercel AI SDK',
    'Vercel AI Gateway',
    'Zod',
    'Langfuse',
    'OpenTelemetry',
    'TanStack Table',
    'TanStack Query',
    'Plate',
    'Tailwind CSS',
    'Radix UI',
    'styled-components',
    'Redux Toolkit',
    'Incremental Static Regeneration (ISR)',
    'Internationalization (i18n)',
    'Storybook',
    'Chromatic',
    'Vitest',
    'WireMock',
    'Stryker Mutation Testing',
    'Electron',
    'Sentry',
    'NGINX',
    'Jenkins',
    'Vercel',
    'JSON:API',
    'Webhooks',
    'ETL Pipelines',
    'Technical SEO',
    'Progressive Web Apps (PWA)',
    'Husky',
    'ESLint',
  ],
  hasOccupation: {
    '@type': 'Occupation',
    name: profile.title,
    occupationLocation: { '@type': 'Country', name: profile.country },
    skills:
      'TypeScript, JavaScript, Python, React, Next.js, Angular, Node.js, Fastify, PostgreSQL, MongoDB, Redis, LLM Systems and Evaluation, Agents, RAG, LangChain, LangGraph, LangSmith, Vercel AI SDK, Tailwind CSS, Playwright, PCI-DSS, AWS, Docker, GitHub Actions, Performance Engineering',
    experienceRequirements: YEARS_OF_EXPERIENCE_LABEL,
  },
  alumniOf: education[SITE_LOCALE.en].filter(isCompletedEducation).map((entry) => ({
    '@type': 'CollegeOrUniversity',
    name: entry.institution,
    address: {
      '@type': 'PostalAddress',
      addressLocality: institutionAddress[entry.id]?.locality,
      addressCountry: institutionAddress[entry.id]?.country,
    },
  })),
  hasCredential: credentials.filter(isSchemaCredential).map((entry) => ({
    '@type': 'EducationalOccupationalCredential',
    name: credentialSchemaOrg[entry.label]?.name,
    credentialCategory: SCHEMA_CREDENTIAL_CATEGORY,
    recognizedBy: { '@type': 'Organization', name: credentialSchemaOrg[entry.label]?.issuer },
  })),
  memberOf: {
    '@type': 'Organization',
    name: 'DevOpsDays Campinas',
    url: communityEvent[SITE_LOCALE.en].link.href,
    description: `Conference co-organizer, ${communityEvent[SITE_LOCALE.en].year}. ${communityRoleSentence}`,
  },
} as const;

const personDescriptionPt = localizeDecimals(
  `${profilePresentation[SITE_LOCALE.pt].summary} Mais de ${YEARS_OF_EXPERIENCE} anos em setores regulados. Resultados: latência de API ${receiptDelta('API_LATENCY')}, CSS do bundle ${receiptDelta('BUNDLE_CSS')}, TTI ${receiptDelta('TTI')}.`,
  SITE_LOCALE.pt,
);

const LANGUAGE_WORD_PT: Record<string, string> = {
  Portuguese: 'Português',
  English: 'Inglês',
  Spanish: 'Espanhol',
  French: 'Francês',
  native: 'nativo',
};

const languageWordPt = (word: string): string => LANGUAGE_WORD_PT[word] ?? word;

export const personSchemas = {
  [SITE_LOCALE.en]: personSchema,
  [SITE_LOCALE.pt]: {
    ...personSchema,
    image: `${social.site}${OG_IMAGE_PATHS[SITE_LOCALE.pt]}`,
    description: personDescriptionPt,
    jobTitle: profilePresentation[SITE_LOCALE.pt].title,
    knowsLanguage: personSchema.knowsLanguage.map((language) => ({
      ...language,
      name: languageWordPt(language.name),
      alternateName: languageWordPt(language.alternateName),
    })),
    nationality: { ...personSchema.nationality, name: profilePresentation[SITE_LOCALE.pt].country },
    hasOccupation: {
      ...personSchema.hasOccupation,
      name: profilePresentation[SITE_LOCALE.pt].title,
      occupationLocation: {
        ...personSchema.hasOccupation.occupationLocation,
        name: profilePresentation[SITE_LOCALE.pt].country,
      },
      skills: personSchema.hasOccupation.skills.replace(
        'LLM Systems and Evaluation, Agents',
        'Sistemas de LLM e Evals, Agentes',
      ),
      experienceRequirements: `mais de ${YEARS_OF_EXPERIENCE} anos`,
    },
    memberOf: {
      ...personSchema.memberOf,
      description: `Co-organizador de conferência, ${communityEvent[SITE_LOCALE.pt].year}. ${communityEvent[SITE_LOCALE.pt].bullets[0]}`,
    },
  },
} as const;

z.object({
  name: z.string().min(1),
  alternateName: z.string().min(1),
  jobTitle: z.string().min(1),
  description: z.string().min(1),
  url: z.url(),
  email: z.email(),
}).parse(personSchema);

export const SITE_NAME = social.siteLabel;

export const websiteNode = {
  '@type': 'WebSite',
  '@id': WEBSITE_ID,
  url: social.site,
  name: SITE_NAME,
  inLanguage: [SITE_HTML_LANG[SITE_LOCALE.en], SITE_HTML_LANG[SITE_LOCALE.pt]],
  publisher: { '@id': PERSON_ID },
} as const;

export const SITE_KEYWORDS: string[] = [
  profile.title,
  'AI Engineering',
  'LLM Systems',
  'LLM Evaluation',
  'Agents',
  'RAG',
  'Angular',
  'React',
  'Next.js',
  'Node.js',
  'Fastify',
  'TypeScript',
  'JavaScript',
  'Python',
  'PostgreSQL',
  'MongoDB',
  'Redis',
  'Tailwind CSS',
  'Vercel AI SDK',
  'Playwright',
  'AWS',
  'Docker',
  'LangChain',
  'LangGraph',
  'LangSmith',
  'PCI-DSS',
  'GenAI',
  'E-commerce',
  'AI-native SaaS',
];
