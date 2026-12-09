import { NOW_CURRENTLY, WHOIS_TITLE } from './now-currently';
import type { ShellResponse } from './schemas';
import { ShellCommand, ShellLineKind } from './shell-ui';
import { SITE_LOCALE } from './site-locale';
import { EMAIL_ADDRESS } from './social-urls';

export const SHELL_RESPONSE_LANG = SITE_LOCALE.en;

const SHELL_RESPONSES: ShellResponse[] = [
  {
    commands: [ShellCommand.Help],
    kind: ShellLineKind.Output,
    text: 'commands: help · whois · whois --recursive · whoami · whoami --recursive · cat stack.md · cat ~/.now · contact · ask <question> · privacy [forget [<n|id|--all>]] · clear\nanything else → sent to Claude, which only answers questions about Erik',
  },
  {
    commands: [ShellCommand.WhoIs, ShellCommand.WhoAmI],
    kind: ShellLineKind.Output,
    text: `erik · ${WHOIS_TITLE} · TypeScript, JavaScript, Python, Node.js, Fastify, PostgreSQL, MongoDB, Redis, React, Next.js, Angular, Tailwind CSS, AWS, Docker · LangChain, LangGraph, LangSmith, Vercel AI SDK, LLM systems and evals`,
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
      'llm systems: vercel ai sdk + anthropic haiku 5.5 on a live endpoint, model swaps gated by a CI eval (erikunha.dev)',
      'eval harnesses: corpus graded against the live model; llm judge gated on 30 human-labelled cases at 0.85 agreement (erikunha.dev)',
      'agent orchestration: langchain, langgraph, langsmith (tools); langchain agent, six tools, claim verifier (ledgerlens, personal); claude code and codex skills, hooks and guard policies (daily)',
      'mcp servers: get_profile and ask_erik on erikunha.dev',
      'guardrails: injection gate, streaming leak detector, redis spend budget that fails closed, kill switch (erikunha.dev)',
      'rag: faiss policy search with query rewriting (ledgerlens, personal project, not production)',
      'tracing: langfuse over opentelemetry, behind an env flag (erikunha.dev)',
      'backend: node.js, python, fastify, express, typeorm, drizzle orm, postgresql, mongodb: hand-written migration, filter fix 14 → 75 matches (raylu); express api 40s → <1s (venturus)',
      'apis: rest, json:api, bff gateway (sbf), websocket stomp/sockjs notifications (confidential), webhooks, firebase cloud messaging, sequelize (mb labs), jwt, pug (venturus), nextauth (sbf)',
      'frontend: react, next.js, typescript, javascript: table engine at 94.7% line coverage (raylu); angular, rxjs, ngrx, stencil: cashier at 40M+ tx/yr (betsson)',
      'ui: tanstack table and query, plate, tailwind css, radix, storybook (raylu); styled-components, webpack, google optimize, google analytics (sbf); redux toolkit, ngrx, rxjs async state machines; angular elements (zup); primeng, chart.js, fullcalendar, bryntum, google maps api, pwa (confidential)',
      'web platform: ssr, ssg, isr (sbf); technical seo; web components via stencil (betsson) and custom elements (zup); core web vitals, cls 0.166 → 0 on one route (raylu); wcag 2.2 aa, wai-aria; i18n (encora)',
      'earlier platforms: react native, electron, redux, redux saga, lerna, yarn workspaces, fastlane, sqlite (mb labs); vue.js',
      'data: postgresql, mongodb, redis → postgresql etl (venturus), ms sql server and sqlite (mb labs)',
      'ai providers: anthropic api (erikunha.dev), openai, google generative ai, vertex ai, vercel ai gateway',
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

export default SHELL_RESPONSES;
