import { z } from 'zod';
import { credentials } from '@/content/credentials';
import { education } from '@/content/education';
import { gitLog } from '@/content/git-log';
import { OPEN_ROLE_TOKENS } from '@/content/open-roles';
import {
  PROFILE_FACT,
  profile,
  profileLocation,
  receiptDelta,
  receiptDisplayValue,
  YEARS_OF_EXPERIENCE,
} from '@/content/profile';
import { SITE_LOCALE } from '@/content/site-locale';
import { social } from '@/content/social';
import { formatCredentialSummary, formatEducationLocation } from '@/lib/format/education-format';

const EmployerSchema = z.object({
  name: z.string(),
  url: z.url().optional(),
  role: z.string(),
  domain: z.string().optional(),
  current: z.boolean().optional(),
  dates: z.string(),
});

const LanguageSchema = z.object({
  code: z.string(),
  label: z.string(),
  name: z.string(),
  level: z.string(),
});

const JSON_LD_CONTEXT = 'https://schema.org';
const HIRING_PROFILE_TYPE = 'HiringProfile';
const BUILD_DATE_TIME_ZONE = 'UTC';

export const HiringProfileSchema = z.object({
  '@context': z.tuple([z.literal(JSON_LD_CONTEXT), z.record(z.string(), z.url())]),
  '@type': z.literal(HIRING_PROFILE_TYPE),
  name: z.string(),
  alias: z.string(),
  title: z.string(),
  timezone: z.string(),
  url: z.url(),
  email: z.email(),
  github: z.url(),
  linkedin: z.url(),
  seniority: z.array(z.string()),
  yoe: z.number().int().positive(),
  stack_primary: z.array(z.string()),
  stack_secondary: z.array(z.string()),
  domains: z.array(z.string()),
  employers: z.array(EmployerSchema),
  receipts: z.record(z.string(), z.string()),
  education: z.array(
    z.object({
      institution: z.string(),
      degree: z.string(),
      location: z.string(),
      years: z.string(),
      in_progress: z.boolean(),
    }),
  ),
  certifications: z.array(z.string()),
  availability: z.string(),
  open_to: z.array(z.string()),
  location: z.string(),
  languages: z.array(LanguageSchema),
  last_updated: z.string(),
  last_updated_timezone: z.literal(BUILD_DATE_TIME_ZONE),
});

export type HiringProfile = z.infer<typeof HiringProfileSchema>;

const BUILD_DATE_MESSAGE = 'BUILD_DATE must be a YYYY-MM-DD date baked in by next.config.ts';
// biome-ignore lint/style/noProcessEnv: next.config.ts bakes BUILD_DATE in at build, and only the literal process.env.BUILD_DATE form is replaced by the inliner
const BUILD_DATE = z.iso.date(BUILD_DATE_MESSAGE).parse(process.env.BUILD_DATE);

export const HIRING_PROFILE: HiringProfile = HiringProfileSchema.parse({
  '@context': [
    JSON_LD_CONTEXT,
    { [HIRING_PROFILE_TYPE]: `${social.site}/api/erik.json#${HIRING_PROFILE_TYPE}` },
  ],
  '@type': HIRING_PROFILE_TYPE,
  name: profile.fullName,
  alias: profile.displayName,
  title: profile.title,
  timezone: profile.timezone,
  url: social.site,
  email: social.email,
  github: social.github,
  linkedin: social.linkedin,

  seniority: ['senior'],
  yoe: YEARS_OF_EXPERIENCE,

  stack_primary: [
    'TypeScript',
    'React',
    'Next.js',
    'Node.js',
    'Fastify',
    'PostgreSQL',
    'MongoDB',
    'Python',
    'Vercel AI SDK',
  ],
  stack_secondary: [
    'Angular',
    'RxJS',
    'NgRx',
    'Express.js',
    'TypeORM',
    'Redis',
    'MS SQL Server',
    'WebSocket (STOMP/SockJS)',
    'JSON:API',
    'LangChain',
    'LangGraph',
    'LangSmith',
    'Vercel AI Gateway',
    'Zod',
    'JavaScript',
    'TanStack',
    'Plate',
    'Tailwind CSS',
    'Radix UI',
    'styled-components',
    'Redux Toolkit',
    'StencilJS',
    'Web Components',
    'SSR/SSG/ISR',
    'Core Web Vitals',
    'WCAG 2.2 AA',
    'i18n',
    'Storybook',
    'Chromatic',
    'Playwright',
    'Jest',
    'Vitest',
    'React Testing Library',
    'MSW',
    'WireMock',
    'Docker',
    'NGINX',
    'AWS',
    'GitHub Actions',
    'Jenkins',
    'Vercel',
    'Sentry',
    'Nx',
    'React Native',
    'Electron',
    'Vue.js',
  ],
  domains: [
    'Full-stack engineering',
    'Frontend engineering',
    'Backend engineering',
    'AI engineering',
    'GenAI',
    'LLM systems',
    'LLM evaluation',
    'agents',
    'RAG (personal projects)',
    'private markets deal origination',
    'payments',
    'fintech',
    'PCI-DSS',
    'field-service',
    'e-commerce',
    'edtech',
    'banking',
  ],

  employers: gitLog[SITE_LOCALE.en].map((entry) => ({
    name: entry.company,
    url: entry.companyUrl,
    role: entry.role,
    domain: entry.domain,
    current: entry.endMonth === null,
    dates: entry.date,
  })),

  receipts: {
    tx_volume_per_year: PROFILE_FACT.txPerYear,
    revenue_platform: `${PROFILE_FACT.groupRevenue} group revenue (Betsson)`,
    mau_peak: `${PROFILE_FACT.peakMau} (Grupo SBF)`,
    a11y_score: '~100/100',
    perf_delta_js: receiptDelta('BUNDLE_JS'),
    perf_delta_css: receiptDelta('BUNDLE_CSS'),
    tti_improvement: receiptDelta('TTI'),
    page_load_reduction: receiptDelta('PAGE_LOAD'),
    conversion_uplift: `${receiptDelta('CONVERSION')} (20+ A/B experiments)`,
    lcp_improvement: `${receiptDelta('LCP')} (2,544 → 1,308ms, pipelines route, Raylu)`,
    api_latency_reduction: `${receiptDelta('API_LATENCY')} (${receiptDisplayValue('API_LATENCY')}, Venturus)`,
    labs_delivered: `${PROFILE_FACT.labsDelivered} cumulative (VMware Pathfinder)`,
    banking_customers: `${PROFILE_FACT.bankingClients} digital clients (Itaú via Zup)`,
    copilot_subagents: '12-agent system (Betsson)',
  },

  education: education[SITE_LOCALE.en].map((entry) => ({
    institution: entry.institution,
    degree: entry.degree,
    location: formatEducationLocation(entry),
    years: entry.period,
    in_progress: entry.expectedCompletion !== null,
  })),
  certifications: credentials.map(formatCredentialSummary),
  availability: profile.availability,
  open_to: ['full_time', 'contract', 'ic', ...OPEN_ROLE_TOKENS],
  location: profileLocation,

  languages: profile.languages,
  last_updated: BUILD_DATE,
  last_updated_timezone: BUILD_DATE_TIME_ZONE,
});
