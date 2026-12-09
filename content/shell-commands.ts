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
    text: `erik · ${WHOIS_TITLE} · TypeScript, Python, Node.js, PostgreSQL, MongoDB, React, Next.js, Angular · LangChain, LangGraph, LangSmith, LLM systems and evals`,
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
      'backend: node.js, fastify, typeorm, postgresql: hand-written migration, filter fix 14 → 75 matches (raylu); express api 40s → <1s (venturus)',
      'frontend: react, next.js, typescript: table engine at 94.7% line coverage (raylu); angular, rxjs, ngrx, stencil: cashier at 40M+ tx/yr (betsson)',
      'data: postgresql, redis, mongodb → postgresql etl (venturus), ms sql server (mb labs)',
      'cloud: aws s3 + cloudfront + codepipeline (zup, encora), ec2 + nginx (mb labs), docker compose, github actions, vercel',
      'testing: playwright, vitest, jest, wiremock, msw (betsson, sbf, raylu), stryker mutation (erikunha.dev)',
      'python: langchain agents, faiss rag, evals (ledgerlens, vault-of-loci)',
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
