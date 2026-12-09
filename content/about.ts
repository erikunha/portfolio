import { companyLinkCopy } from './company-link';
import { OPEN_ROLES_SENTENCE } from './open-roles';
import { perfReceipts } from './perf-receipts';
import {
  ASSETS_UNDER_MANAGEMENT_BILLIONS,
  FUNDS_PHRASE,
  FUNDS_SERVED,
  PROFILE_FACT,
  profile,
  profilePresentation,
  RAYLU_SCREENS_CLAIM,
  YEARS_OF_EXPERIENCE,
} from './profile';
import { type AboutContent, AboutContentSchema } from './schemas';
import { SITE_LOCALE, type SiteLocale } from './site-locale';
import { social } from './social';
import { WORK_SCOPE } from './work-scope';

const codeTokens = [
  { text: '// retry an RxJS stream with', className: 'text-text-secondary italic' },
  { text: '\n', className: '' },
  { text: '// exponential backoff +', className: 'text-text-secondary italic' },
  { text: '\n', className: '' },
  { text: '// jitter, used in the', className: 'text-text-secondary italic' },
  { text: '\n', className: '' },
  { text: "// cashier's deposit polling", className: 'text-text-secondary italic' },
  { text: '\n', className: '' },
  { text: '// loop; signals abort on', className: 'text-text-secondary italic' },
  { text: '\n', className: '' },
  { text: '// permanent 4xx.', className: 'text-text-secondary italic' },
  { text: '\n', className: '' },
  { text: 'type', className: 'text-(color:--color-accent) font-bold' },
  { text: ' ', className: '' },
  { text: 'Op', className: 'text-signal-200' },
  { text: '<', className: 'text-(color:--color-text)' },
  { text: 'T', className: 'text-signal-200' },
  { text: '>', className: 'text-(color:--color-text)' },
  { text: ' =', className: 'text-(color:--color-text)' },
  { text: '\n  ', className: '' },
  { text: 'MonoTypeOperatorFunction', className: 'text-signal-200' },
  { text: '<T>;', className: 'text-(color:--color-text)' },
  { text: '\n\n', className: '' },
  { text: 'export function', className: 'text-(color:--color-accent) font-bold' },
  { text: ' ', className: '' },
  { text: 'withRetry', className: 'text-signal-400' },
  { text: '<', className: 'text-(color:--color-text)' },
  { text: 'T', className: 'text-signal-200' },
  { text: '>({', className: 'text-(color:--color-text)' },
  { text: '\n  max = ', className: 'text-(color:--color-text)' },
  { text: '5', className: 'text-signal-200' },
  { text: ',\n  base = ', className: 'text-(color:--color-text)' },
  { text: '300', className: 'text-signal-200' },
  { text: ',\n  isFatal,\n', className: 'text-(color:--color-text)' },
  { text: '}: ', className: 'text-(color:--color-text)' },
  { text: 'RetryOpts', className: 'text-signal-200' },
  { text: '): ', className: 'text-(color:--color-text)' },
  { text: 'Op', className: 'text-signal-200' },
  { text: '<T> {', className: 'text-(color:--color-text)' },
  { text: '\n  ', className: '' },
  { text: 'return', className: 'text-(color:--color-accent) font-bold' },
  { text: ' ', className: '' },
  { text: 'retry', className: 'text-signal-400' },
  { text: '({', className: 'text-(color:--color-text)' },
  { text: '\n    count', className: '' },
  { text: ':', className: 'text-(color:--color-text)' },
  { text: ' max', className: '' },
  { text: ',', className: 'text-(color:--color-text)' },
  { text: '\n    delay', className: '' },
  { text: ': (err, attempt) => {', className: 'text-(color:--color-text)' },
  { text: '\n      ', className: '' },
  { text: 'if', className: 'text-(color:--color-accent) font-bold' },
  { text: ' ', className: '' },
  { text: '(', className: 'text-(color:--color-text)' },
  { text: 'isFatal', className: 'text-signal-400' },
  { text: '?.(err))', className: 'text-(color:--color-text)' },
  { text: '\n        ', className: '' },
  { text: 'throw', className: 'text-(color:--color-accent) font-bold' },
  { text: ' err', className: '' },
  { text: ';', className: 'text-(color:--color-text)' },
  { text: '\n      ', className: '' },
  { text: 'const', className: 'text-(color:--color-accent) font-bold' },
  { text: ' backoff ', className: '' },
  { text: '=', className: 'text-(color:--color-text)' },
  { text: '\n        ', className: '' },
  { text: 'base ', className: '' },
  { text: '* ', className: 'text-(color:--color-text)' },
  { text: '2', className: 'text-signal-200' },
  { text: ' ** ', className: 'text-(color:--color-text)' },
  { text: 'attempt', className: '' },
  { text: ';', className: 'text-(color:--color-text)' },
  { text: '\n      ', className: '' },
  { text: 'const', className: 'text-(color:--color-accent) font-bold' },
  { text: ' jitter ', className: '' },
  { text: '=', className: 'text-(color:--color-text)' },
  { text: '\n        ', className: '' },
  { text: 'Math.random', className: 'text-signal-400' },
  { text: '() * ', className: 'text-(color:--color-text)' },
  { text: 'base', className: '' },
  { text: ';', className: 'text-(color:--color-text)' },
  { text: '\n      ', className: '' },
  { text: 'return', className: 'text-(color:--color-accent) font-bold' },
  { text: ' ', className: '' },
  { text: 'timer', className: 'text-signal-400' },
  { text: '(', className: 'text-(color:--color-text)' },
  { text: '\n        ', className: '' },
  { text: 'backoff', className: '' },
  { text: ' + ', className: 'text-(color:--color-text)' },
  { text: 'jitter', className: '' },
  { text: ',', className: 'text-(color:--color-text)' },
  { text: '\n      ', className: '' },
  { text: ');', className: 'text-(color:--color-text)' },
  { text: '\n    ', className: '' },
  { text: '}', className: 'text-(color:--color-text)' },
  { text: ',', className: 'text-(color:--color-text)' },
  { text: '\n  ', className: '' },
  { text: '});', className: 'text-(color:--color-text)' },
  { text: '\n', className: '' },
  { text: '}', className: 'text-(color:--color-text)' },
].map((token, id) => ({ ...token, id }));

const receiptValue = (locale: SiteLocale, metric: string): string => {
  const displayValue = perfReceipts[locale].find(
    (receipt) => receipt.metric === metric,
  )?.displayValue;
  if (!displayValue) throw new Error(`about: perf receipt "${metric}" has no display value`);
  return displayValue;
};

const aboutFor = (locale: SiteLocale): AboutContent => {
  const pt = locale === SITE_LOCALE.pt;
  const presentation = profilePresentation[locale];
  return AboutContentSchema.parse({
    title: pt ? 'Sobre' : 'About',
    command: 'CAT README.MD',
    marker: '▌',
    whoami: {
      title: '# Whoami',
      intro: pt
        ? `Engenheiro full-stack sênior com mais de ${YEARS_OF_EXPERIENCE} anos de software em produção, hoje construindo sistemas com LLM e as avaliações que decidem se eles vão para produção. Na Raylu, reconstruiu as quatro principais telas de listagem em que os investidores trabalham, com as mudanças em Fastify, TypeORM e PostgreSQL por trás delas, para mais de ${FUNDS_SERVED} fundos com US$ ${ASSETS_UNDER_MANAGEMENT_BILLIONS}B+ em ativos. Antes, a plataforma de cashier por onde passam ${PROFILE_FACT.txPerYear} transações por ano na Betsson e storefronts para ${PROFILE_FACT.peakMau} de usuários mensais na Nike Brasil e na Centauro.`
        : `Senior full-stack engineer with ${YEARS_OF_EXPERIENCE}+ years of production software, now building LLM systems and the evals that decide whether they ship. At Raylu, ${RAYLU_SCREENS_CLAIM}, for ${FUNDS_PHRASE}. Before that, the cashier platform behind ${PROFILE_FACT.txPerYear} transactions a year at Betsson and storefronts for ${PROFILE_FACT.peakMau} monthly users at Nike Brazil and Centauro.`,
      principlesTitle: pt ? '## Princípios de operação' : '## Operating Principles',
      principles: [
        pt
          ? '- Avaliar antes de lançar: juiz LLM calibrado contra rótulos humanos, resistência a jailbreak travada em CI.'
          : '- Evals before shipping: an LLM judge calibrated against human labels, jailbreak resistance gated in CI.',
        pt
          ? `- Performance em primeiro lugar: LCP, INP, CLS e tamanho de bundle em orçamentos de produção. Em uma rota da Raylu, CLS ${receiptValue(locale, 'CLS')} e LCP ${receiptValue(locale, 'LCP')}.`
          : `- Performance-first: LCP, INP, CLS and bundle size in production budgets. On one Raylu route, CLS ${receiptValue(locale, 'CLS')} and LCP ${receiptValue(locale, 'LCP')}.`,
        pt
          ? '- IA no trabalho: o agente rascunha; testes, tipos, lint e build conferem primeiro, depois um revisor que não escreveu a mudança.'
          : '- AI at work: the agent drafts; tests, types, lint and build check it first, then a reviewer who did not write the change.',
        pt
          ? '- Caminho de erro primeiro: cada desenho nomeia a falha que o sistema impede, como idempotência por id de mensagem, rollback testado, detector de vazamento em janela deslizante.'
          : '- Error path first: each design names the failure the system prevents, such as idempotency on a message id, a tested rollback, a leak detector over a sliding window.',
      ],
      statusTitle: pt ? '## Status atual' : '## Current Status',
      statusPrefix: pt ? 'Atuando em nível ' : 'Working as a ',
      role: pt ? 'Sênior' : 'Senior',
      statusSuffix: pt
        ? ` na ${profile.currentEmployer.name} · ${WORK_SCOPE[locale]} · Inglês C1.`
        : ` engineer at ${profile.currentEmployer.name} · ${WORK_SCOPE[locale]} · English C1.`,
      details: [
        pt
          ? `- Vagas: ${OPEN_ROLES_SENTENCE[SITE_LOCALE.pt]}`
          : `- Roles: ${OPEN_ROLES_SENTENCE[SITE_LOCALE.en]}`,
        pt
          ? `- Local: ${profile.city}, ${presentation.location}`
          : `- Where: ${profile.city}, ${presentation.location}`,
        pt
          ? '- Domínios: produtos AI-native, agentes e avaliação de LLMs, pagamentos, mercados privados e plataformas de e-commerce'
          : '- Domains: AI-native products, agents and LLM evaluation, payments, private markets and e-commerce platforms',
      ],
      gutterLines: 64,
    },
    now: {
      title: 'CAT ~/.NOW',
      rows: [
        {
          k: pt ? 'Atualmente' : 'Currently',
          v: pt
            ? 'construindo o fluxo de trabalho do investidor na Raylu, de Fastify e PostgreSQL até Next.js · originação de negócios com IA'
            : 'building the investor workflow at Raylu, from Fastify and PostgreSQL to Next.js · AI deal origination',
          company: { name: 'Raylu', url: 'https://raylu.ai' },
        },
        {
          k: pt ? 'Lendo' : 'Reading',
          v: 'AI Engineering · Chip Huyen; LangGraph, LangSmith, Langfuse',
        },
        {
          k: pt ? 'Construindo' : 'Building',
          v: pt
            ? 'este portfólio. você está olhando para ele.'
            : 'this portfolio. you are looking at it.',
        },
        { k: pt ? 'Atualizado' : 'Updated', v: '2026-12-08' },
      ],
    },
    responsibilities: {
      title: 'LS -LA ~/RESPONSIBILITIES',
      command: pt
        ? '$ ls -la ~/responsibilities // limites do papel, em termos unix'
        : '$ ls -la ~/responsibilities // role boundaries, in unix terms',
    },
    stack: {
      title: 'NPM LIST --GLOBAL',
      groups: [
        {
          label: pt ? 'IA/LLM' : 'AI/LLM',
          items: [
            'LLM SYSTEMS',
            'EVALS',
            'AGENTS',
            'LANGCHAIN',
            'LANGGRAPH',
            'LANGSMITH',
            'GUARDRAILS',
            'MCP',
            'AI SDK',
            'ZOD',
          ],
        },
        {
          label: pt ? 'PLATAFORMA_IA' : 'AI_PLATFORM',
          items: [
            'ANTHROPIC',
            'OPENAI',
            'GOOGLE AI',
            'VERTEX AI',
            'AI GATEWAY',
            'LANGFUSE',
            'OPENTELEMETRY',
          ],
        },
        {
          label: 'BACKEND',
          items: [
            'NODE',
            'FASTIFY',
            'EXPRESS',
            'REST',
            'JSON:API',
            'BFF',
            'WEBHOOKS',
            'WEBSOCKET STOMP',
          ],
        },
        {
          label: pt ? 'KIT_BACKEND' : 'BACKEND_KIT',
          items: ['TYPEORM', 'DRIZZLE', 'SEQUELIZE', 'JWT', 'NEXTAUTH', 'PUG', 'FCM'],
        },
        {
          label: pt ? 'NÚCLEO' : 'CORE',
          items: [
            'REACT',
            'NEXT.JS',
            'TANSTACK',
            'PLATE',
            'TAILWIND',
            'RADIX',
            'STYLED-COMPONENTS',
            'REDUX TOOLKIT',
          ],
        },
        {
          label: pt ? 'PLATAFORMA_WEB' : 'WEB_PLATFORM',
          items: [
            'SSR',
            'SSG',
            'ISR',
            'WEB COMPONENTS',
            'CORE WEB VITALS',
            'WCAG',
            'I18N',
            'PWA',
            'WEBPACK',
            'TECHNICAL SEO',
          ],
        },
        {
          label: 'ANGULAR',
          items: [
            'NGRX',
            'RXJS',
            'NX',
            'STENCIL',
            'MICRO-FRONTENDS',
            'ANGULAR ELEMENTS',
            'PRIMENG',
          ],
        },
        {
          label: pt ? 'INTEGRAÇÕES' : 'INTEGRATIONS',
          items: [
            'CHART.JS',
            'FULLCALENDAR',
            'BRYNTUM',
            'GOOGLE MAPS API',
            'GOOGLE ANALYTICS',
            'GOOGLE OPTIMIZE',
          ],
        },
        {
          label: pt ? 'ANTES' : 'EARLIER',
          items: [
            'REACT NATIVE',
            'ELECTRON',
            'VUE.JS',
            'REDUX',
            'REDUX SAGA',
            'LERNA',
            'YARN WORKSPACES',
            'FASTLANE',
          ],
        },
        {
          label: pt ? 'LING_DADOS' : 'LANG_DATA',
          items: [
            'TS',
            'JS',
            'PYTHON',
            'HTML',
            'CSS',
            'SCSS',
            'POSTGRES',
            'MONGO',
            'REDIS',
            'SQLITE',
            'MS SQL SERVER',
          ],
        },
        {
          label: pt ? 'QUALIDADE' : 'QUALITY',
          items: [
            'JEST',
            'VITEST',
            'PLAYWRIGHT',
            'RTL',
            'MSW',
            'WIREMOCK',
            'CHROMATIC',
            'STRYKER',
            'A11Y',
          ],
        },
        {
          label: pt ? 'TESTES_ANTES' : 'TESTS_EARLIER',
          items: ['KARMA', 'JASMINE', 'DETOX', 'SPECTRON', 'SINON'],
        },
        {
          label: pt ? 'NUVEM' : 'CLOUD',
          items: ['AWS', 'S3', 'CLOUDFRONT', 'EC2', 'RDS', 'DOCKER', 'NGINX', 'VERCEL'],
        },
        {
          label: 'CI_CD',
          items: [
            'GITHUB ACTIONS',
            'CODEPIPELINE',
            'CODEBUILD',
            'JENKINS',
            'SENTRY',
            'HUSKY',
            'BASH',
            'SSH',
          ],
        },
        {
          label: pt ? 'FERRAMENTAS' : 'TOOLING',
          items: ['COPILOT', 'CLAUDE', 'CODEX', 'STORYBOOK', 'ESLINT'],
        },
      ],
    },
    code: {
      title: '$ cat src/lib/with-retry.ts',
      repoLabel: 'github',
      repoGlyph: '↗',
      repoHref: social.github,
      repoNewTabNote: companyLinkCopy[locale].disclosure,
      tokens: codeTokens,
    },
  });
};

export const aboutContent: Record<SiteLocale, AboutContent> = {
  [SITE_LOCALE.en]: aboutFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: aboutFor(SITE_LOCALE.pt),
};
