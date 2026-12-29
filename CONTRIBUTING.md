# Contributing

This repository is a personal portfolio. Contributions are welcome, and the same gates apply to all of them.

By participating you agree to the [Code of Conduct](./CODE_OF_CONDUCT.md).

## Prerequisites

- Node 26. `.nvmrc` pins the exact version.
- pnpm 10 or later. Do not use npm or yarn.
- `gitleaks` on your PATH for the pre-commit secret scan (`brew install gitleaks`).
- The Biome editor extension, which `.vscode/extensions.json` recommends.
- Playwright's Chromium and WebKit for the e2e runs (`pnpm exec playwright install chromium webkit`).

```bash
pnpm install
pnpm run doctor              # read-only: names a fix for every failed check
cp .env.example .env.local   # optional: static content renders without keys
pnpm dev                     # http://localhost:3000
```

A new `git worktree` has no git hooks until `pnpm exec husky` or `pnpm install` runs in it, so its commits skip the pre-commit secret scan. `pnpm run doctor` fails with that fix when the checkout has no executable `pre-commit`.

Without service credentials `/api/ask` rejects budget reservation, `/api/contact` cannot save messages and `/api/lighthouse` returns unavailable scores. `.env.example` lists every variable. Biome's `noProcessEnv` rule refuses a direct `process.env` read in API routes and `lib/`, apart from `lib/env.ts`, `lib/env-build.ts` and lines that state why.

## Project shape

- Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4, Biome.
- Pages render as React Server Components or static HTML. A `'use client'` file is named `*.client.ts(x)` or lives under a `client/` directory, except Next's error files (`pnpm check:client-naming`).
- Content lives in `content/*.ts` as typed modules that Zod validates at build time, in English and pt-BR (the `/pt` routes). Put user-facing copy there, never inline in `.tsx`.
- Shared design tokens are CSS custom properties in `app/css/theme.css`; a stylesheet beside its owner can hold its own in a `@theme` block. No raw hex outside `theme.css`.

See `ARCHITECTURE.md` for the system design, `STANDARDS.md` for the engineering rules and their gates, and `DECISIONS.md` for the index of the decision log (check its locked and rejected list before proposing).

## Branch and commit conventions

- **Branch names:** `<type>/<description>`, e.g. `feat/contact-form`, `fix/hero-lcp`, `perf/font-preload`. Valid types: `feat`, `fix`, `chore`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `style`, `revert`, `dependabot`, `design-system`. The pre-push hook enforces them.
- **Commits:** Conventional Commits with a required scope: `type(scope): description`. The scope is the feature area (`hero`, `contact`, `ci`, `design-system`), not a technical category. The description starts lowercase. commitlint enforces this and caps the subject line at 100 characters.
- **Stage narrowly:** `git add <files>` or `git add -u`. Do not use `git add .` or `-A`.

## Local gates

Stage your changes and run `pnpm verify:staged --plan` before committing.
Compare the selected tests with `git diff --cached` and run any extra checks the change needs.
See [Done means verified](AGENTS.md#done-means-verified) for what to report.

GitHub Actions runs the full suite by default. Use these commands for local diagnostics.

| Command                 | What it checks                                                  |
| ----------------------- | --------------------------------------------------------------- |
| `pnpm check`            | Biome lint + format                                             |
| `pnpm typecheck`        | TypeScript strict                                               |
| `pnpm validate-content` | Zod content schemas                                             |
| `pnpm test`             | Vitest unit tests                                               |
| `pnpm test:e2e`         | Playwright: a11y scan, contact/ask journeys, visual regression  |
| `pnpm verify:push`      | Static gates and tests selected from the branch diff, with a full suite fallback |
| `pnpm ci:local`         | The static gates, then the unit suite with coverage             |
| `pnpm ci:full`          | The CI checks, in sequence, ending with a table of passed, failed and not-run |
| `pnpm ci:full --linux`  | The same, plus the WebKit and Chromium e2e stages in the CI Playwright image on Docker (`=gate`, `=changed` or `=all`) |
| `pnpm bundle-check`     | Bundle-size gate (needs a build)                                |
| `pnpm route-js-check`   | Per-route first-load JS gate (needs a build)                    |
| `pnpm lhci`             | Lighthouse CI (`pnpm lhci:mobile` for the mobile profile)       |
| `pnpm gates:runtime`    | Build, server, Lighthouse, axe and Chromium e2e in one run      |

Pre-commit runs `pnpm verify:staged` on the Git index. The hook checks Biome, scans for secrets with Gitleaks and runs the selected Vitest files.
The commit-msg hook runs commitlint. Pre-push blocks direct pushes to `main`, checks the branch name and checks the pushed diff for whitespace errors.

Performance, accessibility (WCAG 2.2 AA) and security apply to every change.
CI enforces the performance budgets and the Lighthouse thresholds in `lighthouserc.json` and `lighthouserc.mobile.json`.
If you cannot fix a failing gate, open an issue that explains why the gate is wrong.

## Opening a pull request

1. Keep PRs small.
2. Meet every item of [Done means verified](AGENTS.md#done-means-verified). It says what to run and show before the PR opens and before it merges.
3. Heavy local runs queue on one machine lock ([details](./docs/07-workflows.md#one-heavy-run-at-a-time)).
4. The `claude-review` job runs only when an owner, member or collaborator comments `/claude-review`, and it never blocks a merge.
5. A change to the model-facing content leaves `AI Eval` pending, which blocks the merge, until the `ai-eval` label pays for a passing eval. A pull request from a fork passes without one.

## Reporting bugs and requesting features

Open a GitHub issue with a clear title, what you expected, what happened, and steps to reproduce (a link or screenshot helps). For anything security-related, follow [SECURITY.md](./SECURITY.md) instead of opening a public issue.

## License and ownership

Opening a PR does not transfer ownership. The maintainer may adapt or decline a substantial change. If you are unsure a change is in scope, open an issue first.
