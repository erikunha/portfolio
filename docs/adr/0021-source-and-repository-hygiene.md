# 0021. Source is bare, and the repository tracks only what it uses

Date: 2026-12-15
Status: Accepted
Locks: no prose comment in source (machine directives only); no em or en dash in a tracked text file; the repository keeps only skills that help an agent work in it
Rejects: tracked spec-kit and brainstorming workflow files
Log: [2026-07-10 prose comments stripped](../decisions/2026-07.md#2026-07-10-2489), [2026-07-17 workflow plans untracked](../decisions/2026-07.md#2026-07-17-ce6e), [2026-07-19 spec-kit untracked](../decisions/2026-07.md#2026-07-19-11d2), [2026-11-13 repository skills only](../decisions/2026-11.md#2026-11-13-6041)

## Context

Decision narration, history and restated rules had piled up in source comments, and the owner chose to strip them. The durable reason lives in the log, a test failure message or a commit body. Workflow plans and specs are pre-decision artifacts, not repository knowledge. The owner also removed the skills that were a development workflow rather than repository knowledge.

## Decision

Comments are machine directives: `biome-ignore` with a reason, `behavioral-test-allow`, `@ts-*`, shebangs and triple-slash references. A sentence in a comment, a doc or an ADR that restates a gate is deleted. A decision records once in the cheapest durable place.

## Consequences

- A reader finds why in the log and what in the code.
- A tool that a contributor installs for their own workflow stays out of the tree.

## Revisit triggers

- A machine directive cannot say why a rule is wrong at one site.
- The owner wants a workflow tool tracked again.

## Enforced by

- `pnpm check:no-dashes`.
- `pnpm check:comments` for prose comments outside test files.
- `__tests__/meta/ai-config.test.ts` for harness terms and retired skill names in tracked files.
- Review holds the rest.
