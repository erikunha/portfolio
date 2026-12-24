# 0005. Every gate is registered once in a manifest, with a seeded violation

Date: 2026-12-15
Status: Superseded in part by 0026 (row fields and the single process)

## Context

The repository has 63 package scripts, about 33 gate files, 19 `verify` steps and 29 `ci:full` stages. Parity tests (`ci-verify-parity.test.ts`, `ci-full-stages.test.ts`) tie the lists together, and the command table in `AGENTS.md` is a hand copy.

Nothing stops a gate from being deleted. `STANDARDS.md` chapter 11 says so. There are three pin gates, four byte gates and several gates that test gates. A path-scoped gate can scan nothing after a move and stay green. The static chain takes 26.6 seconds with about 80 seconds summed, and `pnpm` start-up alone takes 3.3 seconds.

A gate that fails often for no cause, or that nobody can justify in one sentence, teaches people to ignore gates.

Sources: Google Software Engineering at Google chapter 20 (actionable, under 10% effective false positives), Böckeler (Maintainability sensors), Ford, Parsons and Kua (fitness functions), DORA (feedback in minutes), Hammant (trunk-based development), Roberts (Performance Budgets, Pragmatically), Russell (Performance Inequality Gap), Pollard (the first 14 KB).

## Decision

One manifest, `scripts/gates/manifest.ts`, lists every gate. A row holds:

- the id and the command,
- the property it measures, in one sentence,
- the tier: `fast`, `build`, `browser` or `scheduled`,
- what it needs (a build, a server, a browser),
- the seeded violation that makes it fail,
- the remediation line,
- the decision record that explains it.

`scripts/ci/verify.ts`, `scripts/ci/ci-full-stages.ts` and the gate table in the docs read the manifest or are checked against it. A committed list of gate ids fails the chain when an id disappears without a decision record.

Gate rules.

1. A gate is actionable, deterministic, cheap for its tier and registered once. Fast checks run first and expensive checks later.
2. A gate measures a real property. It is fixed at the property, never loosened. The one acceptable gate edit corrects an assertion that fires on the ideal state.
3. Gates that hold one property merge. A gate whose property another gate provably holds is removed, and the seeded violation is shown failing on the survivor first.
4. The static checks run as named checks in one process that shares one tracked-file listing. Each still reports and fails by name.
5. Every path-scoped gate prints how many files it scanned. A move may not lower the count.
6. A budget is a safeguard set from measurement. A new ratchet reads "never worse than it is now", and a committed count may only fall. A lab model is labelled a proxy.
7. The job names that `ci-gate` or a repository ruleset reads do not change: `test`, `e2e-functional`, `e2e-visual-chromium`, `performance`, `AI Eval` and `ci-gate`.

## Alternatives

- Keep the lists hand-maintained with parity tests. Rejected: the parity tests move with the lists, so they do not stop a deletion.
- Delete the gates that look redundant at once. Rejected: the repository rule forbids weakening a gate, and a removed gate with no red fixture on its replacement is a weakened gate.
- Generate everything from `package.json` scripts. Rejected: a script name carries no tier, no property and no fixture.

The strongest objection: the manifest is one more file to keep right. It is read by the runners, so a wrong row fails the chain instead of rotting.

## Consequences

- Adding a gate means adding a row with a red fixture. Removing a gate means a decision record and the fixture on the replacement.
- The manifest commit changes no gate behaviour: same steps, same order, same exit codes.
- The parity tests move in the same commit as the manifest.
- Gate output names the cause once. The JavaScript gate and the document-bytes gates share a report so one cause gives one readable failure.

## Enforced by

- Existing: `ci-verify-parity.test.ts`, `ci-full-stages.test.ts`, `__tests__/meta/lighthouse-budgets.test.ts` (fails when a Lighthouse assertion is lowered, warned or turned off) and `pnpm ci:full --list`.
- `pnpm check:baseline-docs` holds the gate scan counts.
- `scripts/gates/manifest.ts` is the manifest. `scripts/__tests__/gate-manifest.test.ts` fails when an id leaves it without a `retired` entry that names a record. `scripts/gates/ratchet.json` holds the id list, the `retired` entries and the ratchet counts.
- No tool holds a merged supply-chain gate, a one-process static chain or a property sentence for every row.

## Reversibility

The manifest is a data file read by two runners. Reverting means restoring the two lists, which the old parity tests still check. The decision is wrong if the manifest causes more gate failures than it prevents deletions. Review that after the first milestone that uses it.
