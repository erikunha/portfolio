# Engineering Knowledge Base

> Engineering documentation for the routes, rendering model, integrations and development checks in this repository.

## What this is

A personal portfolio and reference web system.
- **Stack:** Next.js 16 (App Router, `cacheComponents`/PPR) · React 19 · TypeScript strict · Tailwind v4 (`@theme`) · pnpm · Vercel (Fluid Compute).
- **Shape:** a homepage (`/`) composed of 9 terminal-themed section components plus a footer, reading views (`/summary`, `/cv`) with pt-BR twins (`/pt`, `/pt/cv`, `/pt/summary`), localized links (`/links`, `/links/en`), design-system MDX pages and `/api/*` handlers (including an AI "ask Erik" endpoint and a read-only MCP server).
- **Languages:** English at the bare address, pt-BR under `/pt` (`/links` is the pt-BR links page, `/links/en` the English one). The address alone picks the language.

## How to use these docs

Read in order for onboarding; jump by topic once productive.

| #   | Doc                                                                       | Covers                                                                                                            |
| --- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| -   | [README.md](./README.md) (this file)                                      | Index, executive summary, repo map                                                                                |
| 01  | [architecture.md](./01-architecture.md)                                   | High-level architecture, repo structure, layers, dependency graph                                                 |
| 02  | [domain.md](./02-domain.md)                                               | What the product is, users, the content-as-domain model, entities                                                 |
| 03  | [rendering-and-data-flow.md](./03-rendering-and-data-flow.md)             | Routing tree, RSC/PPR rendering pipeline, end-to-end data flows + sequence diagrams                               |
| 04  | [components-and-state.md](./04-components-and-state.md)                   | Component hierarchy, sections, design system, state ownership                                                     |
| 05  | [api-and-integrations.md](./05-api-and-integrations.md)                   | `defineHandler`, API routes, external integrations, security surface                                              |
| 06  | [ai-development.md](./06-ai-development.md)                               | How AI participates in development: AGENTS.md, hooks, skills, rules, MCP, the review/verification/learning system |
| 07  | [workflows.md](./07-workflows.md)                                         | Local dev, build, testing, CI/CD, releases, debugging                                                             |
| 08  | [performance-and-accessibility.md](./08-performance-and-accessibility.md) | Perf budgets + techniques, a11y architecture                                                                      |
| 09  | [hidden-knowledge.md](./09-hidden-knowledge.md)                           | Tribal knowledge, surprising behaviors, conventions                                                               |
| 10  | [findings-and-debt.md](./10-findings-and-debt.md)                         | Constraints and known limits of the implementation                                                                       |
| 11  | [onboarding.md](./11-onboarding.md)                                       | Onboarding path for new contributors                                                                              |

### Canonical docs that already exist (not duplicated here)

These live at the repo root and remain authoritative. This knowledge base **routes to them**, it does not copy them:
- **`ARCHITECTURE.md`** - the system design: requirements, rendering model, the ask and contact flows, observability, security and CI.
- **`STANDARDS.md`** - the engineering bar: 12 domain chapters, each naming its enforcement mechanism.
- **`DECISIONS.md`** - the running ADR log (append-only decisions with reversibility notes).
- **`AGENTS.md`** (imported by `CLAUDE.md`) + **`.claude/rules/*.md`** + **`.agents/skills/`** - the AI-agent instruction surface (see doc 06).
- **`REVIEW.md`** - what a review reports and what it skips. **`CONTRIBUTING.md`** - branch, commit and pull request flow.
- **`docs/handbook/`** - lessons, review and release flow, and the engineering standards narrative (see [handbook/README.md](./handbook/README.md)).

## Executive summary

- **Default-RSC, static-first.** `components/SiteHome.tsx` composes 9 section components and a footer. Client islands are the exception (`ARCHITECTURE.md` section 3).
- **Content is typed data, validated at build.** `content/*.ts` modules supply section data; Zod schemas parse them and `pnpm validate-content` checks the set.
- **The API layer is a BFF.** A `defineHandler` envelope enforces a fixed `cross-site check → rate-limit → bounded read → parse → validate → handle` order; `/api/ask` is a bespoke streaming handler. State lives in Upstash Redis. Rate limiting and dedup fail open; the `/api/ask` budget reservation fails closed with 503.
- **State is minimal.** One React context (section navigation), no state-management library, no URL state. External stores (`useSyncExternalStore` over `createListeners` in `lib/listeners.ts`) hold the rest. Motion preference lives in the DOM (`body[data-motion]`, persisted under the `erik.motion` localStorage key), and islands coordinate through window `CustomEvent`s.
- **Mechanical gates enforce the standards:** git hooks at commit and push time, and a CI chain covering lint, types, content schemas, bundle size, performance, accessibility and security. Doc 06 separates configured agent tooling, documented workflow and enforced checks.

## Repository map (top level)

```
portfolio/
├── app/                  Next.js App Router: routes, layouts, API handlers, design-system MDX
│   ├── (en)/             English routes and their root layout (html lang en-US); page.tsx is the composition root (RSC)
│   │   └── design-system/   MDX pages (overview, tokens, components, enforcement, changelog, foundations/*, primitives/*)
│   ├── (pt)/             pt-BR routes and their root layout (html lang pt-BR)
│   ├── _lib/             shared page-metadata builders (canonical, alternates, Open Graph)
│   ├── api/              route handlers (ask, contact, healthz, status, psi-refresh, mcp, ...)
│   └── css/              Tailwind v4 entry + @theme tokens + base/crt/animations/print/forced-colors + components-*.css layers
├── components/           sections/ (RSC sections and nested content) · client/ (islands) · responsive/ (chrome) · links/ (/links page) · reading/ (/cv and /summary) · ErrorPages/ · SiteShell · AppShell · ErrorBoundary · RootShell (fonts, JSON-LD, motion bootstrap, Vercel RUM shared by both root layouts)
├── design-system/        reusable primitives (Badge, Button, CmdLine, Field, ...)
├── content/              typed content modules (English and pt-BR) + central Zod schema registry + eval corpus
├── lib/                  BFF/server core: env, server/ (defineHandler, body limits, cron auth), rate-limit, ask/*, eval/*, links/*, telemetry, integrations
├── next.config.ts        cacheComponents, static security headers, MDX pipeline
├── scripts/             gate/tooling scripts (validate-content, check-*, ask-eval, ci-full, ...)
├── __tests__/           Vitest suites that hold repo-wide invariants (docs counts, content parity, API behavior, meta checks)
├── tests/               Playwright e2e, a11y (axe), visual regression, shared mocks
├── .agents/             project skills the CI review applies
├── .claude/             agent configuration the CI review reads: path-scoped rules, the read-only review agent, permissions baseline
├── .husky/              pre-commit, commit-msg and pre-push hooks
├── .github/workflows/   ci.yml plus CodeQL, mutation, post-deploy smoke, ask-eval, rollback-rehearsal, tool-pins, lockfile-resolution-probe, high-risk-label, claude and claude-review
└── ARCHITECTURE.md · STANDARDS.md · DECISIONS.md · AGENTS.md · REVIEW.md   (canonical root docs)
```

See [01-architecture.md](./01-architecture.md) for the layered view and dependency graph.
