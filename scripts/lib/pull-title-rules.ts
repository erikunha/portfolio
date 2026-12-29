import { RETIRED_CLAIMS, type RetiredClaim } from '@/evals/ask/retired-claims';

export type Claim = Pick<RetiredClaim, 'name' | 'hits'>;

export const isClientClaim = ({ name }: Claim): boolean => name.includes('client');

export const states = ({ hits }: Claim, text: string): boolean => hits(text).length > 0;

const CLIENT_CLAIMS: readonly Claim[] = RETIRED_CLAIMS.filter(isClientClaim);
if (CLIENT_CLAIMS.length === 0) throw new Error('github city: no check for the client name');

const INTERNAL_TITLES: readonly { reason: string; pattern: RegExp }[] = [
  {
    reason: 'work number',
    pattern:
      /\b(?:spec|task|milestone|phase|wave|sprint|tier|step|pr|fr|sc)s?[\s#-]*\d|\b[mpst]\d{1,3}\b|\bunit [a-z](?:-[a-z])?\b/i,
  },
  {
    reason: 'work number',
    pattern:
      /\b(?:WS|PF|[BDMPRST])\d{1,4}\b|\b[Pp]hase (?:[A-Z]|[IVX]+)\b|\bPR-[A-Z]\b|\b[A-Z]{2,}-0\d*\b/,
  },
  {
    reason: 'private tooling',
    pattern:
      /\b(?:claude|codex|copilot|greptile|harness|handoff|subagents?|spec|specs? files|workstream|skills?|superpowers|worktrees?|bash-guard|architect-gate|\d+-agent)\b/i,
  },
];

export function withheldReason(
  title: string,
  claims: readonly Claim[] = CLIENT_CLAIMS,
): string | null {
  if (claims.some((claim) => states(claim, title))) return 'confidential name';
  return INTERNAL_TITLES.find(({ pattern }) => pattern.test(title))?.reason ?? null;
}
