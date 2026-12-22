# Onboarding (Process)

> How to do the work. [`/docs/11`](../11-onboarding.md) covers reading the architecture. This page covers shipping through the gates.

## The 30-second model

Work flows from spec to plan check, plan, test-first implementation, the gate chain, squash-merge and ADR. Git hooks and CI enforce checks. Which AI tools you use, if any, and how you review before a PR are your own choice.

## Day 1: understand the flow

1. Read [development-lifecycle.md](./development-lifecycle.md) and [review-merge-release.md](./review-merge-release.md). They cover the path from idea to production and the gates on it.
2. Read [ai-assisted-development.md](./ai-assisted-development.md) for how AI takes part.
3. Skim [agents-skills-hooks-mcp.md](./agents-skills-hooks-mcp.md), the reference for the CI review files and git hooks.
4. Read [`/docs/02-domain`](../02-domain.md) and [`/docs/01-architecture`](../01-architecture.md) for what the product is.

## Day 2: run the gates locally

1. `pnpm install && pnpm dev`. Then `pnpm verify` once. Read what each gate checks ([engineering-standards](./engineering-standards.md)).
2. Read [`/docs/09-hidden-knowledge`](../09-hidden-knowledge.md).
3. Your first push runs `.husky/pre-push`: it blocks a direct push to `main`, requires a `<type>/<description>` branch name, and runs `pnpm verify:push` (the static gates and the unit tests the push can affect). There is no project review-stamp check.

## Day 3: make a change through the full pipeline

Pick a small change (a content edit or a design-system variant per the [workflow-playbook](./workflow-playbook.md)) and take it all the way:

```mermaid
flowchart LR
    tdd["write a failing behavior test"] --> edit["implement"] --> commit["commit with a scope"]
    commit --> push["push (passes pre-push)"]
    push --> pr["ci:full; non-docs gates:runtime; open PR"]
    pr --> conv["review the pull request"] --> ready["findings answered + Argos approved"] --> merge["squash-merge by the owner"]
    merge --> deploy["deploy; document architectural decisions with the change"]
```

Runtime checks depend on the affected surface.

## Five working rules

1. Scope every commit: `type(scope): subject`, with the feature area as the scope. commitlint rejects a commit without one.
2. Branch as `<type>/<description>`. The pre-push hook enforces it. Never commit on `main`.
3. Review your diff before opening the PR. The pre-push hook checks the branch and runs `pnpm verify:push`. The claude-review workflow reviews the PR only when an owner, member or collaborator comments `/claude-review`.
4. Fix a red gate by fixing the property. Do not disable the gate.
5. Record decisions in `docs/decisions/` with a reversibility note, and standing ones as ADRs in `docs/adr/`.

## Where answers live

| Question                         | Source                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| Why is this like this?           | `DECISIONS.md` (the index: locked and rejected first, then every entry by month)           |
| What is the rule here?           | `STANDARDS.md` chapter + the enforcing gate                                               |
| How do I do X workflow?          | [workflow-playbook.md](./workflow-playbook.md)                                            |
| What does this gate want?        | run it and read its output                                                                |
| What is the agent allowed to do? | `AGENTS.md` + `.claude/rules/*` + [agents-skills-hooks-mcp](./agents-skills-hooks-mcp.md) |
| What was just being worked on?   | recent commits and open PRs (no project handoff ledger)                                   |

## When you are stuck on a gate

| Symptom              | Remedy                                                  |
| -------------------- | ------------------------------------------------------- |
| Push blocked on main | push a feature branch and open a PR                     |
| Invalid branch name  | use a permitted `<type>/<description>` prefix           |
| commit rejected      | check the scope is present and the type is conventional |

## Working independently

You can work independently when you can take a requirement through a spec and the plan check, implement it test-first, pass the gate chain, open a PR, take it to merge readiness and record the ADR. The [workflow-playbook](./workflow-playbook.md) is the reference.
