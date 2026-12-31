import { READING_PATHS } from './reading-paths';
import { localizedPath, SITE_LOCALE, type SiteLocale } from './site-locale';
import { social } from './social';

export const HIRING_REASONS = [
  'Frontend, at Raylu: he rebuilt the four main investor list screens with React, Next.js and TypeScript. Link: the CV.',
  "Backend, at Raylu: he fixed a team filter in Fastify, TypeORM and PostgreSQL with an EXISTS subquery. One owner's matches went from 14 to the correct 74. Link: the CV.",
  'Frontend and performance, at Raylu: he rebuilt the four main list screens in Next.js and React, and on the pipelines route layout shift fell from 0.166 to 0 in production builds. Link: the CV.',
  'Frontend at regulated scale, at Betsson: he built the cashier micro-frontend platform that every deposit and payout across the group passes through, on 40M+ transactions a year. Link: the CV.',
  'Frontend with business results, at Grupo SBF (Nike Brazil and Centauro): 20+ A/B experiments raised conversion about 10%, and page load fell about 32%. Link: the CV.',
  'Backend, at Raylu: he wrote a PostgreSQL migration by hand, with a rehearsed backfill and a tested rollback. Link: the CV.',
  'Applied AI, on this portfolio: a model change ships only if CI passes an eval against the live model. Link: ERIKUNHA.DEV.',
  'AI agents, in LedgerLens (personal project): the full agent with a verifier scored 0.82 on correctness against 0.55 for a ReAct agent. Link: LEDGERLENS.',
  'Judgement over AI output, in how he works: the agent drafts, and deterministic checks and a separate reviewer decide. Link: ERIKUNHA.DEV.',
] as const;

export const HIRING_ANSWER_EXAMPLE: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: `Erik's strongest case is his full-stack work at Raylu, where he rebuilt the four main investor list screens in React and Next.js. He also fixed a backend filter in PostgreSQL that returned 14 matches for one owner instead of the correct 74 (${social.site}${READING_PATHS.cv}). Name the role in your next question.`,
  [SITE_LOCALE.pt]: `O argumento mais forte do Erik é o trabalho full-stack na Raylu, onde ele reescreveu as quatro principais telas de listagem para investidores em React e Next.js. Ele também corrigiu um filtro no backend em PostgreSQL que retornava 14 resultados para um proprietário em vez dos 74 corretos (${social.site}${localizedPath(SITE_LOCALE.pt, READING_PATHS.cv)}). Cite a vaga na próxima pergunta.`,
};
