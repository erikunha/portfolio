import { SITE_LOCALE, type SiteLocale } from './site-locale';

export const HIRING_REASONS = [
  'Frontend and performance, at Raylu: he rebuilt the four main list screens in Next.js and React, and on the pipelines route layout shift fell from 0.166 to 0 in production builds. Link: the CV.',
  'Frontend at regulated scale, at Betsson: he built the cashier micro-frontend platform that every deposit and payout across the group passes through, on 40M+ transactions a year. Link: the CV.',
  'Frontend with business results, at Grupo SBF (Nike Brazil and Centauro): 20+ A/B experiments raised conversion about 10%, and page load fell about 32%. Link: the CV.',
  'Backend, at Raylu: he wrote a PostgreSQL migration by hand, with a rehearsed backfill and a tested rollback. Link: the CV.',
  'Applied AI, on this portfolio: a model change ships only if CI passes an eval against the live model. Link: ERIKUNHA.DEV.',
  'AI agents, in LedgerLens (personal project): the full agent with a verifier scored 0.82 on correctness against 0.55 for a ReAct agent. Link: LEDGERLENS.',
  'Judgement over AI output, in how he works: the agent drafts, and deterministic checks and a separate reviewer decide. Link: ERIKUNHA.DEV.',
] as const;

export const HIRING_ANSWER_EXAMPLE: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]:
    "Erik's strongest case is measured frontend work: at Raylu he rebuilt the four main list screens in Next.js and React, and layout shift on the pipelines route fell from 0.166 to 0 in production builds. He also ships applied AI behind a gate: on this portfolio, a model change goes live only if CI passes an eval against the live model (https://github.com/erikunha/portfolio). Name the role in your next question.",
  [SITE_LOCALE.pt]:
    'O argumento mais forte do Erik é frontend com resultado medido: na Raylu, ele reconstruiu as quatro telas principais de listagem, e o layout shift na rota de pipelines caiu de 0,166 para 0 em builds de produção. Ele também faz IA aplicada com controle: neste portfólio, uma troca de modelo só vai ao ar se passar em um eval no CI (https://github.com/erikunha/portfolio). Cite a vaga na próxima pergunta.',
};
