# 0008. The refactor ships as ordered milestones on an integration branch

Date: 2026-12-15
Status: Superseded in part by 0024 (branch workflow and check timing), 0026 (tag and branch after the squash) 0029 (the baseline commands and their output as evidence) and 0032 (local checks)

## Context

The refactor touches tests, folders, CSS, gates, the ask feature, CI and docs. One flat pull request is too large to review. Google found that a root cause in 25 files is easy to find and in 10,000 files is a needle in a haystack. Many small pull requests to `main` leave `main` half-moved and invite other changes into the middle of a move.

The repository rule for a feature too big for one pull request is an integration branch `feat/<feature>` with sub-pull-requests into it and a final pull request that notes the incremental review. `ci.yml` runs on `pull_request` with no branch filter, so each sub-pull-request gets full CI.

An integration branch that lives for weeks drifts from `main`. A squash into `main` loses the ordered history.

Sources: Beck (Tidy First?, Thou shalt not rewrite), Fowler (Refactoring, Strangler Fig, Parallel Change, the two hats), Google Software Engineering at Google chapter 22 (large-scale changes), DORA (small batches, branches that last hours), Hammant (trunk-based development).

## Decision

**Branches.**

- The integration branch is `refactor/whole-codebase`, cut from the base commit on `origin/main`. The tag `pre-refactor` marks the base.
- Each milestone has a branch `refactor/whole-codebase-<milestone>` and one pull request into the integration branch.
- A workstream inside a milestone works on `refactor/whole-codebase-<milestone>-<owner>` and is rebased into the milestone branch. Workstream paths do not overlap.
- The final pull request goes from the integration branch to `main`. It states that review was incremental, lists the milestone pull requests and carries the final comparison output.
- The integration branch is rebased on `main` at every milestone boundary. No other pull request to `main` is open while it lives.
- The tag and the branch stay on the remote after the squash, so a bisect across milestones remains possible there. The rollback of the squash is `vercel promote` of the previous deployment.

**Merging.** A sub-pull-request merges into the integration branch once CI is green and a review has run. The final pull request into `main` is merged by the owner in the browser, by squash, with the Argos check approved. A milestone is merged green on its own.

**Commits.** Five kinds, never mixed in one commit.

1. Baseline: tools and measurements.
2. Move: renames plus path-specifier rewrites only. A script classifies the commit and passes it only when every changed hunk in a non-renamed file is an import, mock or path-string specifier, and every renamed file differs only in specifiers.
3. Tidy: structure change inside files with behaviour kept.
4. Behaviour: test first, the expected difference in the body, user-visible changes marked `UV`.
5. Upgrade: one dependency step with its re-baseline.

There are no compatibility shims. A codemod rewrites every caller in the same commit. A moved file keeps its tests, and the test count stays equal.

**Proof.** Every commit passes `pnpm typecheck`, `pnpm test --run` and `pnpm build`. Every milestone passes the no-behaviour-change checklist against the baseline, the quality bar of 0007 and `pnpm ci:full`. A milestone that changes an e2e spec, or what WebKit exercises, adds `pnpm ci:full --linux`. Browser stages never run in parallel on one machine.

**No-behaviour-change checklist.** Compared against the baseline: route table, rendered HTML of key routes, per-route first-load JS, the `'use client'` inventory, response headers, sitemap and discovery files, the ask wire transcript, the eval gates, gate scan counts, gate red fixtures, Lighthouse, document bytes, visual baselines, compiled CSS, test inventory, coverage and mutation, accessibility, motion, the paid-eval trigger set, repo text rules, the flake check and dead code with limits. The only allowed differences are the ones a behaviour or upgrade commit lists.

**User-visible changes.** A change a visitor can see, or a client can observe in a response, is a behaviour commit of its own, marked `UV`. It carries screenshots at 1280x720 and 375x812 with MOTION on and off, or the before and after response for an API change. A baseline it moves is regenerated in the same series, on darwin and in the pinned Linux image, through the `visual-baseline-regen` skill. It is listed as an expected difference.

**Shared files.** `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `dependency-vetting.json`, `ci.yml`, the code-owners file, the runner and tool configs, the budget files, `scripts/gates/manifest.ts`, `AGENTS.md`, `DECISIONS.md` and the decision index change through one editor per milestone. A workstream that needs one sends the exact patch and the reason.

**Existing work is reused.** A reused commit is cherry-picked onto the milestone branch. If it no longer applies or no longer fits the target paths, it is re-derived and the original commit is named in the body.

## Alternatives

- Many small pull requests to `main`. Rejected: `main` is half-moved between them, and other work lands in the middle.
- One flat pull request. Rejected: review, CI and revert cannot work at that size.
- An integration branch with one sub-pull-request per milestone. Chosen.

The strongest objection: the final pull request is still one very large squash, and a long-lived branch drifts from `main`. The branch and tag stay on the remote, and the rebase at each boundary keeps the drift small.

## Consequences

- Review, CI and revert happen per milestone, where the diff is small enough to reason about.
- The classifier makes move commits skippable in review.
- The pull request body carries its evidence: commits classified by script, the baseline compare output, the expected differences and the ledgers.
- Owner-only actions (paid eval runs, console and credential steps, labels, the final merge) are listed in the plan file.

## Enforced by

- Existing: `ci.yml` on every `pull_request`, commitlint (scope required), the pre-push branch name rule, `.github/pull_request_template.md`, and the rule that only the owner merges into `main` (`AGENTS.md`, Git and pull requests).
- `pnpm baseline:capture`, `pnpm baseline:compare` and `pnpm baseline:classify` (the commit classifier).
- `pnpm check:baseline-docs` for gate scan counts and `scripts/__tests__/gate-manifest.test.ts` for red fixtures (0005).
- Held by review: one commit kind per commit, the evidence in each pull request body, the rebase at each boundary.

## Reversibility

Merged milestones can ship to `main` as their own pull request and the work continues from there. This needs the owner. Do it if rebasing the integration branch on `main` costs more than one working session twice, or if a milestone cannot be made green on its own, in which case the milestones are cut wrong and the one that failed is split first.
