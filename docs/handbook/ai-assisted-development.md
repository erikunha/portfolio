# AI-Assisted Development

> How AI participates across the SDLC: agent context, the work loop and where review happens. For the files, hooks and workflows themselves see [agents-skills-hooks-mcp](./agents-skills-hooks-mcp.md) and [docs/06](../06-ai-development.md).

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

- The hooks run as [agents-skills-hooks-mcp](./agents-skills-hooks-mcp.md#git-hooks) lists.
- CI runs its checks and the filtered runtime jobs on an eligible PR.
- An owner, member or collaborator comments `/claude-review`. The bot posts inline findings and a `Verdict:` line.

## 1. Context: what the agent knows

Project instructions split context between always-loaded guidance and task-specific references.
Pick the cheapest slot that still fires when needed, in this order: gate, skill, path-scoped rule, memory, prose in `AGENTS.md`.
Prose in `AGENTS.md` loads in every session, so it keeps only what no gate can show and stays under the line budget in `scripts/gates/harness-size.json` (`check:harness-size`).
A rule with no exceptions moves out of prose into a permission deny rule, a git hook or a CI gate.

```mermaid
flowchart TD
    subgraph always["Loaded every session"]
        cl["AGENTS.md (project instructions) via CLAUDE.md @import"]
        ucl["User-global instructions (runtime-dependent)"]
    end
    subgraph ondemand["Loaded on demand"]
        rules[".claude/rules/*.md (when editing matching paths)"]
        skills[".agents/skills/* (applied by the CI review when triggered)"]
        topic["STANDARDS.md chapters · /docs (when relevant)"]
    end
    subgraph runtime["Discovered at runtime"]
        mem["User-global memory (runtime-dependent)"]
        history["DECISIONS.md index, docs/decisions, docs/adr (why a thing is the way it is)"]
    end
    always --> agent["Claude Code"]
    ondemand --> agent
    runtime --> agent
```

- `AGENTS.md` is the single source of project instructions for any coding agent and for the CI review. `CLAUDE.md` imports it with `@AGENTS.md` and adds only Claude-specific lines.
- `.claude/rules/*.md` load only when the agent reads a matching path (`paths:` frontmatter): the API boundary, components and CSS, CI and gate configuration.
- Skills live in `.agents/skills/` and the CI review applies them. Only their name and description are always loaded.
- User-global memory depends on the active runtime. No project file defines a handoff location.

## 2. The agent's working loop

The project instructions define this loop. The table separates conventions from mechanical checks:

| Step               | Mechanism                                                    | Enforced by                                                                                  |
| ------------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Explore + plan     | brainstorming, planning                                      | `plan-review` PASS (convention)                                                              |
| Anticipate failure | pre-mortem                                                   | convention + plan tasks                                                                      |
| Implement          | test-first project rule                                      | convention                                                                                   |
| Self-verify        | project verification rule                                    | convention + `pnpm verify`                                                                   |
| Review             | claude-review only on request                                | `REVIEW.md` (every matching skill applied)                                                 |
| Resolve            | answer every blocking finding, then resolve the thread        | the review's own finding list                                                               |
| Record             | decision log entry or ADR                                    | PR template checklist (author confirmation)                                                  |

## 3. Review

claude-review (claude[bot]) is opt-in.
It runs only when an owner, member or collaborator comments `/claude-review` on a PR.
It posts inline review comments anchored to changed lines and closes with a `Verdict:` line.
A workflow step reds the job when the run posted none.
It is not a merge requirement.

The review before the merge is described in [review-merge-release](./review-merge-release.md#the-review-before-the-merge).

## 4. Enforcement and CI workflows

Git hooks and permission deny rules are listed in [agents-skills-hooks-mcp](./agents-skills-hooks-mcp.md). [docs/06](../06-ai-development.md) covers the CI jobs. A Semgrep finding that the baseline does not hold fails the `semgrep` job; the fixture and report-existence checks can fail it too.

`.github/workflows/claude-review.yml` handles PR review requested by a `/claude-review` comment. `.github/workflows/claude.yml` handles human `@claude` mentions with read-only tools and no `contents: write`. The two have different triggers and permissions.

## Prompt shapes

Each SDLC stage has its own prompt shape:

| Stage               | Prompt shape                                                       | Where it lives                                     |
| ------------------- | ------------------------------------------------------------------ | -------------------------------------------------- |
| Specification       | brainstorm -> spec with Context/Gaps/Changes                       | the engineer's own spec tool (local, untracked)    |
| Architecture review | four-gate plan review -> `GATE_RESULT: PASS \| BLOCK`              | `plan-review` skill                                |
| Implementation      | TDD: failing test first, smallest change                           | `test-first discipline (AGENTS.md)` |
| Review              | `claude-review` on request; any review follows `REVIEW.md` | `AGENTS.md` working agreement, `REVIEW.md`         |
| Documentation       | derive from code, link instead of repeating                        | source comparisons and canonical documentation     |

Choose verification from the affected behavior and the gate requirements. A docs-only change still runs `pnpm ci:local`.
