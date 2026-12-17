# 0006. Functions are small, modules are deep, and a style rule exists only when a tool holds it

Date: 2026-12-15
Status: Accepted

## Context

Counts for production code, 622 files and 3,249 functions:

- 62 functions pass cognitive complexity 15, and 10 take more than 4 parameters.
- 82 functions pass 50 lines and 59 pass 80. The largest are `main` in `scripts/eval/ask-eval.ts` (328 lines), the `InteractiveShell` component (326), `createAskStream` (285) and `ContactForm` (229).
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

**Limits.** Held at error, with no suppression, by the end of the refactor:

- cognitive complexity at most 15 (`noExcessiveCognitiveComplexity`),
- at most 4 parameters (`useMaxParams`),
- a function line limit (`noExcessiveLinesPerFunction`), one value for logic and one for components, both taken from the measured distribution after the refactors.

`content/` data builders are data and are scoped out by path.

While the work runs, committed counts replace warnings. A count may only fall.

**Rules held at error.**

- Biome: `noFloatingPromises`, `noMisusedPromises`, `useThrowOnlyError`, `noParameterAssign`, `noEnum`, `useDefaultParameterLast`, `noReExportAll`, `noNonNullAssertion`, `noEmptyBlockStatements`, `noConsole`, `noVoid`, `noShadow`, `noNegationElse` and `noMagicNumbers` in production code, scripts included.
- Nursery rules are not adopted, because their names and behaviour can change.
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
- To be enforced in M3: the zero-hit Biome rules at error, the comment gate with a seeded comment, the starting counts for literals, limits and promises, and the `@/` alias rule.
- To be enforced in M8: the dead-code gate, the counts at zero in each owned path, the promise and catch handling, and a test per changed site where the dependency throws.
- To be enforced in M17: cognitive complexity, parameters and line limits at error with no suppression.

## Reversibility

Each rule is a line in `biome.json` or a gate in the manifest. The decision is wrong for a limit if more than 10% of the splits made to meet it only forward a call, or if per-route JS leaves tolerance because of them. Then that limit is set at the 95th percentile of the measured distribution and the reason is recorded in a new record.
