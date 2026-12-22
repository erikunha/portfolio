---
paths:
  - ".github/**"
  - ".husky/**"
  - "scripts/**"
  - "biome.json"
  - "vitest.config.ts"
  - "playwright.config.ts"
  - "lighthouserc*.json"
---

# CI, hooks and gate configuration

Path-scoped: loads only when working on these files.

## Moving or extracting code

A file move or an extraction (relocating code or a symbol into a new module, even without
`git mv`) needs a consumer scan across two surfaces before the plan is written:

1. Code callers: `grep -r 'OldPath' --include='*.ts' --include='*.tsx'`.
2. The surface that hard-codes paths: `.github/workflows/**` (the `detect-changes` path filters
   above all), `.husky/**`, `scripts/**`, and any allowlist, pathspec or glob.

Update every match, test files included, and fix stale path comments in moved files. A path filter
left pointing at the old location fails open: the gate reads "unchanged", skips, and a regression
ships unguarded.

## Gates

- A gate that routine `--no-verify` or override bypasses are working around is miscalibrated.
  Narrow its predicate to what it protects instead of weakening it for everyone.
- Never raise a threshold or add an ignore entry to turn a gate green. Fix the measured property.
- A job added to `ci.yml` joins the `needs` list of `ci-gate` (`__tests__/ci/ci-gate-job.test.ts`). A `quality-fast` step belongs in `pnpm verify` or in the named CI-only list (`scripts/__tests__/ci-verify-parity.test.ts`), so a check that passes locally cannot fail only in CI.
- Every workflow declares a top-level `permissions` block, never `write-all`, and pins each action to a commit SHA (`__tests__/ci/workflow-permissions.test.ts`, `__tests__/ci/workflow-action-sha-sync.test.ts`).
  In `ci.yml`, a job that runs a repository command gets no OIDC, attestation or pull-request write scope (`__tests__/ci/ci-privilege-split.test.ts`).
- The control surfaces (workflows, `.husky/pre-push`, dependency manifests and lockfile, `biome.json`, `vercel.json`, `next.config.ts`) keep an owner line in `.github/CODEOWNERS` (`__tests__/ci/codeowners-coverage.test.ts`).
- A job added to `ci.yml` needs a stage in `STAGES` or a reasoned entry in `NOT_RUN` (`scripts/ci/ci-full-stages.ts`; the opt-in `--linux` stages are built by `linuxStages`, and the Docker argv lives in `scripts/ci/ci-full-linux.ts`), and each `run` step of a mirrored job needs a stage, a place in the `ci:local` chain or an entry in `UNMIRRORED_CI_STEPS` (`__tests__/helpers/ci-parity.ts`); `scripts/__tests__/ci-full-stages.test.ts` fails until it has one, so `pnpm ci:full` never skips a check it cannot see.
  Its child processes get an environment allowlist (`allowedEnv` in `scripts/ci/ci-full-run.ts`), not the shell's: a variable a CI step needs from the environment goes in the stage `env` or on that list.
  The `gitleaks` stage scans the same history with the same config as the CI job, and the static-analysis stages run only on the pinned scanner version.
  An e2e spec never names `localhost:3000`: read `baseURL`, because `ci:full` serves on a random port (`__tests__/meta/e2e-origin.test.ts`).
