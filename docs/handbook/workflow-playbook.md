# Workflow Playbook

> Runbooks for the common engineering tasks. For gate details see [review-merge-release](./review-merge-release.md). For tool commands see [`/docs/07-workflows`](../07-workflows.md).

## How to read a runbook

Each runbook lists its entry point, steps and output. Most add whether AI takes part. The spine is the same: spec and plan for non-trivial work, test-first implementation, gates, PR, review, merge.

---

## Creating a feature

- **Entry:** an idea or requirement.
- **Steps:**
  1. Write down the intent, requirements and acceptance criteria. Specs stay local and untracked; the tool that writes them is the engineer's choice.
  2. Check the spec against the repository's hard limits. The `plan-review` skill holds the four gates and returns `GATE_RESULT: PASS` or `BLOCK`.
  3. Decompose into tasks with a failure-mode checklist. Shard a large change into sub-PRs.
  4. Branch `feat/<description>`. Implement test-first.
  5. Read the diff and push.
  6. `pnpm ci:full` and `pnpm gates:runtime`, open the PR, then review it and answer every finding.
  7. Record the decision in `docs/decisions/` (an ADR in `docs/adr/` when it is standing) and run `pnpm decisions:index`, in the same commit as the decision.
- **AI:** optional at every step; the `plan-review` skill encodes the limits check.
- **Output:** a squash-merged PR and an ADR.

## Fixing a bug

- **Entry:** a reproducible defect or a failing gate.
- **Steps:**
  1. Reproduce the defect before proposing any fix.
  2. State the root cause in one sentence. The four-conditions rule asks for the root cause, a pattern scan, no deferred debt and a verified measured property.
  3. Write a failing test that reproduces it (TDD).
  4. Make the smallest change that passes. Scan the codebase for the same class of bug.
  5. Read the diff, push and open the PR. Cite the before and after measurement in the commit body.
- **AI:** optional.
- **Output:** a `fix(scope): ...` PR with a root-cause note.

## Architecture change

- **Entry:** a structural decision (a new abstraction, a dependency, a layer).
- **Steps:**
  1. Weigh cost, reversibility and second-order effects.
  2. Write a spec and check it against the hard limits with the `plan-review` skill.
  3. Plan, implement, review.
  4. Record the ADR in `docs/adr/`. An architecture change always gets one.
- **AI:** the `plan-review` skill.
- **Output:** an ADR + the implementing PR(s).

## Refactoring

- **Entry:** code that is structurally poor but behavior-correct.
- **Steps:**
  1. Confirm tests cover the behavior first.
  2. Make the smallest reasonable change. Do not rewrite an implementation without explicit permission.
  3. Read the diff for behavior drift, then push.
- **Output:** a `refactor(scope): ...` PR (no behavior change).

## Performance optimization

- **Entry:** a budget at risk (LCP/INP/CLS/TBT) or an LHCI failure.
- **Steps:**
  1. Measure first (a browser performance trace, or `gates:runtime` LHCI).
  2. Identify the bottleneck and form one hypothesis.
  3. Apply the smallest change and re-measure.
  4. Use the `perf-budget` skill when a perf gate regressed. Regenerate visual baselines if rendering changed.
- **Output:** a `perf(scope): ...` PR with before and after numbers. See [`/docs/08`](../08-performance-and-accessibility.md).

## Accessibility audit

- **Entry:** a new interactive/semantic element, or an axe failure.
- **Steps:**
  1. Run a browser accessibility audit or the axe gate (`tests/a11y/axe.spec.ts`).
  2. Fix to WCAG 2.2 AA. The axe gate stays at zero violations and Lighthouse a11y at 100.
  3. Add a behavioral a11y test for the component.
- **Output:** an a11y-clean PR. See [`/docs/08`](../08-performance-and-accessibility.md).

## Visual / CSS change

- **Entry:** any color, layout, typography, or spacing change.
- **Steps:**
  1. Look at desktop (1280x720) and mobile (375x812) in a real browser before touching tests.
  2. If baselines are affected, regenerate them in the same PR. The `visual-baseline-regen` skill holds the procedure.
  3. Use no raw hex or color function (`rgb()`, `hsl()`, `oklch()`, `color()`), no literal z-index and no hand-written focus ring outside `theme.css`.
     `pnpm lint:css-tokens` holds this in `verify` and CI for the `app/css` stylesheets and `*-tokens.ts` files.
     `scripts/gates/lint-css-tokens.allowlist.json` lists the exceptions, each with a file, a literal, a count and a reason.
- **Output:** a PR with regenerated Playwright baselines if needed.

## Touching the `/api/ask` feature

- **Entry:** a change to the ask route, prompt, guards, or eval.
- **Steps:**
  1. A change to `app/api/**`, `lib/rate-limit/rate-limit.ts`, `lib/redis/redis.ts`, `features/ask/server/budget.ts`, `features/ask/server/dedup.ts` or `next.config.ts` needs a second read of the diff for the abuse paths each closes. No hook checks this.
  2. If the prompt or corpus changed, run `pnpm ask:eval` (the `ai-eval-update` skill). Calibration, then the corpus, must clear their thresholds.
  3. Read `.claude/rules/api-boundary.md` for the matching paths. It is guidance, and `AGENTS.md` holds the rules.
- **Output:** a PR with green API behavioural tests and a green eval.

## Documentation

- **Entry:** a doc need (this handbook, a guide, an ADR).
- **Steps:**
  1. Derive the text from code. Link to an existing canonical doc instead of repeating it.
  2. Keep `AGENTS.md` under its line budget. New procedures go to a skill or a path-scoped rule.
  3. A docs-only change runs `pnpm ci:local`. See [review-merge-release](./review-merge-release.md#docs-only-changes) for what CI still runs.
- **Output:** docs under `/docs`, with claims checked against current source.

## Writing an ADR

- **Entry:** any non-obvious or architectural decision.
- **Format (the convention):** `**YYYY-MM-DD** · **Decision title.** <mechanism: what changed and the causal why> _Reversible: <how to undo>._`
- **Rules:** cite PR numbers where they exist. Record failed approaches as "Falsified first attempt". End every entry with a reversibility note.
- **Output:** a dated bullet at the top of its `docs/decisions/` month file.

## Opening and converging a PR

- **Entry:** a ready branch.
- **Steps:**
  1. Run `pnpm ci:full` (it covers `pnpm ci:local`, the bundle and route-JS gates and every e2e project) and `pnpm gates:runtime`. Open the PR with `gh pr create` and fill every template section.
  2. Reply in each review thread before resolving it. claude-review runs only when an owner, member or collaborator comments `/claude-review`.
  3. Merge needs CI green, Argos approved and the blocking findings answered. The owner approves Argos and squash-merges into `main` in the browser. An agent prepares the PR and may merge only into a non-`main` integration branch.
- **Output:** a merged PR. See [review-merge-release](./review-merge-release.md).
