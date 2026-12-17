# Engineering Knowledge Base

> Engineering documentation for the routes, rendering model, integrations and development checks in this repository.

## What this is

A personal portfolio.

- **Stack:** Next.js 16 (App Router, `cacheComponents`/PPR) · React 19 · TypeScript strict · Tailwind v4 (`@theme`) · pnpm · Vercel (Fluid Compute).
- **Shape:** a homepage (`/`) composed of 9 terminal-themed section components plus a footer, reading views (`/summary`, `/cv`) with pt-BR twins (`/pt`, `/pt/cv`, `/pt/summary`), localized links (`/links`, `/links/en`), design-system MDX pages and `/api/*` handlers (including an AI "ask Erik" endpoint and a read-only MCP server).
- **Languages:** English at the bare address, pt-BR under `/pt` (`/links` is the pt-BR links page, `/links/en` the English one). The address alone picks the language.

## How to use these docs

Read in order to onboard. Jump by topic after that.

| #   | Doc                                                                       | Covers                                                                                                            |
| --- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| -   | [README.md](./README.md) (this file)                                      | Index, summary, repo map                                                                                |
| 01  | [architecture.md](./01-architecture.md)                                   | High-level architecture, repo structure, layers, dependency graph                                                 |
| 02  | [domain.md](./02-domain.md)                                               | What the product is, users, the content-as-domain model, entities                                                 |
| 03  | [rendering-and-data-flow.md](./03-rendering-and-data-flow.md)             | Routing tree, RSC/PPR rendering pipeline, end-to-end data flows + sequence diagrams                               |
| 04  | [components-and-state.md](./04-components-and-state.md)                   | Component hierarchy, sections, design system, state ownership                                                     |
| 05  | [api-and-integrations.md](./05-api-and-integrations.md)                   | `defineHandler`, API routes, external integrations, security surface                                              |
| 06  | [ai-development.md](./06-ai-development.md)                               | How AI participates in development: AGENTS.md, hooks, skills, rules, MCP, the review/verification/learning system |
| 07  | [workflows.md](./07-workflows.md)                                         | Local dev, build, testing, CI/CD, releases, debugging                                                             |
| 08  | [performance-and-accessibility.md](./08-performance-and-accessibility.md) | Perf budgets + techniques, a11y architecture                                                                      |
| 09  | [hidden-knowledge.md](./09-hidden-knowledge.md)                           | Tribal knowledge, surprising behaviors, conventions                                                               |
| 10  | [findings-and-debt.md](./10-findings-and-debt.md)                         | Constraints and known limits of the implementation                                                                |
| 11  | [onboarding.md](./11-onboarding.md)                                       | Onboarding path for new contributors                                                                              |

### Canonical docs at the repo root

- `ARCHITECTURE.md`: the system design (requirements, rendering model, the ask and contact flows, observability, security and CI).
- `STANDARDS.md`: 12 chapters of engineering rules, each naming its enforcement mechanism.
- `DECISIONS.md`: the generated index of the decision log (`docs/decisions/`, with reversibility notes) and of the numbered records in `docs/adr/`.
- `AGENTS.md` (imported by `CLAUDE.md`), `.claude/rules/*.md` and `.agents/skills/`: the AI-agent instructions (see doc 06).
- `REVIEW.md`: what a review reports and what it skips.
- `CONTRIBUTING.md`: branch, commit and pull request flow.
- `docs/handbook/`: lessons, review and release flow, and the engineering standards ([handbook/README.md](./handbook/README.md)).

## Summary

- Pages are server components and static by default. `app/_composition/SiteHome.tsx` composes 9 section components and a footer. Client islands are the exception (`ARCHITECTURE.md` section 3).
- `content/*.ts` modules supply section data. Zod schemas parse them, and `pnpm validate-content` checks the set.
- The API layer is a BFF. A `defineHandler` envelope runs the stages in a fixed order: cross-site check, rate limit, bounded read, parse, validate, handle. `/api/ask` is a bespoke streaming handler. State lives in Upstash Redis.
- State is minimal: one React context for section navigation, no state-management library and no URL state.
  External stores (`useSyncExternalStore` over `createListeners` in `lib/state/listeners.ts`) hold the rest.
  Motion preference lives in `body[data-motion]` and persists under the `erik.motion` localStorage key.
  Islands coordinate through window `CustomEvent`s.
- Git hooks and a CI chain enforce the standards: lint, types, content schemas, bundle size, performance, accessibility and security.

## Repository map (top level)

```
portfolio/
├── app/                  Next.js App Router: routes, layouts, API handlers, design-system MDX
│   ├── (en)/             English routes and their root layout (html lang en-US); page.tsx is the composition root (RSC)
│   │   └── design-system/   MDX pages (overview, tokens, components, enforcement, changelog, foundations/*, primitives/*)
│   ├── (pt)/             pt-BR routes and their root layout (html lang pt-BR)
│   ├── _composition/     composition root: SiteShell, SiteHome, SiteNotFound, RootShell, route error pages, sections that join features
│   ├── _lib/             shared page-metadata builders (canonical, alternates, Open Graph)
│   ├── api/              route handlers (ask, contact, healthz, status, psi-refresh, mcp, ...)
│   └── css/              Tailwind v4 entry + @theme tokens + base/crt/animations/print/forced-colors + components-*.css layers
├── components/           shared UI kernel: sections/ (home RSC sections) · client/ (shared islands) · responsive/ (chrome and motion until their feature moves) · AppShell · ErrorBoundary · Module · OptimizedImage
├── features/             one folder per feature (ask, contact, errors, links, measured, reading), each split into ui/ · server/ · model/ · wire/
├── design-system/        reusable primitives (Badge, Button, CmdLine, Field, ...)
├── content/              typed content modules (English and pt-BR) + central Zod schema registry + eval corpus
├── lib/                  shared server and client kernel: env, server/ (defineHandler, body limits, cron auth), rate-limit, errors, format, telemetry, integrations
├── evals/                product evals (ask/: runner, judge, calibration, corpus)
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
