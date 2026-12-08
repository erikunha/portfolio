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
        ? `Engenheiro de Software Sênior com mais de ${YEARS_OF_EXPERIENCE} anos de software em produção. Na Raylu, reconstruiu as telas de fluxo de trabalho do investidor de uma plataforma de mercados privados usada por mais de ${FUNDS_SERVED} fundos com US$ ${ASSETS_UNDER_MANAGEMENT_BILLIONS}B+ em ativos. Antes, uma plataforma de pagamentos com ${PROFILE_FACT.txPerYear} transações/ano na Betsson e storefronts com ${PROFILE_FACT.peakMau} MAU na Nike Brasil e na Centauro. Foco em sistemas com LLMs e nas avaliações que decidem se eles vão para produção.`
        : `Senior Software Engineer with ${YEARS_OF_EXPERIENCE}+ years of production software. At Raylu, rebuilt the investor workflow screens of a private-markets platform used by ${FUNDS_PHRASE}. Before that, a payment platform handling ${PROFILE_FACT.txPerYear} tx/yr at Betsson and storefronts with ${PROFILE_FACT.peakMau} MAU at Nike Brazil and Centauro. Focused on LLM systems and the evals that decide whether they ship.`,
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
      ],
      statusTitle: pt ? '## Status atual' : '## Current Status',
      statusPrefix: pt ? 'Aberto a vagas de nível ' : 'Open to ',
      role: pt ? 'Sênior' : 'Senior',
      statusSuffix: pt
        ? ` ou contratos · ${WORK_SCOPE[locale]} · Inglês C1.`
        : ` roles or contract work · ${WORK_SCOPE[locale]} · English C1.`,
      details: [
        pt
          ? `- Vagas: ${OPEN_ROLES_SENTENCE[SITE_LOCALE.pt]}`
          : `- Roles: ${OPEN_ROLES_SENTENCE[SITE_LOCALE.en]}`,
        pt
          ? `- Local: ${profile.city}, ${presentation.location}`
          : `- Where: ${profile.city}, ${presentation.location}`,
        pt
          ? '- Domínios: produtos AI-native, agentes e avaliação de LLMs'
          : '- Domains: AI-native products, agents and LLM evaluation',
      ],
      gutterLines: 64,
    },
    now: {
      title: 'CAT ~/.NOW',
      rows: [
        {
          k: pt ? 'Atualmente' : 'Currently',
          v: pt
            ? 'construindo o frontend do fluxo de trabalho do investidor na Raylu · originação de negócios com IA'
            : 'building the investor workflow frontend at Raylu · AI deal origination',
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
        { k: pt ? 'Atualizado' : 'Updated', v: '2026-11-04' },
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
          items: ['LLM SYSTEMS', 'EVALS', 'AGENTS', 'GUARDRAILS', 'MCP', 'PROMPT ENGINEERING'],
        },
        {
          label: pt ? 'NÚCLEO' : 'CORE',
          items: ['REACT', 'NEXT.JS', 'NODE', 'PYTHON', 'EXPRESS', 'AWS', 'DOCKER'],
        },
        {
          label: 'ANGULAR',
          items: ['NGRX', 'RXJS', 'NX', 'STENCIL', 'MICRO-FRONTENDS'],
        },
        {
          label: pt ? 'LING_DADOS' : 'LANG_DATA',
          items: ['TS', 'CSS', 'POSTGRES', 'MONGO', 'REDIS'],
        },
        { label: pt ? 'QUALIDADE' : 'QUALITY', items: ['JEST', 'VITEST', 'PLAYWRIGHT', 'A11Y'] },
        {
          label: pt ? 'FERRAMENTAS' : 'TOOLING',
          items: ['COPILOT', 'CLAUDE', 'CODEX', 'STORYBOOK', 'VERCEL', 'TANSTACK'],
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
