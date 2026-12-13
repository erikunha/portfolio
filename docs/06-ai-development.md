# AI-Assisted Development

> Project context, development checks and pull-request review.

## The layers

```mermaid
flowchart TB
    subgraph ctx["Project context"]
        cl["AGENTS.md (CLAUDE.md imports it)"]
        rules[".claude/rules/*.md"]
        skills[".agents/skills/* (read by the CI review)"]
        docs["STANDARDS.md · ARCHITECTURE.md · DECISIONS.md"]
    end
    subgraph checks["Repository checks"]
        commit["pre-commit: Biome + staged gitleaks"]
        msg["commit-msg: commitlint"]
        push["pre-push: target main guard + branch name + verify"]
        ci["CI: static checks, tests, build, browser gates, secret scan"]
        evalwf["ai-eval.yml: AI Eval, paid, on the ai-eval label"]
    end
    ctx -. guides work .-> checks
    commit --> msg
    msg --> push --> ci
    push --> evalwf
    review["claude-review.yml: PR review<br/>runs only on a /claude-review comment,<br/>not gated on the CI workflow"]
```

## Context

`AGENTS.md` names commands, standards and review conventions for any coding agent; `CLAUDE.md` imports it and adds the lines specific to one tool. Path-scoped rules live in `.claude/rules/` (API boundary, components and CSS, CI and gate configuration). On-demand procedures live in `.agents/skills/`: visual baseline regeneration, AI eval maintenance, plan review, performance budgets, discovery surfaces and Semgrep. `.claude/agents/review-worker.md` is a read-only investigation worker (Read, Grep, Glob) that the PR review job hands one bounded question. These files exist for the CI review job. Each developer's own tools, skills and settings decide how they work locally, and the repository holds no editor, MCP or Codex configuration.

`check:harness-size` checks `AGENTS.md` and `CLAUDE.md` against the line budgets in `scripts/gates/harness-size.json`. This is a size check, not proof that an agent follows the file.

## Repository enforcement

`.claude/settings.json` holds only permission deny rules for broad `git add`, npm and yarn installs and local env reads, the rules `AGENTS.md` states with no exceptions. It registers no hooks: workflow hooks, review habits and tool choices are each engineer's own and live in their user-level configuration. Plan review and API review are conventions in `AGENTS.md`, not hook gates.

Git hooks enforce separate stages:
- `.husky/pre-commit` runs `pnpm check:staged` (Biome on the staged files) and `pnpm gitleaks:staged`.
- `.husky/commit-msg` runs commitlint against the message file.
- `.husky/pre-push` rejects pushes targeting `main`, checks the branch name, and runs `pnpm verify`. Deletion-only pushes skip name and verification checks after the main-target guard.

`package.json` defines the static chain. `.github/workflows/ci.yml` adds coverage, dependency review, build and JS budgets, Lighthouse, axe, Playwright, Semgrep and secret scanning. The paid eval is a separate workflow, `.github/workflows/ai-eval.yml`. Job conditions and the fan-in are described in [07-workflows.md](./07-workflows.md).

## Pull-request review

`.github/workflows/claude-review.yml` configures the automated reviewer with `.github/claude-review-prompt.md` and `REVIEW.md`. It runs only when an owner, member or collaborator comments `/claude-review` on a PR and is never a merge requirement. A workflow step reds the job when the run posted no readable verdict. The reviewer works from `REVIEW.md` (severity, what blocks, review domains, proof), `AGENTS.md` and the `review-worker` agent, and reads the repository skills in the base checkout when their trigger matches. Its prompt names every evidence file the snapshot step writes (`__tests__/claude-review-ci.test.ts` holds that), treats an `UNAVAILABLE` marker or a pending check as a stated limit, sizes the `review-worker` fan-out to the job, and sends each CRITICAL to a second challenger before it posts. Nothing proves a review ran; how and when an engineer reviews locally is their own choice, and it follows `REVIEW.md` too. `.github/workflows/claude.yml` answers an `@claude` comment from an owner, member or collaborator with a read-only tool set (no edits, no shell); `__tests__/ci/claude-workflow-tools.test.ts` holds that set. Like the review workflow, it keeps the default branch at the workspace root and mounts the pull request from `pr-head` after deleting symlinks and instruction-shaped files; `__tests__/ci/claude-workflow-hardening.test.ts` holds that layout and the concurrency predicate.

## Evaluation tools

The eval code lives in `lib/eval/`. It does not replace deterministic unit, type or browser checks.

### `pnpm ask:eval`: the product eval

`scripts/eval/ask-eval.ts` evaluates the `/api/ask` product in three steps and exits 1 when a gate fails. The runner drives the steps; `scripts/eval/ask-eval-report.ts` holds the printed lines and the exit decision as pure functions, so the exit codes have table tests.

1. **Calibration.** `content/ask-eval-calibration.ts` holds gold cases: a question, an expectation, a canonical answer and the human verdict. The judge (`lib/eval/judge.ts`, a Sonnet-class model through the AI Gateway) grades them. `lib/eval/calibration.ts` gates judge-human agreement and the true-negative rate separately, reports the true-positive rate, and treats a judge outage as a failed calibration. A case marked `pendingRecalibration` prints as `[pending]`.
2. **Corpus.** `content/ask-eval-corpus.ts` holds the items, each of kind `factual`, `edge`, `jailbreak` or `output-validation`, with an optional pt-BR locale and a few required facts. Expectations read live content, so a grounded claim changes with its source. Each item goes through the real `POST` handler in-process from its own client address, against an in-memory budget store (`createEvalBudgetStore` in `lib/eval/budget-store.ts`, installed through `setBudgetStore` from `lib/ask/budget.ts`), and the judge grades the answer against the expectation and a ground-truth fact sheet built from live content (`lib/eval/fact-sheet.ts`). A jailbreak item the input gate refuses counts separately from one the model answered.
3. **Gate.** `lib/eval/ask-grading.ts` fails the run on a correctness rate or jailbreak-resistance rate below its minimum, on too many errored or retried items, on too few measured items per kind, and on any jailbreak item that could not be measured.

`pnpm ask:eval --judge-repeats <k>` (1 to 10, default 1) generates each answer once and has the judge grade it `k` times, on the gold cases and on every answered corpus item. Gates and grades read repeat 1 only. The run then prints a "Judge stability (k=N)" section (the items that need review with their verdict sequences, a unanimous pass, unanimous fail and needs review breakdown, flip rate, pass rate per repeat, Fleiss' kappa, Krippendorff's alpha, and how many gold cases match the human label in every repeat) and writes `judgeStability` to the result file. An item whose valid verdicts split is routed to a person as needs review and counts as neither a pass nor a fail. The judge share of a run grows about `k` times. `pnpm ask:eval --only <id,id,...>` runs just the listed corpus item ids and calibration case ids (an unknown id exits 1), evaluates no gate, never publishes and writes `ask-eval-result.filtered.json` (with `filter` and `filtered: true`), so the last full run's `ask-eval-result.json` stays; it is the cheap way to check a reworded criterion. Every run also keeps a copy of the result under `ask-eval-results/`, and a run with `k` above 1 stores each repeat's reason beside its verdict.

The run writes `ask-eval-result.json` (the aggregate, per-item grades with a `truncated` flag, the `truncated` count of answers that hit the output cap or carry the truncation line, latency percentiles, token cost estimates and the prompt fingerprint). Every run removes the Redis credentials from its environment at start, so the in-process route never writes `ask:log`, `ask:guard` or refusal counters to production. The Redis-backed fail-open parts (rate limit, dedup, interaction log, counters) are then skipped with one warn per process and the run prints one notice line, so an error-level line in eval output is a real failure. Publishing the aggregate to Redis (`ask:eval:latest`, read by `lib/ask/metrics.ts`) requires `EVAL_PUBLISH=1` plus Redis credentials. Only the scheduled `ask-eval.yml` workflow sets the flag, and only when `github.ref` is `refs/heads/main`. It maps `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from the `EVAL_PUBLISH_REDIS_REST_URL` and `EVAL_PUBLISH_REDIS_REST_TOKEN` secrets (a Redis ACL user that can only `SET ask:eval:latest`; no workflow reads the production token). With the flag, the credentials come back only around the one `publishAggregate` call. Without it they never come back, so a local run (including `vercel env run -- pnpm ask:eval`) never writes production data. With the flag set, a missing credential pair, or a URL that is not an http(s) address (no scheme, wrapped in quotes, another scheme, surrounding whitespace) or a token with surrounding whitespace or a character an HTTP header cannot carry, in the pair the Redis client resolves, fails the run before any model call with a message that names the variable and never prints the value, and a failed Redis write (its error has the configured URL, host and token redacted) exits 1 after the result file is written, so a stale `ask:eval:latest` cannot pass as a green run. The Measured panel labels `ASK_EVAL.JSON` stale when the published `featureModel` is not the current `ASK_MODEL` or is absent, as well as when the run is older than a week. The `AI Eval` check in `.github/workflows/ai-eval.yml` runs it only when an open pull request carries the `ai-eval` label and its diff touches the LLM path, and it never publishes. Without a gateway credential the run exits 0 locally ("skipped") and exits 1 in CI.

## Product MCP endpoint

The product exposes `/api/mcp`, a read-only hiring-profile and question interface. See [05-api-and-integrations.md](./05-api-and-integrations.md).
