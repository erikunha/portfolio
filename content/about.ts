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
  YEARS_OF_EXPERIENCE,
} from './profile';
import { HEADLINE_TITLE, HEADLINE_TITLE_PT } from './profile-title';
import { type AboutContent, AboutContentSchema } from './schemas';
import { SITE_LOCALE, type SiteLocale } from './site-locale';
import { social } from './social';
import { WORK_SCOPE } from './work-scope';

const codeTokensFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return [
    {
      text: pt
        ? '// repete um stream RxJS com backoff exponencial + jitter,'
        : '// retry an RxJS stream with exponential backoff + jitter,',
      className: 'text-(color:--color-text-secondary) italic',
    },
    { text: '\n', className: '' },
    {
      text: pt
        ? '// usado no loop de polling de depósito do cashier; sinaliza'
        : "// used in the cashier's deposit polling loop; signals",
      className: 'text-(color:--color-text-secondary) italic',
    },
    { text: '\n', className: '' },
    {
      text: pt ? '// aborta em 4xx permanente.' : '// abort on permanent 4xx.',
      className: 'text-(color:--color-text-secondary) italic',
    },
    { text: '\n', className: '' },
    { text: 'type', className: 'text-(color:--color-accent) font-bold' },
    { text: ' ', className: '' },
    { text: 'Op', className: 'text-signal-200' },
    { text: '<', className: 'text-(color:--color-text)' },
    { text: 'T', className: 'text-signal-200' },
    { text: '>', className: 'text-(color:--color-text)' },
    { text: ' = ', className: 'text-(color:--color-text)' },
    { text: 'MonoTypeOperatorFunction', className: 'text-signal-200' },
    { text: '<T>;', className: 'text-(color:--color-text)' },
    { text: '\n\n', className: '' },
    { text: 'export function', className: 'text-(color:--color-accent) font-bold' },
    { text: ' ', className: '' },
    { text: 'withRetry', className: 'text-signal-400' },
    { text: '<', className: 'text-(color:--color-text)' },
    { text: 'T', className: 'text-signal-200' },
    { text: '>({ max = ', className: 'text-(color:--color-text)' },
    { text: '5', className: 'text-signal-200' },
    { text: ', base = ', className: 'text-(color:--color-text)' },
    { text: '300', className: 'text-signal-200' },
    { text: ', isFatal }: ', className: 'text-(color:--color-text)' },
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
    { text: '?.(err)) ', className: 'text-(color:--color-text)' },
    { text: 'throw', className: 'text-(color:--color-accent) font-bold' },
    { text: ' err', className: '' },
    { text: ';', className: 'text-(color:--color-text)' },
    { text: '\n      ', className: '' },
    { text: 'const', className: 'text-(color:--color-accent) font-bold' },
    { text: ' backoff ', className: '' },
    { text: '=', className: 'text-(color:--color-text)' },
    { text: ' ', className: '' },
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
    { text: ' ', className: '' },
    { text: 'Math.random', className: 'text-signal-400' },
    { text: '() * ', className: 'text-(color:--color-text)' },
    { text: 'base', className: '' },
    { text: ';', className: 'text-(color:--color-text)' },
    { text: '\n      ', className: '' },
    { text: 'return', className: 'text-(color:--color-accent) font-bold' },
    { text: ' ', className: '' },
    { text: 'timer', className: 'text-signal-400' },
    { text: '(', className: 'text-(color:--color-text)' },
    { text: 'backoff', className: '' },
    { text: ' + ', className: 'text-(color:--color-text)' },
    { text: 'jitter', className: '' },
    { text: ');', className: 'text-(color:--color-text)' },
    { text: '\n    ', className: '' },
    { text: '}', className: 'text-(color:--color-text)' },
    { text: ',', className: 'text-(color:--color-text)' },
    { text: '\n  ', className: '' },
    { text: '});', className: 'text-(color:--color-text)' },
    { text: '\n', className: '' },
    { text: '}', className: 'text-(color:--color-text)' },
  ].map((token, id) => ({ ...token, id }));
};

const receiptValue = (locale: SiteLocale, metric: string): string => {
  const displayValue = perfReceipts[locale].find(
    (receipt) => receipt.metric === metric,
  )?.displayValue;
  if (!displayValue) throw new Error(`about: perf receipt "${metric}" has no display value`);
  return displayValue;
};

const PT_STACK_ITEMS: Readonly<Record<string, string>> = {
  AGENTS: 'AGENTES',
  'TECHNICAL SEO': 'SEO TÉCNICO',
};

const stackItem = (locale: SiteLocale, item: string): string =>
  locale === SITE_LOCALE.pt ? (PT_STACK_ITEMS[item] ?? item) : item;

const STACK_GROUPS: readonly { label: Record<SiteLocale, string>; items: string[] }[] = [
  {
    label: { en: 'AI/LLM', pt: 'IA/LLM' },
    items: [
      'EVALS',
      'AGENTS',
      'RAG',
      'MCP',
      'LANGCHAIN',
      'LANGGRAPH',
      'LANGSMITH',
      'LANGFUSE',
      'OPENTELEMETRY',
    ],
  },
  {
    label: { en: 'LANGUAGES', pt: 'LINGUAGENS' },
    items: ['TYPESCRIPT', 'JAVASCRIPT', 'PYTHON', 'NODE.JS', 'HTML', 'CSS', 'SCSS', 'BASH'],
  },
  {
    label: { en: 'FRONTEND', pt: 'FRONTEND' },
    items: [
      'REACT',
      'NEXT.JS',
      'TANSTACK',
      'REDUX',
      'REACT NATIVE',
      'ELECTRON',
      'VUE.JS',
      'ANGULAR',
      'NGRX',
      'RXJS',
    ],
  },
  {
    label: { en: 'UI_KIT', pt: 'KIT_UI' },
    items: ['TAILWIND', 'RADIX', 'STYLED-COMPONENTS', 'STORYBOOK'],
  },
  {
    label: { en: 'WEB_PLATFORM', pt: 'PLATAFORMA_WEB' },
    items: [
      'SSR',
      'SSG',
      'ISR',
      'WEB COMPONENTS',
      'STENCIL',
      'MICRO-FRONTENDS',
      'NX',
      'CORE WEB VITALS',
      'WCAG',
      'I18N',
      'PWA',
      'WEBPACK',
      'TECHNICAL SEO',
    ],
  },
  {
    label: { en: 'BACKEND', pt: 'BACKEND' },
    items: [
      'FASTIFY',
      'EXPRESS',
      'REST',
      'JSON:API',
      'WEBHOOKS',
      'WEBSOCKET',
      'JWT',
      'TYPEORM',
      'SEQUELIZE',
      'FCM',
      'RESEND',
    ],
  },
  {
    label: { en: 'DATA', pt: 'DADOS' },
    items: ['POSTGRES', 'MONGO', 'REDIS', 'MS SQL SERVER'],
  },
  {
    label: { en: 'QUALITY', pt: 'QUALIDADE' },
    items: [
      'JEST',
      'VITEST',
      'PLAYWRIGHT',
      'RTL',
      'MSW',
      'WIREMOCK',
      'AXE',
      'LIGHTHOUSE CI',
      'CHROMATIC',
      'ARGOS',
      'STRYKER',
      'ESLINT',
      'BIOME',
      'KARMA',
      'JASMINE',
      'DETOX',
      'SPECTRON',
      'SINON',
    ],
  },
  {
    label: { en: 'CLOUD', pt: 'NUVEM' },
    items: ['AWS', 'S3', 'CLOUDFRONT', 'EC2', 'RDS', 'DOCKER', 'NGINX', 'VERCEL'],
  },
  {
    label: { en: 'CI_CD', pt: 'CI_CD' },
    items: [
      'GITHUB ACTIONS',
      'JENKINS',
      'PNPM',
      'HUSKY',
      'COMMITLINT',
      'GITLEAKS',
      'SEMGREP',
      'CODEQL',
      'SENTRY',
      'SSH',
    ],
  },
];

const principlesFor = (locale: SiteLocale): AboutContent['whoami']['principles'] => {
  const pt = locale === SITE_LOCALE.pt;
  return [
    pt
      ? '- Avaliar antes de lançar: juiz LLM calibrado contra casos rotulados, resistência a jailbreak travada em CI.'
      : '- Evals before shipping: an LLM judge calibrated against labelled cases, jailbreak resistance gated in CI.',
    pt
      ? `- Performance em primeiro lugar: LCP, INP, CLS e tamanho de bundle em orçamentos de produção. Em uma rota da Raylu, CLS ${receiptValue(locale, 'CLS')} e LCP ${receiptValue(locale, 'LCP')}.`
      : `- Performance-first: LCP, INP, CLS and bundle size in production budgets. On one Raylu route, CLS ${receiptValue(locale, 'CLS')} and LCP ${receiptValue(locale, 'LCP')}.`,
    pt
      ? '- IA no trabalho: o agente rascunha; testes, tipos, lint e build conferem primeiro, depois um revisor que não escreveu a mudança.'
      : '- AI at work: the agent drafts; tests, types, lint and build check it first, then a reviewer who did not write the change.',
    pt
      ? '- Caminho de erro primeiro: cada desenho nomeia a falha que o sistema impede, como idempotência por id de mensagem, rollback testado, detector de vazamento em janela deslizante.'
      : '- Error path first: each design names the failure the system prevents, such as idempotency on a message id, a tested rollback, a leak detector over a sliding window.',
  ];
};

const nowPanelFor = (locale: SiteLocale): AboutContent['now'] => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    title: 'CAT ~/.NOW',
    rows: [
      {
        k: pt ? 'Atualmente' : 'Currently',
        v: pt
          ? 'construindo o fluxo de trabalho do investidor na Raylu, de Fastify e PostgreSQL até Next.js · originação de negócios com IA'
          : 'building the investor workflow at Raylu, from Fastify and PostgreSQL to Next.js · AI deal origination',
        company: { name: profile.currentEmployer.name, url: profile.currentEmployer.url },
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
  };
};

const codeSampleFor = (locale: SiteLocale): AboutContent['code'] => {
  return {
    title: '$ cat src/lib/with-retry.ts',
    repoLabel: 'github',
    repoGlyph: '↗',
    repoHref: social.github,
    repoNewTabNote: companyLinkCopy[locale].disclosure,
    tokens: codeTokensFor(locale),
  };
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
        ? `${HEADLINE_TITLE_PT} com mais de ${YEARS_OF_EXPERIENCE} anos de software em produção em pagamentos, varejo, bancos e saúde, hoje construindo sistemas com LLMs e as avaliações que decidem se eles vão para produção. Na Raylu, plataforma de originação de deals com IA usada por mais de ${FUNDS_SERVED} fundos com mais de US$ ${ASSETS_UNDER_MANAGEMENT_BILLIONS} bilhões em ativos, reconstruiu as quatro principais telas de listagem em que os investidores trabalham. Na Betsson, construiu a plataforma de caixa por onde passam mais de ${PROFILE_FACT.txPerYear.replace('+', '')} de transações por ano em mais de 15 jurisdições reguladas.`
        : `${HEADLINE_TITLE} with ${YEARS_OF_EXPERIENCE}+ years of production software in payments, retail, banking and healthcare, now building LLM systems and the evals that decide whether they ship. At Raylu, an AI deal origination platform used by ${FUNDS_PHRASE}, rebuilt the four main list screens investors work in. At Betsson, built the cashier platform behind ${PROFILE_FACT.txPerYear} transactions a year across 15+ regulated jurisdictions.`,
      principlesTitle: pt ? '## Princípios de operação' : '## Operating Principles',
      principles: principlesFor(locale),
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
    now: nowPanelFor(locale),
    responsibilities: {
      title: 'LS -LA ~/RESPONSIBILITIES',
      command: pt
        ? '$ ls -la ~/responsibilities // limites do papel, em termos unix'
        : '$ ls -la ~/responsibilities // role boundaries, in unix terms',
    },
    stack: {
      title: 'NPM LIST --GLOBAL',
      groups: STACK_GROUPS.map(({ label, items }) => ({
        label: label[locale],
        items: items.map((item) => stackItem(locale, item)),
      })),
    },
    code: codeSampleFor(locale),
  });
};

export const aboutContent: Record<SiteLocale, AboutContent> = {
  [SITE_LOCALE.en]: aboutFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: aboutFor(SITE_LOCALE.pt),
};
