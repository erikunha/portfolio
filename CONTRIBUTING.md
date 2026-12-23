# Contributing

This repository is a personal portfolio. Contributions are welcome, and the same gates apply to all of them.

By participating you agree to the [Code of Conduct](./CODE_OF_CONDUCT.md).

## Prerequisites

- Node `^22.22.2 || ^24.15.0 || >=26.0.0`. `.nvmrc` pins the exact version.
- pnpm 10 or later. Do not use npm or yarn.
- `gitleaks` on your PATH for the pre-commit secret scan (`brew install gitleaks`).
- The Biome editor extension, which `.vscode/extensions.json` recommends.

```bash
pnpm install
pnpm run doctor              # read-only: names a fix for every failed check
cp .env.example .env.local   # optional: static content renders without keys
pnpm dev                     # http://localhost:3000
```

A new `git worktree` has no git hooks until `pnpm exec husky` or `pnpm install` runs in it, so its commits skip the pre-commit secret scan. `pnpm run doctor` fails with that fix when the checkout has no executable `pre-commit`.

Without service credentials `/api/ask` rejects budget reservation, `/api/contact` cannot save messages and `/api/lighthouse` returns unavailable scores. `.env.example` lists every variable; `lib/env.ts` is the only reader.

## Project shape

- Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4, Biome.
- Pages render as React Server Components or static HTML. A `'use client'` file is named `*.client.ts(x)` or lives under a `client/` directory (`pnpm check:client-naming`).
- Content lives in `content/*.ts` as typed modules that Zod validates at build time, in English and pt-BR (the `/pt` routes). Put user-facing copy there, never inline in `.tsx`.
- Design tokens are CSS custom properties in `app/css/theme.css`. No raw hex outside that file.

See `ARCHITECTURE.md` for the system design, `STANDARDS.md` for the engineering rules and their gates, and `DECISIONS.md` for the index of the decision log (check its locked and rejected list before proposing).

## Branch and commit conventions

- **Branch names:** `<type>/<description>`, e.g. `feat/contact-form`, `fix/hero-lcp`, `docs/readme`. Valid types: `feat`, `fix`, `chore`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `style`, `revert`, `dependabot`, `design-system`. The pre-push hook enforces them.
- **Commits:** Conventional Commits with a required scope: `type(scope): description`. The scope is the feature area (`hero`, `contact`, `ci`, `design-system`), not a technical category. The description starts lowercase. commitlint enforces this and caps the subject line at 100 characters.
- **Stage narrowly:** `git add <files>` or `git add -u`. Do not use `git add .` or `-A`.

## Local gates (run before you push)

Git hooks run on their own. Run the checks yourself before you push:

| Command                 | What it checks                                                  |
| ----------------------- | --------------------------------------------------------------- |
| `pnpm check`            | Biome lint + format                                             |
| `pnpm typecheck`        | TypeScript strict                                               |
| `pnpm validate-content` | Zod content schemas                                             |
| `pnpm test`             | Vitest unit tests                                               |
| `pnpm test:e2e`         | Playwright: a11y scan, contact/ask journeys, visual regression  |
| `pnpm ci:local`         | The static gates, then the unit suite with coverage             |
| `pnpm ci:full`          | Every check CI runs, in sequence, ending with a table of passed, failed and not-run |
| `pnpm ci:full --linux`  | The same, plus the WebKit and Chromium e2e stages in the CI Playwright image on Docker (`=gate`, `=changed` or `=all`) |
| `pnpm bundle-check`     | Bundle-size gate (needs a build)                                |
| `pnpm route-js-check`   | Per-route first-load JS gate (needs a build)                    |
| `pnpm lhci`             | Lighthouse CI (`pnpm lhci:mobile` for the mobile profile)       |
| `pnpm gates:runtime`    | Build, server, Lighthouse, axe and Chromium e2e in one run      |

Pre-commit runs Biome and a staged `gitleaks` scan. commit-msg runs commitlint. Pre-push checks the branch name and runs `pnpm verify:push`: the static gates and the unit tests the push can affect.

Performance, accessibility (WCAG 2.2 AA) and security apply to every change.
CI enforces the performance budgets and the Lighthouse thresholds in `lighthouserc.json` and `lighthouserc.mobile.json`.
Do not disable a gate to merge.
If a gate fails, fix the cause, or open an issue explaining why the gate is wrong.

## Opening a pull request

1. Keep PRs small.
2. Run `pnpm ci:full`. For a docs-only change `pnpm ci:local` is enough. Heavy local runs queue on one machine lock ([details](./docs/07-workflows.md#one-heavy-run-at-a-time)).
3. Fill in every section of the PR template. Do not write a body from scratch.
4. Evidence what the PR claims. Paste command output. Attach before and after screenshots or a recording for UI changes. Note bundle-size and Core Web Vitals deltas for performance work. Link the CI run or Vercel preview.
5. A visual change requires regenerated visual-regression baselines before the PR is opened (darwin locally, linux from the CI dispatch).
6. CI must be green, the Argos visual check approved, and a review has run against the pull request before merge.
   Answer every blocking review finding (`REVIEW.md` lists what blocks).
   The `claude-review` job runs only when an owner, member or collaborator comments `/claude-review`, and it never blocks a merge.

## Reporting bugs and requesting features

Open a GitHub issue with a clear title, what you expected, what happened, and steps to reproduce (a link or screenshot helps). For anything security-related, follow [SECURITY.md](./SECURITY.md) instead of opening a public issue.

## License and ownership

Opening a PR does not transfer ownership. The maintainer may adapt or decline a substantial change. If you are unsure a change is in scope, open an issue first.
