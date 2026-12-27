import { NOW_CURRENTLY, nowCurrently, WHOIS_TITLE, whoisTitle } from './now-currently';
import { ShellCommand, ShellLineKind } from './shell-ui';
import type { ShellResponse } from './shell-ui.schema';
import { SITE_LOCALE, type SiteLocale } from './site-locale';
import { EMAIL_ADDRESS } from './social-urls';

const WHOIS_TOOLS =
  'TypeScript, JavaScript, Python, Node.js, Fastify, PostgreSQL, MongoDB, Redis, React, Next.js, Angular, Tailwind CSS, AWS, Docker · LangChain, LangGraph, LangSmith, Vercel AI SDK';

const SHELL_RESPONSES: ShellResponse[] = [
  {
    commands: [ShellCommand.Help],
    kind: ShellLineKind.Output,
    text: 'commands: help · whois · whois --recursive · whoami · whoami --recursive · cat stack.md · cat ~/.now · contact · ask <question> · privacy [forget [<n|id|--all>]] · clear\nanything else → sent to Claude, which only answers questions about Erik · follow-ups work until clear',
  },
  {
    commands: [ShellCommand.WhoIs, ShellCommand.WhoAmI],
    kind: ShellLineKind.Output,
    text: `erik · ${WHOIS_TITLE} · ${WHOIS_TOOLS}, LLM systems and evals`,
  },
  {
    commands: [ShellCommand.WhoIsRecursive, ShellCommand.WhoAmIRecursive],
    kind: ShellLineKind.Output,
    text: 'erik → engineer → builder → curious → 9yo with a guitar',
  },
  {
    commands: [ShellCommand.Stack],
    kind: ShellLineKind.Output,
    text: [
      'llm systems (erikunha.dev): vercel ai sdk + anthropic haiku 5.5 on a live endpoint; eval harnesses grade a corpus against the live model and gate model swaps in CI, with an llm judge gated on 41 labelled cases at 0.85 agreement',
      'agent orchestration: langchain, langgraph, langsmith (tools); langchain agent, six tools, claim verifier (ledgerlens, personal); claude code and codex skills, hooks and guard policies (daily)',
      'mcp servers: get_profile and ask_erik',
      'guardrails: injection gate, streaming leak detector, redis spend budget that fails closed, kill switch',
      'rag: faiss policy search with query rewriting (ledgerlens, personal project, not production)',
      'backend: node.js, python, fastify, express, typeorm, postgresql, mongodb: hand-written migration, filter fix 14 → 74 matches (raylu); express api 40s → <2s (venturus)',
      'apis: rest, json:api, bff gateway (sbf), websocket stomp/sockjs notifications (confidential), webhooks, firebase cloud messaging, sequelize (mb labs), jwt, pug (venturus), nextauth (sbf)',
      'frontend: react, next.js, typescript, javascript: table engine at 94.7% line coverage (raylu); angular, rxjs, ngrx, stencil: cashier at 40M+ tx/yr (betsson)',
      'ui: tanstack table and query, plate, tailwind css, radix, storybook (raylu); styled-components, webpack (sbf); redux toolkit, ngrx, rxjs async state machines; angular elements (zup); primeng, pwa (confidential)',
      'web platform: ssr, ssg, isr (sbf); technical seo; web components via stencil (betsson) and custom elements (zup); core web vitals, cls 0.166 → 0 on one route (raylu); wcag 2.2 aa, wai-aria; i18n (encora)',
      'earlier platforms: react native, electron, redux (mb labs); vue.js',
      'data: postgresql, mongodb, redis → postgresql etl (venturus), ms sql server (mb labs)',
      'ai gateway: vercel ai gateway',
      'cloud: aws s3 + cloudfront (zup, encora), codepipeline (zup), codebuild (zup, encora), ec2 + rds + nginx (mb labs), nginx (confidential), docker, vercel',
      'delivery: github actions (betsson, confidential), jenkins (venturus), docker compose (venturus), sentry (sbf), husky (betsson, confidential), eslint, bash and ssh releases (confidential)',
      'testing: playwright, jest, wiremock (betsson); react testing library, chromatic (raylu); msw (sbf); vitest, stryker mutation (erikunha.dev); karma, jasmine (encora, venturus); detox, spectron (mb labs)',
      'python: langchain, langgraph agents, faiss rag, evals (ledgerlens, vault-of-loci)',
    ].join('\n'),
  },
  {
    commands: [ShellCommand.Now],
    kind: ShellLineKind.Output,
    text: NOW_CURRENTLY,
  },
  {
    commands: [ShellCommand.Contact],
    kind: ShellLineKind.Output,
    text: `mailto: ${EMAIL_ADDRESS}`,
  },
];

const SHELL_RESPONSES_PT: ShellResponse[] = [
  {
    commands: [ShellCommand.Help],
    kind: ShellLineKind.Output,
    text: 'comandos: help · whois · whois --recursive · whoami · whoami --recursive · cat stack.md · cat ~/.now · contact · ask <pergunta> · privacy [forget [<n|id|--all>]] · clear\nqualquer outra coisa → vai para o Claude, que só responde sobre o Erik · dá para continuar a conversa até usar clear',
  },
  {
    commands: [ShellCommand.WhoIs, ShellCommand.WhoAmI],
    kind: ShellLineKind.Output,
    text: `erik · ${whoisTitle[SITE_LOCALE.pt]} · ${WHOIS_TOOLS}, sistemas de LLM e evals`,
  },
  {
    commands: [ShellCommand.WhoIsRecursive, ShellCommand.WhoAmIRecursive],
    kind: ShellLineKind.Output,
    text: 'erik → engenheiro → construtor → curioso → criança de 9 anos com uma guitarra',
  },
  {
    commands: [ShellCommand.Stack],
    kind: ShellLineKind.Output,
    text: [
      'sistemas de llm (erikunha.dev): vercel ai sdk + anthropic haiku 5.5 em um endpoint no ar; os harnesses de eval avaliam um corpus contra o modelo no ar e condicionam a troca de modelo no CI, com um juiz llm exigido em 41 casos rotulados com 0,85 de concordância',
      'orquestração de agentes: langchain, langgraph, langsmith (ferramentas); agente langchain, seis ferramentas, verificador de afirmações (ledgerlens, pessoal); skills, hooks e políticas de guarda do claude code e do codex (uso diário)',
      'servidores mcp: get_profile e ask_erik',
      'guardrails: barreira contra injeção, detector de vazamento em streaming, orçamento de gasto no redis que falha fechado, kill switch',
      'rag: busca de políticas com faiss e reescrita de consulta (ledgerlens, projeto pessoal, fora de produção)',
      'backend: node.js, python, fastify, express, typeorm, postgresql, mongodb: migração escrita à mão, correção de filtro de 14 → 74 correspondências (raylu); api express de 40s → <2s (venturus)',
      'apis: rest, json:api, gateway bff (sbf), notificações websocket stomp/sockjs (confidencial), webhooks, firebase cloud messaging, sequelize (mb labs), jwt, pug (venturus), nextauth (sbf)',
      'frontend: react, next.js, typescript, javascript: motor de tabela com 94,7% de cobertura de linhas (raylu); angular, rxjs, ngrx, stencil: caixa com mais de 40M de transações por ano (betsson)',
      'ui: tanstack table e query, plate, tailwind css, radix, storybook (raylu); styled-components, webpack (sbf); redux toolkit, ngrx, máquinas de estado assíncronas em rxjs; angular elements (zup); primeng, pwa (confidencial)',
      'plataforma web: ssr, ssg, isr (sbf); seo técnico; web components com stencil (betsson) e custom elements (zup); core web vitals, cls de 0,166 → 0 em uma rota (raylu); wcag 2.2 aa, wai-aria; i18n (encora)',
      'plataformas anteriores: react native, electron, redux (mb labs); vue.js',
      'dados: postgresql, mongodb, etl de redis → postgresql (venturus), ms sql server (mb labs)',
      'gateway de ia: vercel ai gateway',
      'nuvem: aws s3 + cloudfront (zup, encora), codepipeline (zup), codebuild (zup, encora), ec2 + rds + nginx (mb labs), nginx (confidencial), docker, vercel',
      'entrega: github actions (betsson, confidencial), jenkins (venturus), docker compose (venturus), sentry (sbf), husky (betsson, confidencial), eslint, releases com bash e ssh (confidencial)',
      'testes: playwright, jest, wiremock (betsson); react testing library, chromatic (raylu); msw (sbf); vitest, testes de mutação com stryker (erikunha.dev); karma, jasmine (encora, venturus); detox, spectron (mb labs)',
      'python: agentes langchain e langgraph, rag com faiss, evals (ledgerlens, vault-of-loci)',
    ].join('\n'),
  },
  {
    commands: [ShellCommand.Now],
    kind: ShellLineKind.Output,
    text: nowCurrently[SITE_LOCALE.pt],
  },
  {
    commands: [ShellCommand.Contact],
    kind: ShellLineKind.Output,
    text: `e-mail: ${EMAIL_ADDRESS}`,
  },
];

export const shellResponses: Record<SiteLocale, ShellResponse[]> = {
  [SITE_LOCALE.en]: SHELL_RESPONSES,
  [SITE_LOCALE.pt]: SHELL_RESPONSES_PT,
};
