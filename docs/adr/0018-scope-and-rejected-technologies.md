# 0018. Scope stays small, and these technologies stay rejected

Date: 2026-12-15
Status: Accepted
Locks: content is typed TypeScript in `content/*.ts`, validated by Zod at build time, in English and pt-BR; analytics are Vercel Web Analytics, Speed Insights and the first-party field vitals at `/api/vitals`; error reporting is the `/api/log` endpoint on Upstash
Rejects: GraphQL; Cloudflare Workers; multi-region deploy; Sentry by default; CAPTCHA on the contact form; per-section routes; a state management library; a CMS; a blog or MDX content engine; a light theme; locales beyond pt-BR and EN; auth, accounts and comments
Log: [2026-05-13 no CAPTCHA](../decisions/2026-05.md#2026-05-13-3c77), [2026-05-13 single page composition](../decisions/2026-05.md#2026-05-13-0abb), [2026-05-13 no CMS](../decisions/2026-05.md#2026-05-13-0bda), [2026-05-18 /api/log over Sentry](../decisions/2026-05.md#2026-05-18-1021), [2026-05-23 three rejections narrowed](../decisions/2026-05.md#2026-05-23-bfcc), [2026-08-30 bilingual in scope](../decisions/2026-08.md#2026-08-30-c455), [2026-11-24 field vitals](../decisions/2026-11.md#2026-11-24-a787)

## Context

The early log rejected a CMS, CAPTCHA, per-section routes and Sentry with reasons, and `AGENTS.md` names GraphQL, Cloudflare Workers, multi-region deploy and a state management library as rejected earlier. The log carries no entry for those four, so this record holds the rejection. Three rejections were narrowed on 2026-05-23: the design system exists as a documentation surface, MDX serves `/design-system/*` only, and per-section routes stayed rejected for the portfolio itself. Bilingual pt-BR and EN became in scope on 2026-08-30 as a translation of one site, with the language set by the address and no i18n framework.

## Decision

Every item in `Rejects:` stays out until a record supersedes this one. A request that names one answers with this record. A scope item that `AGENTS.md` lists as out of scope unless asked needs the owner to ask.

## Consequences

- A plan that adds one of these items is blocked at `plan-review` with a link to this record.
- The contact form defends with a honeypot and the rate limit, not a CAPTCHA.

## Revisit triggers

- Spam volume on the contact form justifies a challenge.
- The error volume needs stack grouping that `/api/log` cannot give.
- The site needs a second language beyond pt-BR and EN, or a section that earns its own route.

## Enforced by

- The `plan-review` skill checks a plan against the rejected list.
- `validate-content` validates `content/*.ts` against the Zod schemas.
- Review holds the rest; no gate names a rejected technology.
