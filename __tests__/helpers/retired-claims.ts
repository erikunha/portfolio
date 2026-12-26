import { RETIRED_CLAIMS as ANSWER_CLAIMS, type RetiredClaim } from '@/evals/ask/retired-claims';

const PAGE_CLAIMS: RetiredClaim[] = [
  {
    name: 'error report sent',
    pattern: /report sent|relat[óo]rio enviado/i,
    reason:
      'the error page posts its report without waiting for the answer and may drop it, so no surface may say the report was sent',
  },
];

export const RETIRED_CLAIMS: RetiredClaim[] = [...ANSWER_CLAIMS, ...PAGE_CLAIMS];

export const RENDERED_ROUTES = [
  '/',
  '/pt',
  '/summary',
  '/pt/summary',
  '/cv',
  '/pt/cv',
  '/links',
  '/links/en',
  '/design-system',
  '/design-system/tokens',
  '/design-system/components',
  '/design-system/enforcement',
  '/design-system/changelog',
  '/llms.txt',
  '/api/erik.json',
  '/.well-known/agent.json',
] as const;
