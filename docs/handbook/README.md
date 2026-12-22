# Engineering Handbook

> How engineering happens in this repository: the lifecycle, AI-assisted development, the workflows, the gates and the knowledge system. This is the process layer. The codebase layer (architecture, components, API) is in [`/docs`](../README.md).

## Doc sets

| Layer                       | Where                                                          | Answers                                                                                 |
| --------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Architecture (the code)     | [`/docs/01`-`/docs/11`](../README.md)                          | What the system is, how it renders, how the API works                                   |
| Handbook (the process)      | this folder, `/docs/handbook/*`                                | How work flows from idea to production, how AI participates, how changes are reviewed, tested and released |
| Canonical intent (root)     | `ARCHITECTURE.md`, `STANDARDS.md`, `DECISIONS.md`, `AGENTS.md` | The system design, the engineering bar, the decision log index, the agent instructions             |

The handbook links to the other two.

## Handbook contents

| Doc                                                        | Covers                                                                                                                                                      |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [development-lifecycle.md](./development-lifecycle.md)     | The SDLC end to end: idea -> spec -> plan -> implement -> review -> merge -> release, plus the responsive critique pass                      |
| [ai-assisted-development.md](./ai-assisted-development.md) | How AI participates in the SDLC: context, the work loop, review                                                             |
| [agents-skills-hooks-mcp.md](./agents-skills-hooks-mcp.md) | Reference for the agent files the CI review reads, the git hooks and the review workflows                                                                  |
| [workflow-playbook.md](./workflow-playbook.md)             | Runbooks: feature, bug fix, refactor, perf, a11y, ADR, PR, review                                                                              |
| [review-merge-release.md](./review-merge-release.md)       | The gate chain from commit to production, opt-in review, release and rollback                                                                               |
| [lessons.md](./lessons.md)                                 | Numbered rules learned from review findings and CI reds, each with the check that proves it                                                                 |
| [review-standard.md](./review-standard.md)                 | The manual or agent review prompt (the bot uses `.github/claude-review-prompt.md`): rules by file type, extracted from past findings, and the pre-push list |
| [knowledge-architecture.md](./knowledge-architecture.md)   | How engineering knowledge is organized (specs, plans, ADRs, memory) and the documentation standards                                                         |
| [engineering-standards.md](./engineering-standards.md)     | The explicit standards index and the gate that enforces each                                                                                                |
| [engineering-audit.md](./engineering-audit.md) | Which checks are enforced by hooks and CI and which are workflow conventions |
| [onboarding.md](./onboarding.md)                           | Process onboarding: shipping through the gates                                                                                             |
| [static-test-triage.md](./static-test-triage.md)           | Every test that reads the file system, sorted by what it checks and where the check belongs long term                                                     |
| [dependency-hygiene.md](./dependency-hygiene.md)           | The nine dependency surfaces (lockfile, release age, pinning, vetting, audit, publish trust, review, Dependabot, tool pins) and the question each answers    |

## Enforcement boundaries

Git hooks check commits and pushes. CI checks source, build output and selected runtime behavior. Plan review (the `plan-review` skill) and pre-PR review (against `REVIEW.md`) are workflow conventions. [engineering-audit](./engineering-audit.md) lists the limits.

Start with [onboarding.md](./onboarding.md).
