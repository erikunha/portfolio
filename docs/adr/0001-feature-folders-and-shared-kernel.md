# 0001. Code is organised in feature folders around a small shared kernel

Date: 2026-12-15
Status: Superseded in part by 0026 (client file marker folder, MCP and stylesheet paths), 0028 (route composition and component family index files) and 0029 (the compiled-CSS compare guard)

## Context

Feature code is spread over layers named for mechanism. Contact spans `components/client/ContactForm`, `lib/contact`, `content/contact*.ts`, `app/api/contact`, `app/api/contact-retry` and `app/css/components-contact.css`. Links spans five directories. The ask feature spans eight. A change to one feature touches many directories (Shotgun Surgery), and no tool can say which files belong to it.

`components/` is split by mechanism (`client`, `sections`, `responsive`), and `responsive` holds client files. Tests for one feature sit in four places. The CSS partials live in `app/css` although each serves one surface.

Sources: Martin (Screaming Architecture, Common Closure Principle), Dodds (Colocation), bulletproof-react, Bogard (vertical slices), Epic Stack guiding principles, Beck (Tidy First?), Fowler (Strangler Fig, Parallel Change), Google Software Engineering at Google chapter 22 (large-scale changes).

## Decision

The top level of the tree says what the site does. A domain owns its UI, server code, wire types, styles and tests in one folder.

```
app/                    routes, layouts, thin route handlers, globals.css, css/home.css
  _composition/         SiteHome, the only place that composes several features
  api/<name>/route.ts   parse, guard, call the feature, return
features/
  ask/                  ui/  server/  wire/  testing/
  contact/              ui/  server/  model/
  links/                ui/  server/  model/
  measured/             vitals, Lighthouse scores, the Measured panel
  errors/               error bridge, error pages, digest logic
  motion/               Matrix rain, CRT overlay, boot animation, frame governor
  chrome/               shell slots, topbar, status bar, dock, drawer, navigation, Module
  home/<section>/       hero, about, career, projects, mixer, guitar, takes, footer
  reading/              CV and summary views
  mcp/                  MCP tools
components/             shared by two or more features
design-system/          primitives, design-system.css, index.ts
content/                copy, facts and schemas (role unchanged)
lib/                    shared kernel: server/, redis, rate-limit, log, env, mail, time, dom/
evals/ask/              corpus, calibration, graders, judge, runner, report
scripts/                gates/ (manifest and checks), ci/, codegen/
tests/                  e2e/{journeys,layout,contracts,_helpers}/, visual/, a11y/, support/
__tests__/              policy only: meta/, ci/, api/ (cross-route contracts), css/
docs/                   adr/, decisions/, generated/, handbook/
```

Placement rules.

1. A file used by one feature lives in that feature. A file used by two or more features stays in `lib/` (grouped by purpose) or `components/`. Extract on the third real use that shares a reason to change.
2. A stylesheet sits beside the code it styles, and the compiled output stays identical.
3. A test sits beside the feature whose behaviour it states and is named for the behaviour. `__tests__/` keeps repo policy and cross-route API contracts.
4. `content/` stays the copy deck. The locale pairing and Zod rules form one bounded context.
5. One client marker: every `'use client'` file ends in `.client.ts(x)`. The `client/` directory exception goes away with the directory.
6. `SiteHome` composes features, so the composition root sits in `app/_composition`.
7. A feature has no `index.ts` that re-exports several modules. The per-component `index.ts` that re-exports one component stays, and `design-system/index.ts` is the one public barrel.

The move is staged. `lib/` is grouped and `features/contact` moves first as a pilot. The other domains follow only after the pilot passes its checkpoint.

## Alternatives

- Keep `components`, `lib` and `content` and fix names inside them. Rejected: the scatter of one feature across five to eight directories stays.
- A central `__tests__/` mirror for every test. Rejected: a test file per source file mirrors structure, so a refactor breaks tests that state behaviour (Martin, Test Contra-variance).
- Extract to packages or a monorepo (Turborepo, Nx). Rejected: the stack is one package and locks Biome.

Strongest objection to the chosen shape: many tests read files by path, many spawn subprocesses and about thirty gates walk fixed roots, so a move can leave a gate scanning nothing and still pass. The consequence below answers it.

## Consequences

- Every path list that names a moved file changes in the same commit: Biome overrides, Vitest and coverage globs, Playwright `testMatch`, Stryker `mutate`, gate roots, `scripts/ci/detect-changes-paths.ts`, `scripts/ci/high-risk-paths.ts` and the code-owners file.
- Every path-scoped gate prints how many files it scanned. The count after a move is at least the count before.
- Move commits are mechanical and tool-made, and they change no behaviour (see 0008).
- Per-route first-load JS, critical bytes and the compiled stylesheet are compared before and after each move. A change outside tolerance stops the move.
- `docs/` and `STANDARDS.md` describe the new tree when it exists.

## Enforced by

- `pnpm check:client-naming` fails a misnamed client file. It covers `app`, `components`, `evals`, `features`, `lib` and `design-system`.
- `__tests__/meta/test-placement.test.ts` holds test placement.
- Gate scan counts (`pnpm check:baseline-docs`), the route table (`pnpm check:route-table`), the per-route JS gate (`pnpm route-js-check`) and the compiled-CSS compare (`pnpm baseline:compare`) guard each move.
- `pnpm check:ratchet` holds the boundary counts at zero and `pnpm check:css-ownership` holds one owning stylesheet per selector. No tool holds the tree itself. See 0002.

## Reversibility

Moves are renames plus path rewrites, so each is reverted as a unit. The decision is wrong if, after every domain has moved and the boundaries were redrawn once, more than 40 cross-feature import edges remain. Then the domains return to named layers. Two conditions stop the work at once: a gate that loses scan coverage, and per-route JS or critical bytes outside tolerance. A failed pilot first means the boundary is drawn wrong: merge two features or move the shared module down, then continue.
