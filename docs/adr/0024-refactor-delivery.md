# 0024. Direct refactor commits and one final pull request

Date: 2026-12-20
Status: Superseded in part by 0032 (local checks)
Log: [Refactor delivery](../decisions/2026-12.md#2026-12-20-bb2b)

## Context

Intermediate pull requests repeat the full browser matrix and hosted checks for each batch.

## Decision

This supersedes [0023](./0023-refactor-batches.md) and the branch, merge and check schedule in [0008](./0008-milestones-and-integration-branch.md). Its behaviour and visual checks still apply.

Start independent tasks in parallel worktrees or short branches from the verified integration tip. Assign each file to one writer. One integrator checks each result against the latest tip and lands reviewed batches without intermediate pull requests on `refactor/whole-codebase-final`. Each commit includes focused tests and the relevant documentation. Keep hooks enabled. For each milestone from M7 through M17, keep intermediate changes local. Run focused tests during implementation and serialize heavy checks. Push once after independent review, full local validation and resolution of blocking findings on the combined milestone.

Open the single pull request to `main` as a draft after the first validated push. Each later milestone push runs hosted CI on it. The draft carries the open milestones and the checks that have not run.

Before marking the pull request ready for review, fetch the current base and merge any missing changes. Independently review the entire diff against `origin/main`, including documentation and workflows. Run `pnpm ci:full --linux --base origin/main` on the combined branch. Check deployment configuration locally without deploying. Resolve blocking findings and local failures, then repeat review and checks on the final revision. Recheck the base and published head before marking it ready.

## Alternatives

Intermediate pull requests provide earlier hosted feedback at the cost of repeating the full checks for each batch. A pull request opened only after M17 leaves every hosted check, and the Linux browser runs, unproven until the end.

## Consequences

Record checks that require GitHub, external services or paid access separately. Hosted CI, Argos approval and owner review remain required before the owner merges into `main`.

## Revisit triggers

Revisit the workflow if branch protection requires intermediate pull requests.

## Enforced by

The integrator checks the [M17 acceptance criteria](../plans/whole-codebase-refactor.md) before marking the pull request ready for review.
