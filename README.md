# erikunha.dev

**Erik Cunha, Senior Full-Stack Engineer.** 8+ years of production software experience in payments, retail, banking and healthcare. I build React interfaces and Node.js APIs backed by PostgreSQL. This portfolio also runs a live AI assistant with automated evaluations. [Read the CV](https://www.erikunha.dev/cv).

A Next.js 16 application on Vercel (Fluid Compute): an RSC-first homepage of terminal-module sections plus a footer, with client islands by exception, a streaming LLM endpoint, a durable contact form, and CI gates for performance, accessibility and bundle size.

**Live:** [erikunha.dev](https://www.erikunha.dev)

<p>
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000?logo=nextdotjs&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white" />
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white" />
  <img alt="Vercel" src="https://img.shields.io/badge/Vercel-Fluid_Compute-000?logo=vercel&logoColor=white" />
  <img alt="pnpm 10" src="https://img.shields.io/badge/pnpm-10+-F69220?logo=pnpm&logoColor=white" />
  <img alt="Node 26" src="https://img.shields.io/badge/Node-26-417E38?logo=nodedotjs&logoColor=white" />
  <img alt="Biome" src="https://img.shields.io/badge/Biome-lint%20%2B%20format-60A5FA?logo=biome&logoColor=white" />
  <img alt="Vitest" src="https://img.shields.io/badge/Vitest-unit-6E9F18?logo=vitest&logoColor=white" />
  <img alt="Playwright" src="https://img.shields.io/badge/Playwright-E2E%20%2B%20a11y-2EAD33?logo=playwright&logoColor=white" />
  <img alt="Lighthouse CI" src="https://img.shields.io/badge/Lighthouse-CI%20gates-F44B21?logo=lighthouse&logoColor=white" />
  <img alt="Anthropic" src="https://img.shields.io/badge/Anthropic-Haiku%205.5-D97757?logo=anthropic&logoColor=white" />
  <img alt="License" src="https://img.shields.io/badge/code-MIT-blue" />
</p>

---

Lighthouse CI gates the category scores and the timings on the 30 routes the Lighthouse config lists, the axe scan fails CI, and the client-chunk and per-route first-load JS budgets are gates in the `build` job.
`ARCHITECTURE.md` describes the system; `DECISIONS.md` indexes the decision log (`docs/decisions/`) and the numbered records in `docs/adr/`.

The AI feature is a streaming `ask` endpoint (Vercel AI Gateway + Anthropic Haiku 5.5, prompt-cached, rate-limited, budget-capped) with a correctness eval suite and a visible metrics panel. Agent-readiness surfaces include `/.well-known/agent.json` and a minimal MCP server.

The terminal homepage is complemented by `/summary`, `/cv`, `/privacy`, `/links` (pt-BR), `/links/en`, the pt-BR twins `/pt`, `/pt/cv`, `/pt/summary` and `/pt/privacy`, and 20 `/design-system` documentation pages (overview, tokens, components, enforcement, changelog, three foundations and twelve primitives).
Every page, the 404 pages and the route error pages included, renders through one shell: the same topbar, site menu, dock and position line.
The English and pt-BR routes live in two route groups, each with its own root layout and `<html lang>`.

---

## Stack

| Technology                              | Purpose                                                                                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js 16 (App Router)                 | RSC-first static generation with selective client islands                                                                                                 |
| React 19                                | Server components + streaming hydration                                                                                                                   |
| TypeScript strict                       | `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`; `pnpm typecheck` runs `tsc` from TypeScript 7                                                   |
| Vercel AI Gateway + Anthropic Haiku 5.5 | Streaming `/api/ask` with prompt caching and cost tracking                                                                                                |
| Upstash Redis                           | Rate limiting, budget cap, KV interaction log                                                                                                             |
| Tailwind v4 (via PostCSS)               | Utility-first styling; shared design tokens authored in `app/css/theme.css` under `@theme {}`. No CSS Modules, no Style Dictionary, no build-time token pipeline |
| Design system (`/design-system`)        | 11 components (all server-compatible), docs CopyButton helper, `@theme` tokens and live docs                                               |
| Resend                                  | Contact and alert mail                                                                                                                                    |
| Vercel Web Analytics + `/api/vitals`    | Page views and field LCP, INP and CLS                                                                                                                     |
| Biome                                   | Lint + format in a single Rust binary                                                                                                                     |
| Vitest + Playwright                     | Unit (80% lines, 70% branches) + E2E across eight Playwright projects + axe-core a11y CI suite + Argos visual diffs                                    |
| Lighthouse CI                           | LCP, TBT, CLS and the category scores gated on the 30 routes the Lighthouse config lists (performance ≥95 desktop / ≥90 mobile, accessibility and SEO = 100, best practices ≥95); INP gated by the lab guard in `tests/inp` (p98 per control under 200ms at 4x CPU) |
| Stryker                                 | Mutation testing, weekly and on the changed files of a pull request; a canary run in CI proves the runner still kills mutants                                                                         |
| pnpm 10+ / Node 26                                        | Strict dependency resolution, content-addressed store                                                                                                     |

---

## Quickstart

Use the Node version `.nvmrc` pins (`nvm use`); `pnpm run doctor` flags a mismatch.

```bash
git clone git@github.com:erikunha/portfolio.git
cd portfolio
pnpm install
pnpm run doctor                   # checks Node, pnpm, gitleaks, hooks, browsers
cp .env.example .env.local   # fill in API keys
pnpm dev                      # http://localhost:3000
pnpm verify:staged --plan     # preview the unit tests for staged files
```

| Command                                                      | Purpose                                                                                   |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `pnpm validate-content`                                      | Zod validation of every `content/*.ts` module                                             |
| `pnpm verify:staged` | Commit checks on the Git index. See [how to choose additional tests](AGENTS.md#done-means-verified) |
| `pnpm test` / `pnpm test:e2e` | Vitest / Playwright. Pass a file path for focused checks. |
| `pnpm build` / `pnpm check` / `pnpm typecheck` | Production build, Biome and TypeScript diagnostics |
| `pnpm ci:full`                                               | The CI checks, one stage at a time, failed ones first; it lists those it does not run (`--linux` adds Linux e2e) |
| `pnpm bundle-check` / `pnpm route-js-check`                  | Global client-chunk sum / per-route first-load JS gate (both need a build)                |
| `pnpm lhci` / `pnpm lhci:mobile`                             | Lighthouse CI against a running production server (desktop / mobile)                      |
| `pnpm gates:runtime [--skip-build]`                          | Build, start a server, advisory Lighthouse, blocking axe and Chromium e2e                 |
| `pnpm ask:eval`                                              | `/api/ask` correctness, jailbreak and cost eval; writes `ask-eval-result.json`            |
| `pnpm test:mutation`                                         | Stryker mutation run (weekly in CI)                                                       |
| `pnpm generate:og` / `pnpm generate:icons`                   | Regenerate `public/og.png` and `og-pt.png` / the favicon and app icons                    |
| `pnpm generate:lastmod`                                      | Move the sitemap `lastmod` of each route whose page or `content/` files changed (`--check` fails on a stale ledger) |
| `pnpm changelog:sync`                                        | Regenerate the design-system changelog page from `(design-system)`-scoped commits         |

Static content renders without environment variables. Without service credentials, `/api/ask` rejects budget reservation, `/api/contact` cannot save messages, and `/api/lighthouse` returns unavailable scores with `no-store`. See `.env.example` for the full variable list.

---

## Refresh the Measured data now

The home is static and the Measured data is cached, so a refresh needs a call.
Besides the daily cron, you can run `gh workflow run measured-refresh.yml -f target=all` (`psi`, `ask` or `all`).
It needs the `CRON_SECRET` repository secret, equal to Vercel's.
Details: [`docs/07-workflows.md`](./docs/07-workflows.md#refresh-the-measured-data-now).

## Testing the links feed

For deterministic `/links` feed data, set `E2E_LINKS_FEED_FIXTURE=tests/e2e/fixtures/links-feed.json` during both `pnpm build` and `pnpm start`.
CI uses the fixture for the latest video and five history rows, including cache revalidation.
A local run of `tests/visual/visual.spec.ts`, or of the feed skeleton checks in `loading-states.spec.ts`, needs it too, because a live feed changes the height of the history column.

The loader applies the same URL normalizer as the live RSS parser to the fixture and returns it without the Shorts filter.
Thumbnails still pass through the real Next.js image optimizer and need access to `i.ytimg.com`.
Vercel deployments ignore the flag.
Without it, the server loads the live YouTube feed.

The `links-en` test in `tests/visual/visual.spec.ts` fails with "the build did not use E2E_LINKS_FEED_FIXTURE=tests/e2e/fixtures/links-feed.json ... rebuild with it set" when the build on disk lacks the flag.
`pnpm gates:runtime` sets it for its build and server, so that route needs no manual export.

## Reference docs

| Doc                                    | What it covers                                                          |
| -------------------------------------- | ----------------------------------------------------------------------- |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md) | System design: rendering model, ask and contact flows, observability, security, CI |
| [`STANDARDS.md`](./STANDARDS.md)       | Engineering rules by chapter, each saying how it is held                           |
| [`DECISIONS.md`](./DECISIONS.md)       | Generated index of the decision log, locked and rejected list first |
| [`AGENTS.md`](./AGENTS.md)             | Instructions for coding agents working in this repository (`CLAUDE.md` imports it) |
| [`REVIEW.md`](./REVIEW.md)             | What a review reports and what it skips                                 |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | Branch names, commit format and the pull request flow                   |
| [`SECURITY.md`](./SECURITY.md)         | Reporting a vulnerability                                               |
| [`docs/`](./docs/README.md)            | Engineering knowledge base (rendering, components, API, workflows) and the `handbook/` |

---

## License

Source code: MIT. Content (copy, CV data, opinions, biographical material): all rights reserved. Forking to learn from the architecture is welcome; replacing my name with yours is not.
