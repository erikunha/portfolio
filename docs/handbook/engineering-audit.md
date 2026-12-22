# Enforcement Boundaries

Repository checks versus workflow conventions. [engineering-standards](./engineering-standards.md) maps the checks.

## What enforces what

| Area              | Current mechanism                                                                                        | Limit                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Commit safety     | `.husky/pre-commit` runs Biome and staged gitleaks; `commit-msg` runs commitlint                         | Hooks can be bypassed; CI supplies independent checks                   |
| Push safety       | `.husky/pre-push` checks the remote main ref, branch name and `pnpm verify:push`                             | Runtime browser gates are a manual pre-PR step                          |
| Documentation     | `check:doc-drift` checks the `ARCHITECTURE.md` tree and the `pnpm` scripts docs name; component-docs checks pages                        | Neither validates every prose claim                                     |
| Review            | `REVIEW.md` defines what a review reports; `claude-review` applies it on request                      | Nothing forces the review to run; the merge decision stays with the owner |
| Product AI        | `ask:eval` runs calibration and corpus checks                                                            | `ai-eval.yml` runs it only on an open pull request with the `ai-eval` label, once per LLM content hash, with credentials |
| Security analysis | gitleaks blocks on secrets; Semgrep blocks on findings the baseline does not hold and uploads them | The registry packs are mutable, so a pack update can raise a finding on old code |

## Known limits

### A1: Documentation checks cover structure

A tree or heading can be correct while a described component, route or gate is wrong. Compare factual claims with source during review.

### A2: Pre-PR checks are procedural

No project hook requires a plan-review PASS or a completed local review. `AGENTS.md` asks for the plan check, and how an engineer reviews locally is their own choice. Git hooks and CI do not show that either happened.

### A3: Client naming has explicit exceptions

`scripts/gates/check-client-naming.ts` scans `app`, `components` and `lib`. It accepts `*.client.tsx`, `*.client.ts`, files under a `client` directory and Next error boundaries. It does not scan `design-system`, where `Field.tsx` has a client directive.

### A4: Browser checks depend on path classification

CI uses `scripts/ci/detect-changes.ts` to decide whether app, UI and AI jobs run. A new source location must be added to the filters. `check:detect-changes-paths` checks filter paths and cannot infer every semantic dependency.

These limits come from the source. They say nothing about current GitHub protection settings or deployed service health.
