# 0027. The stack is locked, with TypeScript 7 as the compiler

Date: 2026-12-24
Status: Accepted
Locks: Next.js 16 App Router; React 19; TypeScript strict, compiled by TypeScript 7; the TypeScript compiler API only from `@typescript/typescript6`; Biome for lint and format; pnpm only, installed with the frozen lockfile; zod held at its patch range; Vitest and Playwright as the test runners
Log: [2026-05-13 stack locked](../decisions/2026-05.md#2026-05-13-cfbc), [2026-07-12 TypeScript back for Stryker](../decisions/2026-07.md#2026-07-12-f81b), [2026-11-06 ranges not exact pins](../decisions/2026-11.md#2026-11-06-6121)

## Context

[0010](./0010-stack-lock.md) held `typescript` at 6.x because `@stryker-mutator/core` read `tsconfig.json` through the TypeScript JS API, which TypeScript 7 does not have. Version 10.2.0 of the `@stryker-mutator` packages reads it without that API. The type check already ran on a preview of the native compiler, so the repository installed two compilers to use one.

Two facts still keep the stack narrow.

- `zod` moves by patch only, because its minor bumps break inference.
- A dependency takes a range, never an exact pin, except where a minor breaks this repository.

## Decision

The stack lines of `AGENTS.md` are the lock. A change to one of them needs a new record that supersedes this one. A package manager other than pnpm, a second linter or formatter, and a second test runner for the same tier are out.

`pnpm typecheck` runs `tsc` from `typescript` 7, and `next build` type checks through the same `tsc` because `experimental.useTypeScriptCli` keeps its Next.js default. Every script and test that parses source gets the compiler API from `@typescript/typescript6`.

## Alternatives

- Stay on 6.x with the native preview beside it. It keeps two compilers and a pinned nightly build, and gains nothing since Stryker 10.2.0.
- Parse source with another parser and drop `@typescript/typescript6`. It rewrites every gate that reads the syntax tree, with no defect to fix.

## Consequences

- The build, the type check and the editor use one compiler version.
- `@typescript/typescript6` parses only the syntax that TypeScript 6 knows. A gate that reads a file with newer syntax fails until that package or the gate changes.
- A major bump of a locked package is a decision, not a chore: it needs its own record, a measured result and a revert path.
- The lockfile is the source of truth. CI installs with `--frozen-lockfile`.

## Revisit triggers

- TypeScript 7 ships a stable compiler API. Move the gates to it and drop `@typescript/typescript6`.
- A mutation run or the build needs the JS API of `typescript` again. Undo with `typescript` at `~6.0.3` and the `@stryker-mutator` packages at 10.1.1.
- Biome cannot express a rule that a boundary or a gate needs and a GritQL plugin cannot either.
- Next.js drops the App Router model this site renders with.

## Enforced by

- `pnpm typecheck` and `pnpm build` run the TypeScript 7 compiler.
- `pnpm check:mutation-dry-run` fails when Stryker cannot start with the installed compiler.
- `pnpm check:dep-pinning` rejects exact pins for stable versions.
- `pnpm check:dependency-vetting` requires a purpose and license entry for each direct dependency.
- CI runs the install with `--frozen-lockfile`.
