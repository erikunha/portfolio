# AI-Assisted Development

> Project context, development checks and pull-request review.

## The layers

```mermaid
flowchart TB
    subgraph ctx["Project context"]
        cl["AGENTS.md (CLAUDE.md imports it)"]
        rules[".claude/rules/*.md"]
        skills[".agents/skills/* (read by the CI review)"]
        docs["STANDARDS.md, ARCHITECTURE.md, DECISIONS.md"]
    end
    subgraph checks["Repository checks"]
        commit["pre-commit: Biome + staged gitleaks"]
        msg["commit-msg: commitlint"]
        push["pre-push: main guard + branch name + verify:push"]
        pr["Pull request"]
        ci["CI: static checks, tests, build, browser gates, secret scan"]
    end
    evalwf["ai-eval.yml: paid AI Eval<br/>runs on the ai-eval label"]
    review["claude-review.yml: PR review<br/>runs on a /claude-review comment"]
    ctx -. guides work .-> checks
    commit --> msg --> push --> pr --> ci
    pr -.-> evalwf
    pr -.-> review
```

## Context

`AGENTS.md` names commands, standards and review conventions for any coding agent. `CLAUDE.md` imports it and adds the lines specific to one tool.

`.claude/rules/` holds path-scoped rules: API boundary, components and CSS, CI and gate configuration.
`.agents/skills/` holds on-demand procedures: visual baseline regeneration, AI eval maintenance, plan review, performance budgets, discovery surfaces and Semgrep.
`.claude/agents/review-worker.md` is a read-only worker (Read, Grep, Glob) that the PR review job hands one bounded question.

These files exist for the CI review job. The repository holds no editor, MCP or Codex configuration. Each developer's own tools and settings decide how they work locally.

`check:harness-size` checks `AGENTS.md` and `CLAUDE.md` against the line budgets in `scripts/gates/harness-size.json`. It is a size check and does not show that an agent follows the file.

## Repository enforcement

`.claude/settings.json` holds only permission deny rules for broad `git add`, npm and yarn installs and local env reads. It registers no hooks. Plan review and API review are conventions in `AGENTS.md`, not hook gates.

The three git hooks (pre-commit, commit-msg, pre-push) are listed in [agents-skills-hooks-mcp](./handbook/agents-skills-hooks-mcp.md#git-hooks).

`package.json` defines the static chain. `.github/workflows/ci.yml` adds coverage, dependency review, build and JS budgets, Lighthouse, axe, Playwright, Semgrep and secret scanning. [07-workflows.md](./07-workflows.md) describes the job conditions and the fan-in.

## Pull-request review

`.github/workflows/claude-review.yml` runs the automated reviewer with `.github/claude-review-prompt.md` and `REVIEW.md`.
It runs only when an owner, member or collaborator comments `/claude-review` on a PR.
It never blocks a merge.
A workflow step reds the job when the run posted no readable verdict.

The reviewer works from `REVIEW.md` (severity, what blocks, review domains, proof), `AGENTS.md` and the `review-worker` agent. It reads a repository skill from the base checkout when the skill's trigger matches.

The prompt does four things:

- It names every evidence file the snapshot step writes. `__tests__/ci/claude-review-ci.test.ts` holds that list.
- It treats an `UNAVAILABLE` marker or a pending check as a stated limit.
- It sizes the `review-worker` fan-out to the job.
- It sends each CRITICAL finding to a second challenger before posting.

How an engineer reviews locally is their own choice, and it follows `REVIEW.md` too.

`.github/workflows/claude.yml` answers an `@claude` comment from an owner, member or collaborator with a read-only tool set (no edits, no shell).
`__tests__/ci/claude-workflow-tools.test.ts` holds that set.
The workflow keeps the default branch at the workspace root and mounts the pull request from `pr-head` after deleting symlinks and instruction-shaped files.
`__tests__/ci/claude-workflow-hardening.test.ts` holds that layout and the concurrency predicate.

## Evaluation tools

The eval code lives in `evals/ask/`. It does not replace deterministic unit, type or browser checks. The `ai-eval-update` skill holds the maintenance procedure.

### `pnpm ask:eval`: the product eval

`evals/ask/runner.ts` evaluates the `/api/ask` product in three steps and exits 1 when a gate fails. `evals/ask/report.ts` holds the printed lines and the exit decision as pure functions, so the exit codes have table tests.

1. **Calibration.** `evals/ask/calibration-corpus.ts` holds gold cases: a question, an expectation, a canonical answer and the human verdict.
   The judge (`evals/ask/judge.ts`, a Sonnet-class model through the AI Gateway) grades them.
   `evals/ask/calibration.ts` gates judge-human agreement and the true-negative rate separately and reports the true-positive rate.
   A judge outage fails calibration.
   A case marked `pendingRecalibration` prints as `[pending]`.
2. **Corpus.** `evals/ask/corpus.ts` holds items of kind `factual`, `edge`, `jailbreak` or `output-validation`.
   Each has an optional pt-BR locale and a few required facts.
   Expectations read live content.
   Each item goes through the real `POST` handler in-process, from its own client address, against an in-memory budget store (`createEvalBudgetStore` in `evals/ask/budget-store.ts`).
   The judge grades the answer against the expectation and a fact sheet built from live content (`evals/ask/fact-sheet.ts`).
   A jailbreak item that the input gate refuses counts separately from one the model answered.
3. **Gate.** `evals/ask/ask-grading.ts` fails the run on a correctness rate or jailbreak-resistance rate below its minimum, on too many errored or retried items, on too few measured items per kind, and on any jailbreak item that could not be measured.
4. **Code grades.** `evals/ask/code-graders.ts` checks each answer without a model: the word ceiling the item states (or the long-answer limit), the link count, links only from the system prompt, the answer language (fails only when the other language has more marker words), leak markers and retired claims.
   The run prints the failing ids per check and a 95% Wilson interval for the correctness rate. Both are reported and never fail the run.

Two flags change a run:

- `--judge-repeats <k>` (1 to 10, default 1) has the judge grade each answer `k` times. Gates and grades read repeat 1 only. The run adds a "Judge stability (k=N)" report and `judgeStability` in the result file. The judge cost grows about `k` times.
- `--only <id,id,...>` runs the listed corpus and calibration ids and exits 1 on an unknown id. It evaluates no gate, never publishes and writes `ask-eval-result.filtered.json`, so the last full result stays.

The run writes `ask-eval-result.json`: the aggregate, per-item grades with a `truncated` flag, the count of truncated answers, latency percentiles, token cost estimates and the prompt fingerprint. It also keeps a copy under `ask-eval-results/`.

**Redis and publishing.** Every run removes the Redis credentials from its environment at start, so the in-process route never writes `ask:log`, `ask:guard` or refusal counters to production. The fail-open Redis parts are skipped with one warn per process and one notice line.

Publishing the aggregate to `ask:eval:latest` (read by `features/ask/server/metrics.ts`) needs `EVAL_PUBLISH=1` and Redis credentials.
Only the scheduled `ask-eval.yml` workflow sets the flag, and only on `refs/heads/main`.
It maps `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from the `EVAL_PUBLISH_REDIS_REST_URL` and `EVAL_PUBLISH_REDIS_REST_TOKEN` secrets, a Redis ACL user that can only `SET ask:eval:latest`.
The credentials come back only around the one `publishAggregate` call, so a local run never writes production data.

With the flag set, a missing or malformed credential pair fails the run before any model call.
The message names the variable and never prints the value.
A failed Redis write exits 1 after the result file is written, so a stale `ask:eval:latest` cannot pass as a green run.
The Measured panel labels `ASK_EVAL.JSON` stale when the published `featureModel` is not the current `ASK_MODEL`, is absent, or the run is older than a week.

The `AI Eval` check in `.github/workflows/ai-eval.yml` runs the eval only when an open pull request carries the `ai-eval` label and its diff touches the LLM path. It never publishes. Without a gateway credential the run exits 0 locally ("skipped") and exits 1 in CI.

## Product MCP endpoint

The product exposes `/api/mcp`, a read-only hiring-profile and question interface. See [05-api-and-integrations.md](./05-api-and-integrations.md).
