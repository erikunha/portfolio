# Onboarding Guide

> A path through the application, its source and its checks.

## Day 0: orient (about 1 hour)

1. Read [README.md](./README.md) (this knowledge base's index) and [02-domain.md](./02-domain.md). The product is a terminal-themed portfolio with reference documentation and one AI feature.
2. Skim the root `ARCHITECTURE.md` for the application structure and server boundaries.
3. Skim the root `STANDARDS.md` table of contents. Every chapter names its enforcement mechanism, and the gates report the rules.

## Day 1: run it and read the spine

1. `pnpm install && pnpm dev`.
   Open `/` and `/pt`.
   Toggle the `MOTION` switch (the top bar at 1280px and up, where it prints `MOTION: ON` or `MOTION: OFF`, or the `MOTION: ON` or `MOTION: OFF` row in the section drawer at any width).
   Open the menu and move between sections.
   Open `/design-system`.
   Hit `/api/healthz` and `/api/erik.json`.
   Public pages render without service keys.
   The ask, contact and cron routes need the keys listed in [05](./05-api-and-integrations.md).
2. Read these five files in order:
   - `app/_composition/SiteHome.tsx`: the terminal home composition (rendered by `app/(en)/page.tsx` and `app/(pt)/pt/page.tsx`); then inspect `/summary`, `/cv` (each with a `/pt` twin), `/links` (Portuguese) and `/links/en`.
   - `components/Module/Module.tsx`: the section wrapper.
   - `content/schemas.ts` and one content module such as `content/projects.ts`: how data is typed and validated.
   - `lib/server/route.ts`: the `defineHandler` API contract.
   - `features/ask/server/system-prompt.ts`: how the AI persona is built from live content.
3. Read [01-architecture.md](./01-architecture.md) and [03-rendering-and-data-flow.md](./03-rendering-and-data-flow.md). They cover how a request becomes a page and how an action becomes a persisted effect.

## Day 2: the conventions that trip people

Read [09-hidden-knowledge.md](./09-hidden-knowledge.md). Four conventions matter most day to day:

- Keep shared section data in `content/*.ts`, in both languages. Check validation and client imports when you edit it.
- Client naming uses `*.client.*`, a `/client/` directory, or an App Router error filename.
- No raw hex outside `theme.css`. Use `var(--color-*)`.
- Animation islands mutate the DOM. Shell streaming coalesces React state updates with `requestAnimationFrame`.

Then run `pnpm verify` once and read what each gate checks ([07](./07-workflows.md)).

## Day 3: make a first change

Two good first PRs:

1. **Edit a section's copy.** Change a line in a `content/*.ts` module, in the `en` and the `pt` entry.
   `pnpm validate-content` checks the schema.
   Add a `*.test.tsx` assertion if the shape changed.
   If the copy appears in the ask prompt or its eval corpus, run `pnpm ask:eval` ([06](./06-ai-development.md)).
2. **Add a design-system component variant.** Follow `Foo/Foo.tsx` plus `Foo/index.ts`, co-locate a test, document it (`check:component-docs`) and check it in `pnpm dev`.

Commit with a conventional scope (`feat(content): ...`). Run `pnpm ci:local` and `pnpm gates:runtime`. `pnpm ci:full` runs every CI check in sequence ([07](./07-workflows.md)). A push runs `.husky/pre-push`: the main-push guard, the branch-name guard and `pnpm verify:push`: the static gates and the unit tests the push can affect.

For `app/api/**`, `lib/rate-limit/rate-limit.ts`, `lib/redis/redis.ts`, `features/ask/server/budget.ts`, `features/ask/server/dedup.ts` or `next.config.ts` changes, follow `.claude/rules/api-boundary.md`.

## Week 1: go deep where you work

| If you'll work on...  | Read                                                                                 | Then read the code                                          |
| --------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Sections / UI         | [04-components-and-state.md](./04-components-and-state.md)                           | `features/home/**`, `design-system/**`                |
| The AI feature        | [05-api-and-integrations.md](./05-api-and-integrations.md) §AI subsystem, [06-ai-development.md](./06-ai-development.md) §Evaluation tools | `app/api/ask/route.ts`, `features/ask/**`, `evals/ask/**` |
| Performance           | [08-performance-and-accessibility.md](./08-performance-and-accessibility.md)         | `app/_composition/SiteHome.tsx` (PPR), `Module.tsx`, the islands  |
| Reading views and links | [04-components-and-state.md](./04-components-and-state.md) §Page frames             | `features/reading/ui/**`, `features/links/ui/**`, `features/links/server/feed.ts` |
| The dev platform / CI | [06-ai-development.md](./06-ai-development.md), [07-workflows.md](./07-workflows.md) | `.claude/**`, `.agents/**`, `scripts/gates/check-*`, `.github/workflows/ci.yml`, `playwright.config.ts` |
| Anything risky        | [10-findings-and-debt.md](./10-findings-and-debt.md)                                 | the relevant `DECISIONS.md` entry                           |

## Who owns what (logical ownership)

One author owns the repository, so ownership here means subsystem boundary:

| Subsystem        | Boundary                                             | Entry point                        |
| ---------------- | ---------------------------------------------------- | ---------------------------------- |
| Page composition | `app/_composition/SiteHome.tsx` + `features/home/**` | the section list in `SiteHome.tsx` |
| Content/domain   | `content/**`                                         | `content/schemas.ts`               |
| Design system    | `design-system/**`                                   | `design-system/index.ts`           |
| BFF / API        | `app/api/**` + `lib/**`                              | `lib/server/route.ts`              |
| AI feature       | `app/api/ask` + `features/ask/**` + `evals/ask/**` | `features/ask/server/model.ts`                 |
| Reading views and links | `features/reading/ui/**` + `features/links/**` | `features/reading/ui/ReadingShell/ReadingShell.tsx` |
| Tests and gates  | `__tests__/**` + `tests/**` + `scripts/**`           | `playwright.config.ts`, `scripts/` |
| Dev platform     | `.claude/**` + `.agents/**` + `scripts/**` + `.github/**` | `AGENTS.md`                   |
