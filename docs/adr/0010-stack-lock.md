# 0010. The stack is locked

Date: 2026-12-15
Status: Accepted
Locks: Next.js 16 App Router; React 19; TypeScript strict; Biome for lint and format; pnpm only, installed with the frozen lockfile; TypeScript held at 6.x; zod held at its patch range; Vitest and Playwright as the test runners
Log: [2026-05-13 stack locked](../decisions/2026-05.md#2026-05-13-cfbc), [2026-07-12 TypeScript back for Stryker](../decisions/2026-07.md#2026-07-12-f81b), [2026-11-06 ranges not exact pins](../decisions/2026-11.md#2026-11-06-6121)

## Context

The first log entry locked the stack on 2026-05-13. Three later facts keep it narrow today.

- `typescript` stays at 6.x because Stryker reads `tsconfig.json` through the TypeScript JS API, which TS 7 removed. `--latest` would move it.
- `zod` moves by patch only, because its minor bumps break inference.
- A dependency takes a range, never an exact pin, except where a minor breaks this repository.

## Decision

The stack lines of `AGENTS.md` are the lock. A change to one of them needs a new record that supersedes this one. A package manager other than pnpm, a second linter or formatter, and a second test runner for the same tier are out.

## Consequences

- A major bump of a locked package is a decision, not a chore: it needs its own record, a measured result and a revert path.
- The lockfile is the source of truth. CI installs with `--frozen-lockfile`.

## Before TypeScript 7

`@stryker-mutator/core` 10.1.1 reads `tsconfig.json` through the TypeScript JS API when it builds its sandbox. 10.2.0 does not. All of these must hold in the change that moves to TypeScript 7.

- The three `@stryker-mutator` packages are at 10.2.0 or later. 10.2.0 clears `minimumReleaseAge` in `pnpm-workspace.yaml` on 2026-12-25.
- Every script and test that parses source gets the compiler API from `@typescript/typescript6`, because TypeScript 7 has no JS API. The package has its entry in `dependency-vetting.json`.
- `pnpm typecheck` runs `tsc`, and `@typescript/native-preview` is removed.
- `experimental.useTypeScriptCli` stays on, its Next.js default, so `next build` type checks through `tsc`.
- `__tests__/meta/stryker-typescript-api.test.ts` goes, and the documents that name the 6.x hold are updated.
- `pnpm typecheck`, the tests, the build and a mutation run pass.

## Revisit triggers

- The conditions above can be met. Lift the TypeScript hold.
- Biome cannot express a rule that a boundary or a gate needs and a GritQL plugin cannot either.
- Next.js drops the App Router model this site renders with.

## Enforced by

- `pnpm check:dep-pinning` rejects exact pins for stable versions.
- `__tests__/meta/stryker-typescript-api.test.ts` holds the TypeScript 6.x line.
- `pnpm check:dependency-vetting` requires a purpose and license entry for each direct dependency.
- The pre-push hook and CI run the install with `--frozen-lockfile`.
