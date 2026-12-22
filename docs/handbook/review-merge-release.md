# Review, Merge & Release

> The gate chain from commit to production, code review, review threads, release and rollback. The CI job graph is in [`/docs/07-workflows`](../07-workflows.md). This page covers the process and its order.

## The full gate chain (commit -> production)

Commit and push, the local hooks:

```mermaid
flowchart LR
    c1["pre-commit"] --> c2["commit-msg"] --> p1["pre-push: main guard"]
    p1 --> p2["pre-push: branch name"] --> p3["pre-push: verify"]
```

- `pre-commit` runs Biome and staged gitleaks. `commit-msg` runs commitlint, and the scope is mandatory.
- The branch name must match `<type>/<description>`.

Before the pull request opens:

```mermaid
flowchart LR
    full["ci:full"] --> rt["gates:runtime"] --> open["Open PR"]
```

- `ci:full` includes the bundle and route-JS gates, every e2e project and the visual specs. A docs-only change runs `ci:local` instead.
- `gates:runtime` (LHCI, axe, E2E) runs for a change that is not docs-only.
- Opening the PR means filling every template section.

From the open PR to production:

```mermaid
flowchart LR
    pr["Open PR"] --> ci["CI green, Argos approved"]
    pr --> rev["Review against REVIEW.md"]
    ci --> local["ci:local"]
    rev --> local
    local --> found["Findings answered"] --> merge["Squash-merge"] --> deploy["Vercel deploy"]
```

- The review uses every matching skill and reads the rendered result.
- The owner squash-merges in the browser. `smoke.yml` then checks healthz, status freshness, headers and liveness.

## Code review

claude-review (claude[bot]) is the AI reviewer.
It is opt-in and never a merge requirement.
It runs only when an owner, member or collaborator comments `/claude-review` on the PR.
It posts one inline comment per finding, anchored to a changed line, and closes with a `Verdict:` line.
A workflow step reds the job when the run posted none.

Before the review starts, a workflow step snapshots the evidence:

- PR metadata in `pr.json` (number, head SHA, base and head ref names, title).
- The diff in `diff.patch` and `files.txt`.
- The check list in `checks.txt` and a truncated log per failed run.

A marker file starting with `UNAVAILABLE` means the snapshot could not be read, and the reviewer states that as a limit. A failed or pending check is evidence. A passed check proves only what it exercises.

The reviewer runs one `Task` subagent (`review-worker`) per material domain in `REVIEW.md`.
Each CRITICAL goes to one more `Task` challenger before it posts.
The reviewer gets no `gh` or other shell command.
`--disallowedTools` denies the edit, git and push tools that the action's tag mode would add, and reads of `.git/` and other credential locations.

No PR code runs in the job, so dependencies are not installed.
For a dependency change the reviewer reads the manifest and lockfile diff and states what only installed source could settle as a limit.
With no browser, a fresh capture is impossible and stated as a limit.
A committed baseline PNG is opened and described.

claude-review reports findings and does not approve.
Only correctness, security, accessibility, performance budget, test validity and spec or plan compliance block (`REVIEW.md`).
Nits are capped at five.
No automatic follow-up round runs.
Deterministic validation (tests, typecheck, lint, build, the bundle and route-JS gates) is the quality bar.

### The `high-risk` label

The label marks a pull request that changes a high-risk surface:

- the API and server code, the ask and agent code, rate limiting, env and IP-hash handling, and contact delivery;
- `next.config.ts` and `vercel.json`;
- the workflows, hooks and scanner configuration, CODEOWNERS and Dependabot settings;
- `.env.example`, the dependency manifests, the lockfile and the workspace settings.

`high-risk-label.yml` adds and removes the label on every push from the list in `scripts/ci/high-risk-paths.ts`, read from the PR's base commit.
Read a labelled PR for the abuse paths each surface closes (`.claude/rules/api-boundary.md`) before anything else.
The label limits no PR size and blocks no merge.
It is not applied to fork or Dependabot PRs, whose token is read-only.

### Answering findings

Reply in the thread before resolving it. Every PR comment is a review thread on a file and line, never a timeline comment, because `reviewThreads` cannot see one. Reply in the existing thread, or create one with `commit_id`, `path` and `line`.

After the findings are answered, every fixed finding and every CI red is a candidate rule. If the mistake can repeat, append a numbered rule with the check that proves it to [`lessons.md`](./lessons.md) in the same PR.

## The review before the merge

The review follows `REVIEW.md`: what blocks, what to always check, the review domains and the proof a finding needs. Nothing in CI reads the review threads, and a merge does not wait on a thread state.

The review splits the diff into the material domains and runs every repository skill whose trigger matches (`AGENTS.md` holds the trigger table). The record names the skills that ran and the ones that stayed out.

A track about how something appears ends with the reviewer having opened the captured image and described what it shows. A capture that nobody read is not a look, and that track is blocked.

## Pre-merge gates (`pnpm ci:local` + the review)

In order: `ci:local`, then the review with every blocking finding answered.
The base branch must be contained, CI green and the Argos visual check approved.
The `e2e-visual-chromium` job uploads the screenshots and the owner approves them.
GitHub branch-protection settings are not in the repository.
The [2026-11-07 decision log entry](../decisions/2026-11.md#2026-11-07-608f) lists the controls that stand in for a second reviewer.

The pre-push hook rejects a remote `main` target. Live GitHub protection and bypass permissions are not in the repository.

## PR sizing

A large program uses an integration branch with sub-PRs: `feat/<feature>` off `main`, then `feat/<feature>-<part>` sub-PRs into it. Each sub-PR targets the integration branch and covers one reviewable unit.

A sub-PR is one milestone and opens complete. Before the first push it carries:

- the code and its unit and e2e tests;
- the responsive checks at 320, 390, 768, 1024 and 1280;
- regenerated darwin and linux visual baselines;
- updated docs and diagrams;
- any CI change the diff needs.

The CI jobs a diff triggers follow from its paths (path filters, LHCI target size and contrast, bundle and route JS budgets, visual projects), so the affected ones can run locally first.
A green macOS run does not mean a green Linux run.
Run the affected specs in the Playwright Linux image (`mcr.microsoft.com/playwright:v<installed version>-noble`) against the local build.

## Release

- **Trigger:** a squash-merge to `main` deploys through Vercel.
- **Verification:** `smoke.yml` runs on `deployment_status == success && Production`.
  It checks the canonical `/api/healthz`, `/api/status` freshness, the 7 security headers, the apex to www promotion followed to its final 200, and `/api/ask` and `/api/contact` liveness.
  It skips the artifact probe for a protected `*.vercel.app` deployment without its bypass secret.
  A canonical healthz 503 attempts a Resend alert when `RESEND_API_KEY` and the `ALERT_EMAIL` repository secret are both set.
  Delivery errors are warnings.
- **Cron:** `vercel.json` runs `/api/psi-refresh` daily (`0 3 * * *`), `/api/contact-retry` twice a day (`0 4 * * *` and `0 16 * * *`) and `/api/error-digest` daily (`0 5 * * *`).

## Rollback

```mermaid
flowchart LR
    incident["bad deploy"] --> fast["FAST: vercel promote #lt;previous-url#gt;"]
    incident --> slow["CODE REVERT: git revert HEAD && git push --no-verify"]
    fast --> verify["curl -sL https://www.erikunha.dev/api/healthz | jq .sha"]
    slow --> verify
```

Fast rollback is `vercel ls`, then `vercel promote <url>`, with no code change. Slow rollback is a revert. `--no-verify` is the documented escape hatch for the main-push guard. The revert goes through CI after it lands and has no PR.

`rollback-rehearsal.yml` rehearses the slow path every week: it reverts the latest commit on `main` in the runner only, then runs install, typecheck, tests and build on the reverted tree. It pushes nothing and never touches Vercel. A failure opens or updates the issue "Rollback rehearsal failed".

## Scheduled and auxiliary workflows

None of these gates a PR (`ci-gate` waits only on the jobs in `ci.yml`). Job-level detail is in [`/docs/07-workflows`](../07-workflows.md).

| Workflow                         | Trigger                                         | What it does                                                                                       |
| -------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `ask-eval.yml`                   | Monday 05:00 UTC, manual                        | Runs `pnpm ask:eval`. On `main` it republishes the stored result that the site's AI metrics read |
| `measured-refresh.yml`           | Manual                                          | Refreshes the Measured data: PSI, ask eval or both                                                  |
| `codeql.yml`                     | Push and PR to `main`, Monday 03:00 UTC, manual | CodeQL analysis of the JavaScript and TypeScript sources, reported to code scanning                 |
| `mutation.yml`                   | Sunday 04:00 UTC, manual, pull requests with changes outside Markdown and `docs/` | Pull requests run Stryker's initial test suite and score changed files against the PR base. A manual `changed` run scores against `origin/main`. Scheduled and manual `full` runs mutate in 16 shards and fail without a merged score or under `thresholds.break`. |
| `tool-pins.yml`                  | Monday 05:00 UTC, manual                        | `pnpm check:tool-pins`: fails when the pinned gitleaks or Semgrep version is behind the latest     |
| `lockfile-resolution-probe.yml`  | Monday 08:00 UTC, manual                        | Resolves every range without a lockfile and keeps one issue open while the release-age window blocks it |
| `rollback-rehearsal.yml`         | Monday 06:00 UTC, manual                        | Rehearses the slow rollback described above                                                         |
| `high-risk-label.yml`            | Pull request events                             | Adds or removes the `high-risk` label                                                               |
| `smoke.yml`                      | Successful production deployment                | Post-deploy checks described under Release                                                          |

## Docs-only changes

Run `pnpm ci:local`.
CI still builds and runs the bundle, route-JS, critical-bytes and flight payload gates, because `build` always runs.
Only `performance` (with its two legs), `e2e-functional`, `e2e-visual-chromium` and `contact-redis` skip.
`scripts/ci/detect-changes.ts` and `scripts/ci/detect-changes-paths.ts` classify the change.
MDX under `app/` counts as app surface.
The paid eval is a separate workflow.
