# Engineering Knowledge Base

> Engineering documentation for the routes, rendering model, integrations and development checks in this repository.

## What this is

A personal portfolio.

- **Stack:** Next.js 16 (App Router, `cacheComponents`/PPR) · React 19 · TypeScript strict · Tailwind v4 (`@theme`) · pnpm · Vercel (Fluid Compute).
- **Shape:** a homepage (`/`) composed of 10 terminal-themed section components plus a footer, reading views (`/summary`, `/cv`) and a privacy page (`/privacy`), with pt-BR twins (`/pt`, `/pt/cv`, `/pt/summary`, `/pt/privacy`), localized links (`/links`, `/links/en`), design-system MDX pages and `/api/*` handlers (including an AI "ask Erik" endpoint and a read-only MCP server).
- **Languages:** English at the bare address, pt-BR under `/pt` (`/links` is the pt-BR links page, `/links/en` the English one). The address alone picks the language.

## How to use these docs

Start with [11-onboarding.md](./11-onboarding.md) to learn the code and ship through the gates.
Jump by topic after that.

| Doc | Read it to |
| --- | ---------- |
| [01-architecture.md](./01-architecture.md) | Understand the layers, repo structure, routes, rendering pipeline and data flows |
| [02-domain.md](./02-domain.md) | Understand the product, its users and the content model |
| [04-components-and-state.md](./04-components-and-state.md) | Work on components, sections, the design system or state |
| [05-api-and-integrations.md](./05-api-and-integrations.md) | Work on `defineHandler`, API routes, integrations or the security surface |
| [06-ai-development.md](./06-ai-development.md) | See how AI takes part: agent files, git hooks, pull-request review and the product eval |
| [07-workflows.md](./07-workflows.md) | Run, build, test, release and debug, and check the dependency guards |
| [08-performance-and-accessibility.md](./08-performance-and-accessibility.md) | Keep the performance budgets and the accessibility contract |
| [10-findings-and-debt.md](./10-findings-and-debt.md) | Know the constraints and known limits |
| [11-onboarding.md](./11-onboarding.md) | Join the project, and learn the conventions and surprising behaviors |
| [handbook/review-merge-release.md](./handbook/review-merge-release.md) | Take a change from idea to production: gates, review, release, rollback and runbooks |
| [handbook/review-standard.md](./handbook/review-standard.md) | Review a diff by hand, and see what the checks enforce |
| [handbook/lessons.md](./handbook/lessons.md) | Read the numbered rules from review findings and CI reds |
| [policy-test-ledger.md](./policy-test-ledger.md) | Triage tests that read files, overlapping browser tests and `@cross-browser` tags |
| [adr/README.md](./adr/README.md) | Find a standing decision: the index of the numbered records and their status |
| [adr/TEMPLATE.md](./adr/TEMPLATE.md) | Write a new record |
| [decisions/](./decisions/) | Read the decision log, one file per month. `archive-manifest.txt` holds the entry hashes |
| [decisions/closed-months.md](./decisions/closed-months.md) | Find the title of a decision from a closed month |
| [plans/whole-codebase-refactor.md](./plans/whole-codebase-refactor.md) | Follow the order and acceptance of the refactor milestones |
| [feature-map.md](./feature-map.md) | See which paths belong to each feature (generated) |
| [generated/client-boundaries.md](./generated/client-boundaries.md) | Count the `'use client'` files by directory (generated) |
| [generated/gate-scan-counts.md](./generated/gate-scan-counts.md) | See how many tracked files each gate scope matches (generated) |
| [generated/route-table.md](./generated/route-table.md) | See each route's render mode and cache lifetimes (generated) |

### Canonical docs at the repo root

- `ARCHITECTURE.md`: the system design (requirements, rendering model, the ask and contact flows, observability, security and CI).
- `STANDARDS.md`: engineering rules by chapter, each saying how it is held.
- `DECISIONS.md`: the generated index of the decision log (`docs/decisions/`, with reversibility notes) and of the numbered records in `docs/adr/`.
- `AGENTS.md` (imported by `CLAUDE.md`), `.claude/rules/*.md` and `.agents/skills/`: the AI-agent instructions (see [06](./06-ai-development.md)).
- `REVIEW.md`: what a review reports and what it skips.
- `CONTRIBUTING.md`: branch, commit and pull request flow.

## Documentation standards

1. Derive docs from code. Cite the code and link to a canonical doc instead of copying it. Where a doc and the code disagree, the code wins and the doc is a bug.
2. Keep diagrams as self-contained SVGs in `docs/figures/`. Name files with lowercase words separated by hyphens. Embed each with a relative Markdown path and alt text that explains the flow. Include a title and description in the SVG. Open the rendered image and check labels, arrows and branches against the code.
3. `AGENTS.md` and `CLAUDE.md` stay under the line budgets in `scripts/gates/harness-size.json` (`check:harness-size`). Procedures move to skills or path-scoped rules. [06](./06-ai-development.md#context) gives the slot order for a new instruction.
4. The `ARCHITECTURE.md` tree must match disk. `check:doc-drift` checks that tree, every repository path a doc names, and every `pnpm` script a doc names. It does not validate other claims.
5. The design-system changelog is generated by `pnpm changelog:sync` from git history.
6. An architectural change needs an ADR. The PR template asks the author to confirm it, and no automated check does.

Specs stay local and untracked, with Context, Gaps, Changes and Status.
A spec is the approved "what and why" with the gaps to close.
A plan decomposes it into tasks and, for large work, focused sub-PRs.
Neither is evidence that a tracked check ran.

## Summary

- Pages are server components and static by default. `app/_composition/SiteHome.tsx` composes 10 section components and a footer. Client islands are the exception (`ARCHITECTURE.md` section 3).
- `content/*.ts` modules supply section data. Zod schemas parse them, and `pnpm validate-content` checks the set.
- The API layer is a BFF. A `defineHandler` envelope runs the stages in a fixed order: cross-site check, rate limit, content type, bounded read, parse, validate, handle. `/api/ask` is a bespoke streaming handler. State lives in Upstash Redis.
- State is minimal: React context for section navigation and the contact message draft, no state-management library and no URL state.
  External stores (`useSyncExternalStore` over `createListeners` in `lib/state/listeners.ts`) hold the rest.
  Motion preference lives in `body[data-motion]` and persists under the `erik.motion` localStorage key.
  Islands coordinate through window `CustomEvent`s.
- Git hooks and a CI chain enforce the standards: lint, types, content schemas, bundle size, performance, accessibility and security.

## Repository map (top level)

```
portfolio/
├── app/                  Next.js App Router: routes, layouts, API handlers, design-system MDX
│   ├── (en)/             English routes and their root layout (html lang en-US); page.tsx renders SiteHome, the composition root
│   │   └── design-system/   MDX pages (overview, tokens, components, enforcement, changelog, foundations/*, primitives/*)
│   ├── (pt)/             pt-BR routes and their root layout (html lang pt-BR)
│   ├── _composition/     composition root: SiteShell, SiteHome, SiteNotFound, RootShell, route error pages, sections that join features
│   ├── _lib/             shared page-metadata builders (canonical, alternates, Open Graph)
│   ├── api/              route handlers (ask, contact, healthz, status, psi-refresh, mcp, ...)
│   └── css/              @theme tokens + base/animations/print/forced-colors + shared components-*.css layers
├── components/           shared UI kernel: LazyIsland · ErrorBoundary · Module · TerminalChromeBar · OptimizedImage · links and small text helpers
├── features/             one folder per feature (ask, chrome, contact, errors, home, links, measured, motion, reading), split into ui/ · server/ · model/ · wire/ as needed (home/ by section first)
├── design-system/        reusable primitives (Badge, Button, CmdLine, Field, ...)
├── content/              typed content modules (English and pt-BR) + central Zod schema registry
├── lib/                  shared server and client kernel: env, server/ (defineHandler, body limits, cron auth), rate-limit, redis, log, errors, format, discovery, agent
├── evals/                product evals (ask/: runner, judge, calibration, corpus)
├── next.config.ts        cacheComponents, static security headers, MDX pipeline
├── scripts/             gate/tooling scripts (validate-content, check-*, ci-full, ...)
├── __tests__/           Vitest suites that hold repo-wide invariants (docs counts, content parity, API behavior, meta checks)
├── tests/               Playwright e2e, a11y (axe), lab INP, visual regression, shared mocks
├── .agents/             project skills the CI review applies
├── .claude/             agent configuration the CI review reads: path-scoped rules, the read-only review agent, permissions baseline
├── .husky/              pre-commit, commit-msg and pre-push hooks
├── .github/workflows/   ci.yml plus CodeQL, mutation, post-deploy smoke, ai-eval, ask-eval, measured-refresh, rollback-rehearsal, tool-pins, lockfile-resolution-probe, high-risk-label, claude and claude-review
└── ARCHITECTURE.md · STANDARDS.md · DECISIONS.md · AGENTS.md · REVIEW.md   (canonical root docs)
```

See [01-architecture.md](./01-architecture.md) for the layered view and dependency graph.
