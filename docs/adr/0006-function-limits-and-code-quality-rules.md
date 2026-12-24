# 0006. Functions are small, modules are deep, and a style rule exists only when a tool holds it

Date: 2026-12-15
Status: Superseded in part by 0026 (allowed directives)

## Context

Counts for production code, 622 files and 3,249 functions:

- 62 functions pass cognitive complexity 15, and 10 take more than 4 parameters.
- 82 functions pass 50 lines and 59 pass 80. The largest are `main` in `evals/ask/runner.ts` (328 lines), the `InteractiveShell` component (326), `createAskStream` (285) and `ContactForm` (229).
- 269 unnamed numeric literals, 91 of them in `features/links/model/qr.ts`.
- About 39 prose comment lines in 10 files, and prose comments in `vitest.config.ts` and `playwright.config.ts`.
- 17 `void` promise calls, 10 `.catch(() => null)` sites and 16 catch bodies that return a bare fallback.
- 116 imports that climb two or more levels.

The repository already holds `any` at 0, non-null assertions at 0, nested ternaries at 0 and enums at 0. `pnpm check` fails on warnings, so a rule at warn level is not available as a stepping stone.

The Clean Code TypeScript guide (labs42io) is a useful reference but predates TypeScript 5, Server Components and Biome, and is class-centred. Where the repository is stricter (no comments, no enums, no `any`), the repository wins.

Size rules can fight depth. Splitting by size alone makes shallow functions that must be read together, and a line limit can push complexity into property chains.

Sources: Martin (Clean Code), labs42io (clean-code-typescript), Ousterhout (A Philosophy of Software Design), Böckeler (Maintainability sensors), Fowler (Remove Dead Code), Google Software Engineering at Google chapter 20 (actionable checks).

## Decision

**Depth and size do not conflict.** Depth is about a module's interface: a module hides a decision behind a small interface. Size is about the functions inside it: short, one job each. A split that only forwards a call is not a split, and review rejects it.

**Limits.**

- Cognitive complexity at most 15 (`noExcessiveCognitiveComplexity`): error.
- At most 4 parameters (`useMaxParams`): error.
- A function line limit of 50 (`noExcessiveLinesPerFunction`), one value for logic and components: a ratchet count, not an error.

The end state for every limit is an error with no suppression. Cognitive complexity and parameters are there. The line limit is not: the functions over it are in the shell and contact client files, and the decision log records why they stay (2026-12-21 and 2026-12-22). `content/` is linted like the other folders.

While a rule is not met, a committed count in `scripts/gates/ratchet.json` replaces a warning. A count may only fall.

**Production code** here means `app/`, `components/`, `content/`, `design-system/`, `evals/`, `features/`, `lib/` and `scripts/`, without `__tests__/`, `tests/` and `*.test.*`, `*.spec.*` and `*.e2e.*` files. Tool configs and other files at the repository root are outside it.

**Rules held at error.**

- In production code: `noExcessiveCognitiveComplexity`, `useMaxParams`, `noMagicNumbers`, `noShadow`, `noNegationElse`, `noReExportAll` and `noNonNullAssertion`. Outside production code `noNonNullAssertion` is a warning, which `--error-on-warnings` still fails.
- In every linted file, tests included: `noFloatingPromises`, `noMisusedPromises`, `useThrowOnlyError`, `noParameterAssign`, `noEnum`, `useDefaultParameterLast`, `noEmptyBlockStatements` and `noConsole`. `noConsole` allows `log`, `info`, `warn` and `error`. A `noEmptyBlockStatements` site that is right as written carries a `biome-ignore` with its reason.

**Ratchet counts, not errors.** `noExcessiveLinesPerFunction` and `noVoid`, counted over production code. The `void` operators that remain mark promises nobody awaits on purpose (2026-12-21).

**Other rules.**

- Nursery rules are not adopted, because their names and behaviour can change. The exceptions are `noFloatingPromises`, `noMisusedPromises` and `noTailwindRawColors`, which are errors.
- Bare source: a gate fails any comment that is not a machine directive (`biome-ignore`, `behavioral-test-allow`, `@ts-*`, shebang, triple-slash). It uses the TypeScript scanner, so a `//` inside a string or a URL does not match. A comment that records a decision moves to a decision record or a failure message.
- No magic values: a named constant, enum-like union or interface for every unexplained literal. Specification data, such as the QR tables, lives in named constant tables, one name per table. A name that restates the number (`const TWO_THOUSAND = 2000`) is rejected in review. Tests are exempt.
- No dead code: a dead-code gate reports no unused file, export or dependency. An export used only by a test is dead and goes with that test.
- Every promise has a visible outcome. Every `catch` handles the error, rethrows with `cause`, or returns a fallback whose type says a failure happened.
- One way: one alias, one client marker, one class-name helper, one place for each rule.

**Mode-switch booleans** are reviewed by a check on exported non-component functions with two or more parameters. It is adopted at error only if fewer than 10% of its findings are false positives. Otherwise real mode switches are fixed by hand and the check is not added.

**Not adopted from the guide:** enums for intent, the class and SOLID chapters, functional over imperative (loops stay in hot paths under the INP budget), `noBarrelFile`, `noIncrementDecrement`, `useExplicitType`, and a gate on `await` in loops.

## Alternatives

- Hard limits from the start. Rejected: a limit at error before the code meets it blocks every commit.
- No size rule. Rejected: the size of a function is a sensor for readability, and the work asks for small readable functions.
- Counts that may not grow, held to the end. Rejected: a count is not a limit, and the end state needs zero.
- Limits at error as the final state, ratchets while the work runs. Chosen.

The strongest objection: forced splits make shallow functions. The check is a measurement. After the refactors, count the functions whose body is one call to a function with the same parameters.

## Consequences

- Production files change to meet the limits. Tests keep their bodies, so a changed test body signals a behaviour change.
- A split of an island can change render counts and bytes. `InteractiveShell.render-count.test.tsx`, the INP guard and `pnpm route-js-check` hold those.
- A site that gains a log line or a changed fallback is a behaviour commit, not a tidy commit.
- Reasoning that sat in comments, such as the round-trip model in `scripts/gates/critical-bytes.ts`, moves to a decision record that the manifest row links.

## Enforced by

- Existing: `pnpm check` runs Biome with `--error-on-warnings`, and `noImportCycles` is at error.
- `biome.json` sets the rules above to error, and `__tests__/ci/biome-rules.test.ts` fails when one stops being an error.
- `pnpm check:ratchet` holds the counts for `noExcessiveLinesPerFunction` and `noVoid`. It also counts `noExcessiveCognitiveComplexity`, `useMaxParams` and `noMagicNumbers`, all at zero.
- `pnpm check:comments` holds the comment gate outside test files, `pnpm check:ratchet` holds the count of comments in tests, `pnpm check:dead-code` the dead-code gate, and `noRestrictedImports` in `biome.json` the `@/` alias rule.
- Review holds the promise and catch handling that no rule covers.

## Reversibility

Each rule is a line in `biome.json` or a gate in the manifest. The decision is wrong for a limit if more than 10% of the splits made to meet it only forward a call, or if per-route JS leaves tolerance because of them. Then that limit is set at the 95th percentile of the measured distribution and the reason is recorded in a new record.
