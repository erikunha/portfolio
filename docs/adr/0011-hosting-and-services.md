# 0011. Hosting and third-party services are Vercel, Upstash, Resend and the AI Gateway

Date: 2026-12-15
Status: Accepted
Locks: Vercel with the Node runtime; Upstash Redis for rate limits and the KV log; Resend for contact mail; the Vercel AI Gateway for the ask model call
Log: [2026-05-13 Vercel end to end](../decisions/2026-05.md#2026-05-13-29d2), [2026-05-13 Upstash Redis](../decisions/2026-05.md#2026-05-13-3373), [2026-05-13 Resend](../decisions/2026-05.md#2026-05-13-c5f5), [2026-05-21 ask on the AI Gateway](../decisions/2026-05.md#2026-05-21-9cc1)

## Context

The first log entries record each service as replaceable: Redis through any Redis compatible store (about half a day) and Resend through Postmark or SES (about two hours). Together they shape the runtime: route handlers on the Node runtime, an Upstash REST client and one environment seam.

## Decision

These four services are the production dependencies of the site. A new SaaS vendor needs a record that names what it replaces or why nothing existing fits. The environment variables an application reads go through `lib/env.ts` and are listed in `.env.example`.

## Consequences

- Error reporting reuses Upstash (see 0018), so no error vendor is added.
- A route reads its environment through one typed seam.

## Revisit triggers

- A service doubles in price or loses the free tier this site fits in.
- Vercel changes Fluid Compute limits below the `maxDuration` values the routes set.

## Enforced by

- `style/noProcessEnv` in Biome fails a `process.env` read in the files its `biome.json` override lists (API routes, `lib`, the logic folders of features, `evals`). `lib/env.ts`, `lib/env-build.ts` and a `biome-ignore` with its reason are the exceptions.
- `pnpm check:dependency-vetting` reports a new direct dependency with no entry.
- Review holds the choice of vendor; no gate does.
