# Development, Review and Release

> How a change flows from requirement to production: the steps, the gates, code review, release, rollback and the runbooks. Git hooks and CI enforce checks. Project instructions add procedural review steps. The CI job graph is in [`/docs/07-workflows`](../07-workflows.md).

## The lifecycle at a glance

Planning, up to the first line of code:

```mermaid
flowchart LR
    idea["Idea"] --> brainstorm["Brainstorm"] --> spec["Spec (local)"]
    spec --> agate{"plan-review PASS?"}
    agate -->|no| spec
    agate -->|yes| plan["Plan"] --> branch["Feature branch"] --> tdd["TDD"]
```

## The full gate chain (commit -> production)

Commit and push, the local hooks:

```mermaid
flowchart LR
    c1["pre-commit"] --> c2["commit-msg"] --> p1["pre-push: main guard"]
    p1 --> p2["pre-push: branch name"] --> p3["pre-push: verify"]
```

- `pre-commit` runs Biome and staged gitleaks. `commit-msg` runs commitlint, and the scope is mandatory.
- The branch name must match `<type>/<description>`.

What must be true before the pull request opens and before it merges: [Done means verified](../../AGENTS.md#done-means-verified).

From the open PR to production:

```mermaid
flowchart LR
    pr["Open PR"] --> ci["CI green, Argos approved"]
    pr --> rev["Review against REVIEW.md"]
    ci --> found["Findings answered"]
    rev --> found
    found --> merge["Squash-merge"] --> deploy["Vercel deploy"]
```

- The review uses every matching skill and reads the rendered result.
- The owner squash-merges in the browser. `smoke.yml` then checks healthz, the deployed commit, status freshness, headers, liveness and the 404 pages.

## Before the first commit

1. **Brainstorm.** Agree the intent, requirements and chosen approach, with failure modes considered up front.
2. **Spec.** Write the requirements and acceptance criteria. Specs stay local and untracked (`.gitignore`). The tool that writes a spec is the engineer's choice.
3. **Plan gate.** The `plan-review` skill runs its four-gate protocol against the spec and must return `GATE_RESULT: PASS`. This is a convention, not a hook.
4. **Plan.** Decompose the requirements into independently verifiable tasks. Large changes use an integration branch and focused sub-PRs, as `AGENTS.md` describes.
5. **Branch and TDD.** Branch as `<type>/<description>` (`.husky/pre-push` enforces it). Write the test first, then the code. One logical unit per commit.

## Commit

- `pre-commit` runs `pnpm check:staged` (Biome on the staged files) and staged gitleaks.
- `commit-msg` runs commitlint.
  The scope is mandatory (`scope-empty: [2, 'never']`) and drawn from an open set (`scope-enum: [0]`).
  The subject must not be sentence-case, start-case, PascalCase or upper-case.
  Scopes are feature areas (`ci`, `dx`, `observability`, `healthz`, `ppr`, `arch`), not technical categories.

## Push

Read the diff before you push. For a non-deletion push, `.husky/pre-push` checks the main target and the branch name, then runs `pnpm verify:push`. A deletion-only push skips the name and verify checks after the main-target guard.

The verify chain includes `pnpm check:test-integrity` (`scripts/gates/check-test-integrity.ts`, also a `quality-fast` step in CI).
It fails a focused test, a test body with no assertion, a skip without a reason string, an untagged fixed real-time wait and an untagged read of application source. The tag is `behavioral-test-allow`, with a reason.
A call to a helper that asserts counts as an assertion, whether the helper is local, imported or reached through a re-export.

A new or upgraded direct dependency also needs its entry in `dependency-vetting.json` (purpose, license), because `pnpm verify` runs `check:dependency-vetting`.

## Open the PR

Meet [Done means verified](../../AGENTS.md#done-means-verified) first.

`pnpm ci:full` runs the CI checks one stage at a time: the verify chain, commitlint, gitleaks, audit, Semgrep, the build with the bundle and route-JS gates, the contact Redis tests, a11y, lab INP, every Playwright project, the visual specs and Lighthouse.
It lists the checks it does not run.
It ends with a table of passed, failed and not-run stages.
The exit code is 0 when every stage passed, 1 when one failed, 3 when one did not run and 2 for bad arguments.
The run queues on the machine lock with the unit suite of `pnpm verify` and `pnpm verify:push` ([07](../07-workflows.md#one-heavy-run-at-a-time)).
The paid evals and the GitHub-only jobs are listed as not-run with their reason.

`--linux` runs the WebKit and Chromium e2e stages in the CI Playwright image on Docker and exits 3 when Docker is missing.
Each local container has two CPUs. WebKit runs one worker to limit peak memory. Chromium runs two.
The scope is `gate` (the specs listed in `LINUX_GATE_SPECS` and `LINUX_GATE_COMPONENT_SPECS`), `changed` (also the specs changed since the merge base) or `all` (the full matrix).

`pnpm gates:runtime` is the quick single-project run: build and server, then axe, two Chromium e2e specs and advisory LHCI on the home URL (desktop, then mobile) in parallel. A docs-only change needs only `pnpm ci:local`.

Then `gh pr create` fills the PR template. Every section must be non-empty. The author and the reviewer check that, and no gate does.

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
Look at the rendered result.

The review splits the diff into the material domains and runs every repository skill whose trigger matches (`AGENTS.md` holds the trigger table). The record names the skills that ran and the ones that stayed out.

A track about how something appears ends with the reviewer having opened the captured image and described what it shows. A capture that nobody read is not a look, and that track is blocked.

## Pre-merge gates (CI + the review)

The conditions for a merge are in [Done means verified](../../AGENTS.md#done-means-verified).
The `e2e-visual-chromium` job uploads the screenshots and the owner approves them.
GitHub branch-protection settings are not in the repository.
The [2026-11-07 decision log entry](../decisions/2026-11.md#2026-11-07-608f) lists the controls that stand in for a second reviewer.

The pre-push hook rejects a remote `main` target. Live GitHub protection and bypass permissions are not in the repository.

## PR sizing

A large program uses an integration branch with sub-PRs: `feat/<feature>` off `main`, then `feat/<feature>-<part>` sub-PRs into it. Each sub-PR targets the integration branch and covers one reviewable unit.

A sub-PR is one milestone and opens complete: it meets [Done means verified](../../AGENTS.md#done-means-verified) before its first push.

The CI jobs a diff triggers follow from its paths (path filters, LHCI target size and contrast, bundle and route JS budgets, visual projects), so the affected ones can run locally first.
A green macOS run does not mean a green Linux run.
Run the affected specs in the Playwright Linux image (`mcr.microsoft.com/playwright:v<installed version>-noble`) against the local build.

## Deploy, smoke and the decision log

Vercel deploys on merge to `main`.
`attest-build` in `ci.yml` attests the build artifact on `main` only.
The `smoke.yml` workflow verifies the production deployment, as [Release](#release) lists.

Record a decision as a bullet with a reversibility note in the `docs/decisions/` month file of its date, and a standing one as an ADR in `docs/adr/`, in the commit that makes it.
Run `pnpm decisions:index` in the same commit.
[Writing an ADR](#writing-an-adr) gives the format.

## Release

- **Trigger:** a squash-merge to `main` deploys through Vercel.
- **Verification:** `smoke.yml` runs on `deployment_status == success && Production`.
  It checks the canonical `/api/healthz`, that the canonical host serves the deployed commit, `/api/status` freshness, the 7 security headers, the apex to www promotion followed to its final 200, `/api/ask` and `/api/contact` liveness, and that unknown paths answer a 404 that is not indexed.
  It also probes `/api/healthz` on the new deployment address, which is protected, with a GitHub identity token, so no secret is stored.
  A failed check, a healthz 503 or stale data opens the issue "Production smoke test found a problem"; the next clean run closes it.
- **Cron:** `vercel.json` runs `/api/psi-refresh` daily (`0 3 * * *`), `/api/contact-retry` twice a day (`0 4 * * *` and `0 16 * * *`) and `/api/error-digest` daily (`0 5 * * *`).

## Rollback

```mermaid
flowchart LR
    incident["bad deploy"] --> back["1. vercel rollback #lt;previous-url#gt;"]
    back --> revert["2. revert PR, CI, squash-merge"]
    revert --> promote["3. vercel promote #lt;new-url#gt;"]
    promote --> verify["healthz sha is the new commit"]
```

1. **Restore the site.** `vercel ls --prod`, then `vercel rollback <previous-url>`, or **Instant Rollback** in the Vercel dashboard. The target is the production deployment right before the current one. It needs no code change and no build: expect the previous version within about 13 seconds.
2. **Remove the bad commit from `main`.** Open a pull request with `git revert <sha>`, wait for CI and squash-merge it. A direct push does not work: the ruleset of `main` refuses it for everyone, administrators included, and `--no-verify` skips only the local hook.
3. **Let new merges go live again.** A rollback turns off the automatic promotion: new merges do not go live until a deployment is promoted, so the merged revert is built and not served. Run `vercel promote <url of that deployment>`, which serves it within seconds. A request can fail to connect while the domain moves. To go forward with no revert, promote the deployment that was current before the rollback. Until then the smoke run fails on "The canonical host serves the deployed commit" and keeps its issue open.

After steps 1 and 3, check that `curl -sL https://www.erikunha.dev/api/healthz | jq .sha` shows the commit you expect and that the home page answers 200.

`rollback-rehearsal.yml` rehearses step 2 every week: it reverts the latest commit on `main` in the runner only, then runs install, typecheck, tests and build on the reverted tree. It pushes nothing and never touches Vercel. A failure opens or updates the issue "Rollback rehearsal failed".

## Scheduled and auxiliary workflows

`ci-gate` waits only on the jobs in `ci.yml`. Of the workflows below, the ruleset of `main` requires the `AI Eval` context of `ai-eval.yml` and the `CodeQL` check of `codeql.yml`; no other one gates a PR. Job-level detail is in [`/docs/07-workflows`](../07-workflows.md).

| Workflow                         | Trigger                                         | What it does                                                                                       |
| -------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `ai-eval.yml`                    | Pull request opened, synchronize, reopened, labeled, edited | Reports the required `AI Eval`. Pending while it waits for the `ai-eval` label, red only for a failure. It pays only when the label is added and the changed LLM content has no passing run |
| `ask-eval.yml`                   | Manual                                          | Runs `pnpm ask:eval`. On `main` it republishes the stored result that the site's AI metrics read |
| `measured-refresh.yml`           | Manual                                          | Refreshes the Measured data: PSI, ask eval or both                                                  |
| `codeql.yml`                     | Push and PR to `main`, Monday 03:00 UTC, manual | CodeQL analysis of the JavaScript and TypeScript sources, reported to code scanning                 |
| `mutation.yml`                   | Sunday 04:00 UTC, manual, pull requests with changes outside Markdown and `docs/` | Pull requests run Stryker's initial test suite and score changed files against the PR base. A manual `changed` run scores against `origin/main`. Scheduled and manual `full` runs mutate in 16 shards and fail without a merged score or under `thresholds.break`. |
| `tool-pins.yml`                  | Monday 05:00 UTC, manual                        | `pnpm check:tool-pins`: fails when the pinned gitleaks or Semgrep version is behind the latest     |
| `lockfile-resolution-probe.yml`  | Monday 08:00 UTC, manual                        | Resolves every range without a lockfile and keeps one issue open while the release-age window blocks it |
| `rollback-rehearsal.yml`         | Monday 06:00 UTC, manual                        | Rehearses the revert described under Rollback                                                                 |
| `high-risk-label.yml`            | Pull request opened, synchronize, reopened      | Adds or removes the `high-risk` label                                                               |
| `smoke.yml`                      | Successful production deployment                | Post-deploy checks described under Release                                                          |
| `claude-review.yml`              | A `/claude-review` PR comment                   | Pull request review, never a merge requirement                                                      |
| `claude.yml`                     | An `@claude` comment                            | Assistant with no shell and no edit tools                                                           |

## Docs-only changes

CI still builds and runs the bundle, route-JS, critical-bytes and flight payload gates, because `build` always runs.
Only `performance` (with its two legs), `e2e-functional`, `e2e-visual-chromium` and `contact-redis` skip.
`scripts/ci/detect-changes.ts` and `scripts/ci/detect-changes-paths.ts` classify the change.
MDX under `app/` counts as app surface.
The paid eval is a separate workflow.

## The responsive critique pass

A UI change is read at every width before its PR opens. Each section gets a critique pass, the findings are fixed, and the fixes land in one PR.

**Widths.** 320, 375, 390, 412, 768, 1024 and 1280. The narrow widths catch a label or target that no longer fits. 768 catches a layout that breaks only in the middle. 1280 is the desktop reference.

**Lenses.** Read every section through five lenses:

| Lens                     | The question it asks                                             |
| ------------------------ | ---------------------------------------------------------------- |
| Information architecture | Is the content in an order a reader can follow?                  |
| Responsive layout        | Does the layout hold at each width above?                        |
| Accessibility            | Can every control be reached, named and operated?                |
| Heuristics               | Does the surface show what happened and what to do next?         |
| Copy                     | Does the wording say what the reader needs, in the fewest words? |

**Captures.** A section capture hides the fixed chrome. `stripVolatileChrome` in `tests/e2e/_helpers/mask-volatile.ts` is the list of chrome hidden before a capture; add any new fixed or sticky bar to it.

A finding that changes behavior is a decision and lands in the decision log (`docs/decisions/`). A finding that touches a CI-gated baseline follows the `visual-baseline-regen` skill.

## Runbooks

Each runbook lists its entry point, steps and output. Most add whether AI takes part. The spine is the same: spec and plan for non-trivial work, test-first implementation, gates, PR, review, merge.

### Watching production

- **Entry:** an email alert from the external monitor, UptimeRobot on the free plan.
- **What it watches:** three monitors, each alerting by email.
  One checks `/api/healthz` every 5 minutes.
  A keyword monitor reads `/api/status` every hour and alerts when `"contactGiveUps":0` is absent.
  A second keyword monitor reads it every hour and alerts when `"overdue":true` is present.
- **Steps:**
  1. For `/api/healthz`, check Upstash first: a 503 means Redis did not answer the ping.
  2. For `"overdue":true`, find the job in `jobs` and read its cron runs in the Vercel dashboard.
  3. For a missing `"contactGiveUps":0`, read the value: a number above 0 means messages were given up, so follow [Clearing a given-up contact message](#clearing-a-given-up-contact-message). `null` means the count could not be read.
- **Output:** the cause, found with the [Debugging](../07-workflows.md#debugging) table.

An **alert** is a message that arrives on its own and asks for action the same day. UptimeRobot alerts when the
site is down, a cron job is late or a contact message was given up. The smoke workflow opens an issue when a
production deployment fails its check. The **error digest** is a report, read within a
day. It is mailed by `/api/error-digest` once a day and lists new or repeated client errors and server errors in
separate blocks. When a daily report cap is reached, client or server, the drop is logged and the digest says which
cap it was, even with nothing else to report. The maintainer is the only recipient of both.

#### Clearing a given-up contact message

Run these in the Upstash console, one id at a time.

1. `ZRANGE contact:outbox:gave-up 0 -1` lists the ids.
2. `GET contact:msg:<id>` reads the message. An empty answer means the text expired.
3. Answer the person first. If the mail bounces, look for the address under Suppressions in the Resend dashboard.
4. `ZREM contact:outbox:gave-up <id>` clears the id. Clear it also when the text expired.

Then `curl -s https://www.erikunha.dev/api/status` must show `"contactGiveUps":0`.

#### Proving the alerts

Run these after a change to a monitor, the status route or the smoke workflow.

- **Down alert.** Add a temporary monitor on a page that does not exist, with the same alert contact.
  Good: the down email arrives within a few minutes.
  Delete the monitor.
- **Contact counter.** In the Upstash console run `ZADD contact:outbox:gave-up 1 alert-test`.
  Good: `/api/status` shows `"contactGiveUps":1`.
  Leave the id until the next hourly run to prove the email too.
  Then run `ZREM contact:outbox:gave-up alert-test`. Good: the value returns to 0.
- **Failed deploy.** Record a simulated production deployment with an address the smoke workflow refuses, from a terminal where `gh` has write access:

  ```bash
  SHA=$(curl -s https://www.erikunha.dev/api/healthz | jq -r .sha)
  ID=$(jq -n --arg ref "$SHA" '{ref:$ref,environment:"Production",auto_merge:false,required_contexts:[],description:"smoke alert proof"}' \
    | gh api -X POST 'repos/{owner}/{repo}/deployments' --input - --jq .id)
  gh api -X POST "repos/{owner}/{repo}/deployments/$ID/statuses" -f state=success \
    -f target_url=https://smoke-proof.invalid -F auto_inactive=false
  ```

  Good: the issue "Production smoke test found a problem" opens with `artifact-healthz` and its email arrives.
  Read the production commit again. If it changed, record a new deployment for it.
  Then send the healthy status, which must close the issue:

  ```bash
  gh api -X POST "repos/{owner}/{repo}/deployments/$ID/statuses" -f state=success \
    -f target_url=https://www.erikunha.dev -F auto_inactive=false
  ```

- **Error digest.** In the Vercel project, under Cron Jobs, run `/api/error-digest`.
  It mails only when the previous UTC day has a new error fingerprint, one with 20 or more reports, or reached a daily report cap.
  Good: the Resend email list shows the latest digest as Delivered.
- **Contact email.** Send a message through the contact form. In Gmail, open "Show original".
  Good: the message arrives and SPF, DKIM and DMARC pass.

#### Checks made in the service dashboards

No gate reads these. Check them by hand.

| Control | How to check | Good |
| --- | --- | --- |
| DMARC | `dig +short TXT _dmarc.erikunha.dev` | `"v=DMARC1; p=none;"` |
| Mail suppression | Resend dashboard, Suppressions | The address that receives contact messages is not listed |
| Sign-in | Security settings of the GitHub and Vercel accounts | Two-step sign-in is on |
| Domain | Registrar dashboard | The registration is current and renews before it ends |
| Redis usage | Upstash console, database usage | Monthly commands are well under the plan limit. The free plan showed no usage alert setting, so read it by hand |
| Edge rate limit | Vercel dashboard, Firewall, the rule on `/api/` | The rule is enabled, limits one IP address to 100 requests per 60 seconds in a fixed window, answers 429 and records its matches ([edge limit](../05-api-and-integrations.md#edge-limit)) |

### Changing the Resend key

- **Entry:** a leaked or revoked `RESEND_API_KEY`, or a planned change.
- **Steps:**
  1. Set the new key in the Vercel production environment and deploy again.
  2. Expect this: contact message ids are derived from the key, so a missing or changed key gives the same text another id. A visitor who sends a pending message again can then cause two mails.
  3. Do nothing for queued messages. They keep their id and are still sent, and `/api/log/forget` still erases by the reference the visitor holds.
- **Output:** the app sends mail with the new key.

### Creating a feature

- **Entry:** an idea or requirement.
- **Steps:**
  1. Write down the intent, requirements and acceptance criteria. Specs stay local and untracked; the tool that writes them is the engineer's choice.
  2. Check the spec against the repository's hard limits. The `plan-review` skill holds the four gates and returns `GATE_RESULT: PASS` or `BLOCK`.
  3. Decompose into tasks with a failure-mode checklist. Shard a large change into sub-PRs.
  4. Branch `feat/<description>`. Implement test-first.
  5. Push.
  6. Meet [Done means verified](../../AGENTS.md#done-means-verified), open the PR, then review it.
  7. Record the decision in `docs/decisions/` (an ADR in `docs/adr/` when it is standing) and run `pnpm decisions:index`, in the same commit as the decision.
- **AI:** optional at every step; the `plan-review` skill encodes the limits check.
- **Output:** a squash-merged PR and a decision record.

### Fixing a bug

- **Entry:** a reproducible defect or a failing gate.
- **Steps:**
  1. Reproduce the defect before proposing any fix.
  2. State the root cause in one sentence. The four-conditions rule asks for the root cause, a pattern scan, no deferred debt and a verified measured property.
  3. Write a failing test that reproduces it (TDD).
  4. Make the smallest change that passes. Scan the codebase for the same class of bug.
  5. Meet [Done means verified](../../AGENTS.md#done-means-verified), push and open the PR.
- **AI:** optional.
- **Output:** a `fix(scope): ...` PR with a root-cause note.

### Architecture change

- **Entry:** a structural decision (a new abstraction, a dependency, a layer).
- **Steps:**
  1. Weigh cost, reversibility and second-order effects.
  2. Write a spec and check it against the hard limits with the `plan-review` skill.
  3. Plan, implement, review.
  4. Record the ADR in `docs/adr/`. An architecture change always gets one.
- **AI:** the `plan-review` skill.
- **Output:** an ADR + the implementing PR(s).

### Refactoring

- **Entry:** code that is structurally poor but behavior-correct.
- **Steps:**
  1. Confirm tests cover the behavior first.
  2. Make the smallest reasonable change. Do not rewrite an implementation without explicit permission.
  3. Read the diff for behavior drift, meet [Done means verified](../../AGENTS.md#done-means-verified), then push.
- **Output:** a `refactor(scope): ...` PR (no behavior change).

### Performance optimization

- **Entry:** a budget at risk (LCP/INP/CLS/TBT) or an LHCI failure.
- **Steps:**
  1. Measure first (a browser performance trace, or `gates:runtime` LHCI).
  2. Identify the bottleneck and form one hypothesis.
  3. Apply the smallest change and re-measure.
  4. Use the `perf-budget` skill when a perf gate regressed. Regenerate visual baselines if rendering changed.
- **Output:** a `perf(scope): ...` PR with before and after numbers. See [`/docs/08`](../08-performance-and-accessibility.md).

### Accessibility audit

- **Entry:** a new interactive/semantic element, or an axe failure.
- **Steps:**
  1. Run a browser accessibility audit or the axe gate (`tests/a11y/axe.spec.ts`).
  2. Fix to WCAG 2.2 AA. The axe gate stays at zero violations and Lighthouse a11y at 100.
  3. Add a behavioral a11y test for the component.
- **Output:** an a11y-clean PR. See [`/docs/08`](../08-performance-and-accessibility.md).

### Visual / CSS change

- **Entry:** any color, layout, typography, or spacing change.
- **Steps:**
  1. Look in a real browser before touching tests ([how to work](../../AGENTS.md#how-to-work)).
  2. If baselines are affected, regenerate them in the same PR. The `visual-baseline-regen` skill holds the procedure.
  3. Use no raw hex or color function (`rgb()`, `hsl()`, `oklch()`, `color()`), no literal z-index and no hand-written focus ring outside `theme.css`.
     `pnpm lint:css-tokens` holds this in `verify` and CI for the shipped stylesheets and `*-tokens.ts` files.
     `scripts/gates/lint-css-tokens.allowlist.json` lists the exceptions, each with a file, a literal, a count and a reason.
- **Output:** a PR with regenerated Playwright baselines if needed.

### Touching the `/api/ask` feature

- **Entry:** a change to the ask route, prompt, guards, or eval.
- **Steps:**
  1. A change to a path that `.claude/rules/api-boundary.md` lists needs a second read of the diff for the abuse paths each closes. No hook checks this.
  2. If the prompt or corpus changed, run `pnpm ask:eval` (the `ai-eval-update` skill). Calibration, then the corpus, must clear their thresholds.
  3. Read that rule for the matching paths. It is guidance, and `AGENTS.md` holds the rules.
- **Output:** a PR with green API behavioural tests and a green eval.

### Documentation

- **Entry:** a doc need (this handbook, a guide, an ADR).
- **Steps:**
  1. Derive the text from code. Link to an existing canonical doc instead of repeating it.
  2. Keep `AGENTS.md` under its line budget. New procedures go to a skill or a path-scoped rule.
  3. Meet [Done means verified](../../AGENTS.md#done-means-verified). See [Docs-only changes](#docs-only-changes) for what CI still runs.
- **Output:** docs under `/docs`, with claims checked against current source.

### Writing an ADR

- **Entry:** any non-obvious or architectural decision. A standing or architecture decision is an ADR in `docs/adr/`, written from `docs/adr/TEMPLATE.md`; any other is a log bullet.
- **Format of a bullet (the convention):**

```
**YYYY-MM-DD** · **Decision title.** <mechanism: what changed, why, the
failure mode it addresses> _Reversible: <exactly how to undo this>._
```

- **Rules:**
  - Every entry ends with how to undo it.
  - Failed attempts stay in the log as "Falsified first attempt: ..." entries.
  - Cite evidence where it exists: PR numbers and external doc URLs. Cite a branch SHA only while it resolves on `main`.
  - New entries go at the top, one bullet per decision, starting with its date. Older entries may sit under a dated heading.
- **Output:** an ADR in `docs/adr/`, or a dated bullet at the top of its `docs/decisions/` month file.

### Opening and converging a PR

- **Entry:** a ready branch.
- **Steps:**
  1. Meet [Done means verified](../../AGENTS.md#done-means-verified). Open the PR with `gh pr create`.
  2. Reply in each review thread before resolving it. claude-review runs only when an owner, member or collaborator comments `/claude-review`.
  3. Merge when the list is met. The owner approves Argos and squash-merges into `main` in the browser. An agent prepares the PR and may merge only into a non-`main` integration branch.
- **Output:** a merged PR.
