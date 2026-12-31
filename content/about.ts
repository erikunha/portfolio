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
  YEARS_OF_EXPERIENCE_LABEL,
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
    label: { en: 'FRONTEND', pt: 'FRONTEND' },
    items: [
      'REACT',
      'NEXT.JS',
      'TANSTACK',
      'REDUX',
      'REACT NATIVE',
      'ELECTRON',
      'ANGULAR',
      'NGRX',
      'RXJS',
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
    label: { en: 'UI_KIT', pt: 'KIT_UI' },
    items: ['TAILWIND', 'RADIX', 'STYLED-COMPONENTS', 'STORYBOOK'],
  },
  {
    label: { en: 'WEB_PLATFORM', pt: 'PLATAFORMA_WEB' },
    items: ['WEB COMPONENTS', 'STENCIL', 'MICRO-FRONTENDS', 'NX', 'WCAG', 'PWA'],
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
      'HUSKY',
      'COMMITLINT',
      'GITLEAKS',
      'SEMGREP',
      'CODEQL',
      'SSH',
    ],
  },
];

const principlesFor = (locale: SiteLocale): AboutContent['whoami']['principles'] => {
  const pt = locale === SITE_LOCALE.pt;
  return [
    pt
      ? '- IA: juiz LLM calibrado contra casos rotulados e teste de jailbreak no CI.'
      : '- Evals before shipping: an LLM judge calibrated against labelled cases, jailbreak resistance gated in CI.',
    pt
      ? `- Performance em primeiro lugar: LCP, INP, CLS e tamanho de bundle em orçamentos de produção. Em uma rota da Raylu, CLS ${receiptValue(locale, 'CLS')} e LCP ${receiptValue(locale, 'LCP')}.`
      : `- Performance-first: LCP, INP, CLS and bundle size in production budgets. On one Raylu route, CLS ${receiptValue(locale, 'CLS')} and LCP ${receiptValue(locale, 'LCP')}.`,
    pt
      ? '- IA no trabalho: o agente propõe código. Testes, tipos, lint e build vêm antes da revisão independente.'
      : '- AI at work: the agent drafts; tests, types, lint and build check it first, then a reviewer who did not write the change.',
    pt
      ? '- Falhas: testo o rollback, evito processar a mesma mensagem duas vezes e detecto vazamentos no streaming.'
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
          ? 'ferramentas para investidores na Raylu · Fastify, PostgreSQL e Next.js'
          : 'investor tools at Raylu · Fastify, PostgreSQL and Next.js',
        company: { name: profile.currentEmployer.name, url: profile.currentEmployer.url },
      },
      {
        k: pt ? 'Lendo' : 'Reading',
        v: 'AI Engineering · Chip Huyen; LangGraph, LangSmith, Langfuse',
      },
      {
        k: pt ? 'Construindo' : 'Building',
        v: pt ? 'o assistente deste portfólio' : 'the assistant on this portfolio',
      },
      { k: pt ? 'Atualizado' : 'Updated', v: '2026-12-31' },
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
        ? `${HEADLINE_TITLE_PT} com mais de ${YEARS_OF_EXPERIENCE} anos de software em produção. Na Raylu, trabalho no frontend em React e no backend em Node.js para mais de ${FUNDS_SERVED} fundos com mais de US$ ${ASSETS_UNDER_MANAGEMENT_BILLIONS} bilhões em ativos. Refiz quatro telas e corrigi um filtro de equipe que mostrava a um proprietário 14 resultados em vez de 74. Na Betsson, criei o caixa que processa mais de ${PROFILE_FACT.txPerYear.replace('+', '')} de transações por ano em mais de 15 jurisdições reguladas. Testo as respostas do assistente deste portfólio antes de trocar o modelo de IA.`
        : `${HEADLINE_TITLE} with ${YEARS_OF_EXPERIENCE_LABEL} in production software. At Raylu I work on the React frontend and Node.js backend for ${FUNDS_PHRASE}. I rebuilt four investor screens and fixed a team filter that showed one owner 14 matches instead of 74. At Betsson I built the cashier handling ${PROFILE_FACT.txPerYear} transactions a year across 15+ regulated jurisdictions. I test the AI assistant on this portfolio before switching models.`,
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
          ? '- Domínios: pagamentos, mercados privados, e-commerce, agentes e avaliação de LLMs'
          : '- Domains: payments, private markets, e-commerce, agents and LLM evaluation',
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
