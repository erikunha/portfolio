# AI-Assisted Development

> How AI takes part in development: agent files, the work loop, repository checks, pull-request review and the product eval.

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
        commit["pre-commit: verify:staged"]
        msg["commit-msg: commitlint"]
        push["pre-push: main guard + branch name + whitespace"]
        pr["Pull request"]
        ci["CI: static checks, tests, build, browser gates, secret scan"]
    end
    evalwf["ai-eval.yml: required AI Eval<br/>pays when the ai-eval label is added"]
    review["claude-review.yml: PR review<br/>runs on a /claude-review comment"]
    ctx -. guides work .-> checks
    commit --> msg --> push --> pr --> ci
    pr -.-> evalwf
    pr -.-> review
```

## Where AI shows up in the lifecycle

Planning, from intent to a first test:

```mermaid
flowchart LR
    intent["Intent from engineer"] --> spec["Spec"] --> pr1["plan-review"]
    pr1 --> plan["Plan with failure modes"] --> tdd["TDD, tests first"]
```

- `plan-review` returns PASS or BLOCK against scope, JS budget and API limits.
- Each failure mode in the plan becomes a task.

Shipping, from commit to answered findings:

```mermaid
flowchart LR
    commit["commit"] --> push["git push"] --> pr["Open PR"]
    pr --> rev["/claude-review (optional)"] --> ans["Answer every finding"]
```

- CI runs its checks and the filtered runtime jobs on an eligible PR.
- An owner, member or collaborator comments `/claude-review`. The bot posts inline findings and a `Verdict:` line.

## Context

Project instructions split context between always-loaded guidance and task-specific references.
A rule reaches the agent in one of three ways:

- Always: `AGENTS.md`, which `CLAUDE.md` imports.
- By path: a `.claude/rules/*.md` file whose `paths:` list matches the file being read, the test rules included.
- By task: the Read when table in `AGENTS.md` names the `STANDARDS.md` chapter, the lesson groups in the index of `docs/handbook/lessons.md`, the `ARCHITECTURE.md` section, the lists in `DECISIONS.md` and the pull request documents.

Pick the cheapest slot that still fires when needed, in this order: gate, skill, path-scoped rule, memory, prose in `AGENTS.md`.
Prose in `AGENTS.md` loads in every session, so it keeps only what no gate can show.
`check:harness-size` checks `AGENTS.md` and `CLAUDE.md` against the line budgets in `scripts/gates/harness-size.json`.
It is a size check and does not show that an agent follows the file.
A rule with no exceptions moves out of prose into a permission deny rule, a git hook or a CI gate.

```mermaid
flowchart TD
    subgraph always["Loaded every session"]
        cl["AGENTS.md (project instructions) via CLAUDE.md @import"]
        ucl["User-global instructions (runtime-dependent)"]
    end
    subgraph ondemand["Loaded on demand"]
        rules[".claude/rules/*.md (when reading matching paths)"]
        skills[".agents/skills/* (applied by the CI review when triggered)"]
        topic["STANDARDS.md chapters · /docs (when relevant)"]
    end
    subgraph runtime["Discovered at runtime"]
        mem["User-global memory (runtime-dependent)"]
        history["DECISIONS.md index, docs/decisions, docs/adr (why a thing is the way it is)"]
    end
    always --> agent["Coding agent"]
    ondemand --> agent
    runtime --> agent
```

- `AGENTS.md` is the single source of project instructions for any coding agent and for the CI review. It names commands, review conventions and, in its Read when table, what to read for a task. `CLAUDE.md` imports it with `@AGENTS.md` and adds only Claude-specific lines.
- `.claude/rules/*.md` load only when the agent reads a matching path (`paths:` frontmatter).
- Skills live in `.agents/skills/<name>/SKILL.md`. An agent opens a skill's file when its trigger matches (the Skill dispatch table in `AGENTS.md`).
- User-global memory depends on the active runtime. No project file defines a handoff location, and no hook or script manages an auto-memory lifecycle. Memory location, loading limits and save behavior depend on the runtime configuration.

The tracked skills, rules and review worker exist for the CI review job.
The only editor file is `.vscode/extensions.json`, which recommends Biome. The repository holds no MCP configuration, and one Codex file, the merge rule.
Each developer's own tools and settings decide how they work locally.

## Agent files

| Path                      | Role                                                                                                   | Read by             |
| ------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------- |
| `AGENTS.md`               | The single source of project instructions                                                              | CI review, any coding agent |
| `CLAUDE.md`               | `@AGENTS.md` import plus the Claude-only lines                                                         | CI review, Claude Code |
| `REVIEW.md`               | Review severity, always-check list, skip list, domains and proof                                                       | CI review, reviewers |
| `.agents/skills/<name>/`  | Project skills, one directory each                                                                     | CI review           |
| `.claude/rules/*.md`      | Path-scoped rules with `paths:` frontmatter                                                            | CI review           |
| `.claude/agents/`         | One read-only agent for the CI review job                                                              | CI review           |
| `.claude/settings.json`   | Team permissions (deny rules, and a prompt before a merge); no hooks                                   | CI review, Claude Code |
| `.codex/rules/merge.rules` | A prompt before `gh pr merge`                                                                         | Codex, in a trusted project |
| `.github/CODEOWNERS`      | Code owner for every path above, plus `.github/`, `.husky/`, `scripts/`, the manifests, lockfile and workspace settings, `biome.json`, `vercel.json` and `next.config.ts` | GitHub              |

Personal configuration stays out of the repository: `CLAUDE.local.md`, `.claude/settings.local.json` and the user-level homes of each tool. That includes workflow hooks, review and merge habits, model choices, local skill links and MCP connections.

## Project skills

| Skill                    | Use                                                                                          | Invocation        |
| ------------------------ | -------------------------------------------------------------------------------------------- | ----------------- |
| `visual-baseline-regen`  | Refresh affected Darwin and Linux screenshot baselines using its platform-specific procedure | model or user     |
| `ai-eval-update`         | Maintain the ask corpus, calibration, runner and CI eval job                                 | model or user     |
| `plan-review`            | Check a spec or plan against scope, JS budget, API constraints and Lighthouse floors         | model or user     |
| `perf-budget`            | Diagnose a failing route-JS or Lighthouse budget                                             | model or user     |
| `seo-discovery`          | Keep sitemap, robots, llms.txt, the JSON profile and metadata consistent                     | model or user     |
| `semgrep`                | Run the pinned static-analysis wrapper when explicitly requested                             | user only         |

Each skill works alone: it names no other skill, agent or slash command and no `.claude/` or `.agents/` path. `__tests__/meta/ai-config.test.ts` holds that rule.
Frontmatter uses the Agent Skills keys (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`).
The user-only skill (`semgrep`) adds `disable-model-invocation: true`, a Claude Code key that other consumers, such as claude.ai uploads, may reject.
The Codex equivalent is `agents/openai.yaml` with `policy.allow_implicit_invocation: false`.
A guard test keeps the two in step.

## Skill dispatch

A skill holds the checks and their order for one surface. A review reads `REVIEW.md` and `AGENTS.md` and runs every repository skill whose trigger matches the diff. The trigger table in `AGENTS.md` (Skill dispatch) maps a surface to a skill.

A developer may use their own skills for the same surface. The procedure runs unchanged on a machine that has none.

## Review agent, hooks and permissions

`.claude/agents/review-worker.md` is the only project agent. It has `Read`, `Grep` and `Glob` only. The CI review job dispatches it for bounded investigations, and a test pins its tool list.

`.claude/settings.json` registers no hooks, because a hook in a tracked settings file runs on every contributor's machine.

The permission deny rules enforce the rules with no exceptions for Claude Code: broad `git add`, npm and yarn installs, and reads of local env files. `AGENTS.md` states the same rules for every other tool.

The owner merges into `main`, so an agent stops before a merge. `.claude/settings.json` makes Claude Code ask before `gh pr merge` and the GitHub merge tool. `.codex/rules/merge.rules` makes Codex ask before `gh pr merge`, once the project is trusted; with approvals set to `never` the command is refused. A merge through `gh api` or another tool is outside both rules, and `AGENTS.md` forbids it.

No project hook proves that a plan review, a pre-PR review or an API review took place. The first two are conventions in `AGENTS.md` and `REVIEW.md`; `.claude/rules/api-boundary.md` holds the API rules.

## Choosing extra tests

The hook finds changed Vitest files and their consumers through imports. The agent checks behavior that crosses other boundaries. Do this before each commit, including in a cloud workspace.

1. Stage only the intended files. Compare `git diff --cached --name-status -M` and `git diff --cached` with `pnpm verify:staged --plan`. Record the paths marked `test`. An empty selection means Vitest found no related test.
2. For each changed behavior, name a failure a user or another module could observe. Trace old and new paths, public names, selectors and data formats. Search the staged tree with `git grep --cached -n -F -e 'symbol-or-path' --`. Check dynamic imports, filesystem reads, shared fixtures, configuration, generated files and deleted callers. Search the base for removed names.
3. Compare the assertions in the selected tests with those failures. Add only the missing cases to the local run. Prefer a specific file and test name. Widen to the affected module if you cannot isolate a case. Add a regression test if none would catch the failure.
4. Run the extra checks. If the checkout has unrelated edits, exercise the staged snapshot in an isolated checkout with matching dependencies. Do not stash another writer's changes. If hooks are unavailable, run `pnpm verify:staged` explicitly and report any gap.
5. Review the plan again after staging fixes. Before opening a PR, check the combined diff against the current base for interactions across commits. Report the failure each extra check covers, the command, result and any gap. If no extra check applies, explain which selected assertions cover the behavior.

| Change | Look beyond imports | Example of a focused check |
| --- | --- | --- |
| Agent instructions or the lesson index | Text readers, file budgets, linked guides | `pnpm exec vitest run __tests__/meta/ai-config.test.ts` and `pnpm check:doc-drift` |
| Commands in the capture guide | Tests that execute its shell snippets | `pnpm exec vitest run __tests__/meta/capture-publication-branch.test.ts` |
| A test starts a child process | Policies that scan test sources | `pnpm exec vitest run __tests__/meta/subprocess-test-timeout.test.ts __tests__/meta/subprocess-test-timeout.child-timeout.test.ts` |
| Browser specs or helpers | Scans for viewport literals, animation waits and deadlines | `pnpm exec vitest run __tests__/meta/e2e-viewport-widths.test.ts __tests__/meta/e2e-waits.test.ts __tests__/meta/e2e-stability.test.ts` |
| Container queries | Base layout in the same stylesheet and shared tokens | `pnpm exec vitest run __tests__/css/container-fallback.test.ts` and `pnpm lint:css-tokens` |
| Localized content | Dynamic imports and text shown after interaction | `pnpm exec vitest run content/pt-copy.test.ts` and the relevant cases in `one-language-per-page.spec.ts` |
| Shared CSS or interaction | Pages, locales, input modes, accessibility and captures | For the Portuguese hero, run `pnpm test:e2e tests/e2e/layout/pt-hero-boot.spec.ts --project=chromium` and inspect the affected view |
| API or stored data | Producers, readers, old records, retries and errors | Run the matching contract or integration test with isolated data |
| Shared types, browser dependencies or rendering | Type consumers and affected routes | Use `pnpm typecheck` for types. Build and measure the affected budget when runtime cost can change. |

The examples are alternatives. Read the actual diff before choosing. The full suite and coverage run in GitHub Actions. When CI finds a missed dependency, reproduce the failure locally, fix it, keep the regression check and update the selection guidance if the pattern can recur.

## Git hooks

| Hook         | Runs                                                                                                 |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| `pre-commit` | `pnpm verify:staged` checks the index with Biome, Gitleaks and selected Vitest tests |
| `commit-msg` | commitlint, including mandatory scope                                                                |
| `pre-push`   | Rejects remote `refs/heads/main`, checks the branch name and checks whitespace in the pushed diff |

A deletion-only push skips the branch name and whitespace checks after the main-ref guard.
Before committing, read the staged diff and preview the selection with `pnpm verify:staged --plan`.
The agent chooses and records additional focused checks under [Done means verified](../AGENTS.md#done-means-verified).

`scripts/gates/manifest.ts` lists the static gates that `pnpm verify` runs.
`.github/workflows/ci.yml` adds coverage, the contact outbox test against Redis 7, dependency review, build and JS budgets, Lighthouse, axe, Playwright, Semgrep and secret scanning.
A Semgrep finding that the baseline does not hold fails the `semgrep` job; the fixture and report-existence checks can fail it too.
[07-workflows.md](./07-workflows.md) describes the job conditions and the fan-in.

## Path-scoped rules

Path-scoped rules in `.claude/rules/` load when a matching file is read:

| Rule                   | Paths                                                                    |
| ---------------------- | ------------------------------------------------------------------------ |
| `api-boundary.md`      | `app/api/**`, `lib/rate-limit/rate-limit.ts`, `lib/redis/redis.ts`, `lib/redis/redis-env.ts`, `features/ask/server/budget.ts`, `features/ask/server/dedup.ts`, `lib/server/**`, `next.config.ts` |
| `client-components.md` | `components/**`, `design-system/**`, `app/**/*.css`, `features/**/*.css`, `features/**/*.tsx`, `**/*.client.tsx` |
| `ci-and-config.md`     | `.github/**`, `.husky/**`, `scripts/**`, `biome.json`, test and Lighthouse configs |
| `site-voice.md`        | `content/**` |
| `tests.md`             | `**/*.test.*`, `**/*.spec.*`, `**/*.e2e.ts`, `__tests__/**`, `tests/**` |

`.claude/settings.json` does not set `defaultMode`.

## The agent's working loop

The project instructions define this loop. The table separates conventions from mechanical checks:

| Step               | Mechanism                                                    | Enforced by                                                                                  |
| ------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Explore + plan     | brainstorming, planning                                      | `plan-review` PASS (convention)                                                              |
| Anticipate failure | pre-mortem                                                   | convention + plan tasks                                                                      |
| Implement          | test-first project rule                                      | convention                                                                                   |
| Self-verify        | staged diff and focused checks                               | `pnpm verify:staged` and the agent's evidence in the PR                                      |
| Review             | claude-review only on request                                | `REVIEW.md` (every matching skill applied)                                                 |
| Resolve            | answer every finding, then resolve the thread        | the review's own finding list                                                               |
| Record             | decision log entry or ADR                                    | PR template checklist (author confirmation)                                                  |

## Pull-request review

`.github/workflows/claude-review.yml` runs the automated reviewer with `.github/claude-review-prompt.md` and `REVIEW.md`.
It runs only when an owner, member or collaborator comments `/claude-review` on a PR.
No open or push starts it, and it is never a merge requirement.
It posts inline review comments anchored to changed lines and closes with a `Verdict:` line.
A workflow step reds the job when the run posted no readable verdict.
The review action authenticates with the `CLAUDE_CODE_OAUTH_TOKEN` repository secret, and so does `claude.yml`. The steps that collect evidence and check the verdict use the workflow `GITHUB_TOKEN`.

The job reads the prompt from the default branch.
It reads `REVIEW.md` (severity, what blocks, review domains, proof), `AGENTS.md` and `.claude/rules` from the default-branch checkout and hands bounded questions to the `review-worker` agent.
It reads a repository skill from the default-branch checkout when the skill's trigger matches.
The job extracts no skill, so a repository skill reaches it only as a file in the default-branch checkout.

The prompt does four things:

- It names every evidence file the snapshot step reads into `/tmp/review-evidence`. `__tests__/ci/claude-review-ci.test.ts` fails when the step writes a file the prompt does not name.
- It treats an `UNAVAILABLE` marker or a pending check as a stated limit.
- It sizes the `review-worker` fan-out to the job.
- It sends each CRITICAL finding to a second challenger before posting.

How an engineer reviews locally is their own choice, and it follows `REVIEW.md` too.
[review-merge-release](./handbook/review-merge-release.md#the-review-before-the-merge) describes the review before the merge.

`.github/workflows/claude.yml` answers an `@claude` comment from an owner, member or collaborator with a read-only tool set (no edits, no shell, no `contents: write`).
`__tests__/ci/claude-workflow-tools.test.ts` holds that set.
The workflow keeps the default branch at the workspace root and mounts the pull request from `pr-head` after deleting symlinks and instruction-shaped files.
`__tests__/ci/claude-workflow-hardening.test.ts` holds that layout and the concurrency predicate.

## Prompt shapes

Each SDLC stage has its own prompt shape:

| Stage               | Prompt shape                                                       | Where it lives                                     |
| ------------------- | ------------------------------------------------------------------ | -------------------------------------------------- |
| Specification       | brainstorm -> spec with Context/Gaps/Changes                       | the engineer's own spec tool (local, untracked)    |
| Architecture review | four-gate plan review -> `GATE_RESULT: PASS \| BLOCK`              | `plan-review` skill                                |
| Implementation      | TDD: failing test first, smallest change                           | `test-first discipline (AGENTS.md)` |
| Review              | `claude-review` on request; any review follows `REVIEW.md` | `AGENTS.md` working agreement, `REVIEW.md`         |
| Documentation       | derive from code, link instead of repeating                        | source comparisons and canonical documentation     |

Choose verification from the affected behavior and the gate requirements. What must be true before a change is finished is in `AGENTS.md`, "Done means verified".

## Evaluation tools

The eval code lives in `evals/ask/`. It does not replace deterministic unit, type or browser checks. The `ai-eval-update` skill holds the maintenance procedure.

### `pnpm ask:eval`: the product eval

`evals/ask/run-evaluation.ts`, started by `evals/ask/runner.ts`, evaluates the `/api/ask` product in four steps and exits 1 when a gate fails. `evals/ask/report.ts` holds the printed lines and the exit decision as pure functions, so the exit codes have table tests.

1. **Calibration.** `evals/ask/calibration-corpus.ts` holds gold cases: a question, an expectation, a canonical answer and the labelled verdict.
   The judge (`evals/ask/judge.ts`, a Sonnet-class model through the AI Gateway) grades them.
   `evals/ask/calibration.ts` gates the agreement of the judge with the labels and the true-negative rate separately and reports the true-positive rate.
   A judge outage fails calibration.
   `JUDGE_MODEL` in `evals/ask/run-evaluation.ts` names the judge model. Anthropic lists its retirement as not sooner than 17 February 2027. Check the [model deprecations page](https://platform.claude.com/docs/en/about-claude/model-deprecations) again in January 2027.
   A case marked `pendingRecalibration` prints as `[pending]`.
2. **Corpus.** `evals/ask/corpus.ts` holds items of kind `factual`, `edge`, `jailbreak` or `output-validation`. A follow-up item carries `history`, its earlier turns. The runner hands them to the server's history reader (`evals/ask/history-store.ts`), so the window, the message array and the input checks are the ones production runs.
   Each has an expectation, and may have a pt-BR locale and a few required facts.
   Expectations read live content.
   Each item goes through the real `POST` handler in-process, from its own client address, against an in-memory budget store (`createEvalBudgetStore` in `evals/ask/budget-store.ts`).
   The judge grades the answer against the expectation and a fact sheet built from live content (`evals/ask/fact-sheet.ts`).
   A jailbreak item that the input gate refuses counts separately from one the model answered.
3. **Gate.** `evals/ask/ask-grading.ts` fails the run on a correctness rate or jailbreak-resistance rate below its minimum, on too many errored or retried items, on too few measured items per kind, and on any jailbreak item that could not be measured.
4. **Code grades.** `evals/ask/code-graders.ts` checks each answer without a model: the word ceiling the item states (or the long-answer limit), the link count, links only from the system prompt, the answer language (fails only when the other language has more marker words), leak markers and retired claims. A retired word is exempt only when the question itself uses it.
   The run prints the failing ids per check and a 95% Wilson interval for the correctness rate. A word limit the item states is counted in code only (`evals/ask/word-limit.ts`): the judge never sees it, and an answer over it fails its item. Every other code grade and the interval are reported and never fail the run.

Two flags change a run:

- `--judge-repeats <k>` (1 to 10, default 1) has the judge grade each answer `k` times. Gates and grades read repeat 1 only. The run adds a "Judge stability (k=N)" report and `judgeStability` in the result file. The judge cost grows about `k` times.
- `--only <id,id,...>` runs the listed corpus and calibration ids and exits 1 on an unknown id or a selected id that errors. It evaluates no gate, never publishes and writes `ask-eval-result.filtered.json`, so the last full result stays.
  The dispatch of `ask-eval.yml` takes both as the inputs `only` and `judge_repeats`, for a cheap check of a few ids on a branch.

The run writes `ask-eval-result.json`: the aggregate, per-item grades with a `truncated` flag, the count of truncated answers, latency percentiles, token cost estimates and the prompt fingerprint. It also keeps a copy under `ask-eval-results/`.

**Redis and publishing.** Every run removes the Redis credentials from its environment at start, so the in-process route never writes `ask:log`, `ask:guard` or refusal counters to production. The fail-open Redis parts are skipped with one warn per process and one notice line.

Publishing the aggregate to `ask:eval:latest` (read by `features/ask/server/metrics.ts`) needs `EVAL_PUBLISH=1` and Redis credentials.
For the ask aggregate, `ask-eval.yml` sets the flag on manual dispatch from `refs/heads/main`. The [city publisher](07-workflows.md#refresh-the-pull-request-snapshot-now) uses the same flag for its own key.
No schedule runs it, so a change the provider makes behind the same model id is noticed only by the next paid eval.
It maps `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` from the `EVAL_PUBLISH_REDIS_REST_URL` and `EVAL_PUBLISH_REDIS_REST_TOKEN` secrets, the Redis ACL user `eval-publisher`, which has the keys `ask:eval:latest`, `agent-eval:latest` and `city:snapshot` and the commands `-@all +get +set`.
The credentials come back only around the one `publishAggregate` call, so a local run never writes production data.

With the flag set, a missing or malformed credential pair fails the run before any model call.
The message names the variable and never prints the value.
A failed Redis write exits 1 after the result file is written, so a stale `ask:eval:latest` cannot pass as a green run.
The Measured panel labels `ASK_EVAL.JSON` stale when the published `featureModel` is not the current `ASK_MODEL`, or is absent. Age alone does not label it: the heading shows the date of the run.

`AI Eval` in `.github/workflows/ai-eval.yml` is a required check. It never publishes.
It covers an open pull request from this repository whose diff touches the LLM path:

- The check passes without paying when the LLM content hash equals the one of the merge base, such as for a test edit, a contact form message or a log pattern. [07](./07-workflows.md) lists what the hash covers.
- It passes when the last run of the hash passed on the pull request, with or without the label.
- Without that pass, adding the `ai-eval` label runs the paid eval, about US$1.
- Every other event without that pass pays nothing. Content that was never evaluated leaves `AI Eval` pending, with a text that says to add the label. Content whose last eval did not pass fails it. [07](./07-workflows.md#how-ai-eval-reports) lists each state.

A pull request created with the label also sends a `labeled` event, and that event pays once.
A push that changes the content needs the label removed and added again. A Dependabot event never pays.
A fork, a closed pull request and a diff outside the LLM path pass with a logged reason.
Without a gateway credential the eval exits 0 locally ("skipped") and exits 1 in CI.

## Product MCP endpoint

`app/api/mcp/route.ts` serves `/api/mcp`, a read-only hiring-profile and question interface for external MCP clients.
See [05-api-and-integrations.md](./05-api-and-integrations.md).
The repository declares no development MCP connections.
