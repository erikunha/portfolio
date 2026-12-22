# Development Lifecycle

How a change flows from requirement to production. Git hooks and CI enforce checks. Project instructions add procedural review steps.

## The lifecycle at a glance

Planning, up to the first line of code:

```mermaid
flowchart LR
    idea["Idea"] --> brainstorm["Brainstorm"] --> spec["Spec (local)"]
    spec --> agate{"plan-review PASS?"}
    agate -->|no| spec
    agate -->|yes| plan["Plan"] --> branch["Feature branch"] --> tdd["TDD"]
```

From the first commit to an open pull request:

```mermaid
flowchart LR
    commit["commit"] --> hooks["pre-commit, commit-msg"] --> push["Start git push"]
    push --> verify["pre-push: verify"] --> full["ci:full"] --> pr["gh pr create"]
```

From review to deploy:

```mermaid
flowchart LR
    review["Review, answer findings"] --> ready["CI green, Argos approved"]
    ready --> merge["Squash-merge by owner"] --> deploy["Vercel deploy"]
    deploy --> smoke["Smoke test"]
```


## Before the first commit

1. **Brainstorm.** Agree the intent, requirements and chosen approach, with failure modes considered up front.
2. **Spec.** Write the requirements and acceptance criteria. Specs stay local: `.gitignore` excludes `specs`, `.specify` and generated spec-kit skills. The tool that writes a spec is the engineer's choice.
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
It fails a focused test, a test body with no assertion and a skip without a reason string.
A call to a helper that asserts counts as an assertion, whether the helper is local, imported or reached through a re-export.

A new or upgraded direct dependency also needs its entry in `dependency-vetting.json` (purpose, license), because `pnpm verify` runs `check:dependency-vetting`.

## Open the PR

Open no PR until tests, performance gates and baselines have run on a locked design.

Run `pnpm ci:full`.
It runs every CI check one stage at a time: the verify chain, commitlint, gitleaks, audit, the build with the bundle and route-JS gates, a11y, every Playwright project, the visual specs and Lighthouse.
It ends with a table of passed, failed and not-run stages.
The exit code is 0 when every stage passed, 1 when one failed, 3 when one did not run and 2 for bad arguments.
The paid evals and the GitHub-only jobs are listed as not-run with their reason.

Add `--linux` when the change touches an e2e spec or WebKit behavior.
It runs the WebKit and Chromium e2e stages in the CI Playwright image on Docker and exits 3 when Docker is missing.
Each local container has two CPUs. WebKit runs one worker to limit peak memory. Chromium runs two.
The scope is `gate` (the specs that failed on Linux before), `changed` (also the specs changed since the merge base) or `all` (the full matrix).

`pnpm gates:runtime` is the quick single-project run: build, server, LHCI desktop and mobile, axe and e2e. A docs-only change skips the bundle, route-JS and runtime gates.

Then `gh pr create` fills the PR template. Every section must be non-empty. The author and the reviewer check that, and no gate does.

## Review

Review the PR against `REVIEW.md`. Run every repository skill whose trigger matches the diff and look at the rendered result. Answer every blocking finding. claude-review runs only when an owner, member or collaborator comments `/claude-review`, with no automatic follow-up round.

## Merge

The gates are `pnpm ci:local` and CI, with CI green, the Argos visual check approved and the base contained. A review with its blocking findings answered is also required. Nothing in CI reads the review threads.

## Deploy and smoke

Vercel deploys on merge to `main`. `attest-build` in `ci.yml` attests the build artifact on `main` only.

The `smoke.yml` workflow verifies the production deployment. [review-merge-release](./review-merge-release.md#release) lists its checks.

Record a decision as a bullet with a reversibility note in the `docs/decisions/` month file of its date, and a standing one as an ADR in `docs/adr/`, in the commit that makes it. Run `pnpm decisions:index` in the same commit.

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

## The gate chain between "written" and "merged"

```mermaid
flowchart LR
    subgraph commit["per-commit"]
        g1["Biome + staged gitleaks"] --> g2["commitlint"]
    end
    subgraph prepush["pre-push (blocks)"]
        g3["no direct main"] --> g4["branch name"] --> g7["pnpm verify:push"]
    end
    subgraph prepr["pre-PR (manual)"]
        g8["ci:full (every CI check, in sequence)"] --> g11["gates:runtime (LHCI)"]
    end
    subgraph open["post-open"]
        g13["Review the pull request"]
    end
    subgraph premerge["pre-merge"]
        g15["ci:local"] --> g18["findings answered"]
    end
    commit --> prepush --> prepr --> open --> premerge --> merge["squash-merge"]
```
