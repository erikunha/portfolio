# 0007. Quality decides when quality and delivery speed conflict

Date: 2026-12-15
Status: Superseded in part by 0030 (a removed test always needs a replacement)

## Context

A large refactor can reach green by weakening a gate, softening a test or stopping at the first passing build. The repository rules already forbid the first two. They say little about what the finished code must look like.

The end state this work aims at has deep modules, clear boundaries, behavioural tests that fail for useful reasons, honest gates, small readable functions, explicit error handling and no dead code. Mutation testing can show that assertions were not hollowed, which coverage cannot.

Sources: Fowler (Is High Quality Software Worth the Cost?), Beck (Tidy First?), Böckeler (Maintainability sensors), Inozemtseva and Holmes (ICSE 2014), Just et al. (FSE 2014), Ousterhout (A Philosophy of Software Design), Google Software Engineering at Google chapter 20.

## Decision

Quality decides when quality and delivery speed conflict. Every workstream in every milestone meets this bar, and its command output is in the milestone pull request.

| # | Bar | Measure |
| --- | --- | --- |
| Q1 | Lint at error | `pnpm check` is green. Every enabled Biome rule is at error. No new `biome-ignore`. The count at the base commit does not grow, and each keeps its reason |
| Q2 | Small functions | In owned paths: cognitive complexity at most 15, at most 4 parameters, and the line limit of 0006. No suppression. No split that only forwards a call |
| Q3 | Mutation score on touched logic | For each touched file under `server/`, `model/` or `wire/`, `lib/**` and `app/api/**`: score at least the base score and at least 80. Each surviving mutant is listed as equivalent or arid with one line of reason. The suite break threshold of 65 stays |
| Q4 | No new flaky test | Every new or rewritten test passes 20 consecutive repeats with zero retries: the Vitest repeat option for unit tests, `--repeat-each 20` on Chromium and on Linux WebKit for tagged specs. This finds gross races only: 20 repeats show a 5% flake 64% of the time and a 1% flake 18% of the time. The CI history of `main` is the measure that finds the rest |
| Q5 | Red first | Each new test is shown failing before the change. Each "held by" claim is broken once and the check is seen to fail. The output is quoted in the commit body |
| Q6 | No dead code | The dead-code gate reports nothing in owned paths |
| Q7 | Explicit error handling | No empty catch without handling, no promise without an outcome, no fallback value that hides a failure from the type |
| Q8 | Behavioural tests | Role-first queries, state over interaction, no assertion that the old state is gone, no source-text assertion without the allow tag |
| Q9 | Deep modules | The public surface of a touched module does not grow without a reason in the commit body. A new export has a production importer |
| Q10 | Repo text rules | No source comment except directives, no em or en dash, named literals |

Supporting rules.

- A test is never deleted without a behavioural replacement. The replacement is named, and a seeded violation fails it.
- A gate is never weakened. A gate that cannot be fixed in scope is escalated with the root cause, the options and the smallest change.
- A miss against a target is explained in the milestone pull request. It is not hidden.
- Review rejects a split that only forwards a call, a name that restates a number, and a test that asserts source text.

## Alternatives

- Treat the bar as advice. Rejected: advice drifts under delivery pressure, and a bar that is not measured is not a bar.
- A single score. Rejected: the rows measure different properties, and a total hides the weak one.
- Mutation score for all code. Rejected: mutation does not mutate UI code, so Q8 and the manual seeded break cover the island tests.

The strongest objection: mutation runs cost hours. The per-pull-request job runs only on changed logic files, which keeps Q3 cheap.

## Consequences

- A milestone is not done on a green build alone. It is done when the bar and the no-behaviour-change checklist have output attached.
- Work takes longer. That is accepted.
- Q3 needs the mutation job from M2, and Q6 needs the dead-code gate from M8. A milestone before then states which rows were measured by hand.

## Enforced by

- Existing: `pnpm check` (Q1, Q10), `pnpm check:no-dashes` (Q10), `pnpm check:test-integrity` (Q8 in part), `pnpm check:mutation-dry-run`, and the 65 break threshold in `stryker.config.mjs` (Q3 floor).
- The changed-files job of `.github/workflows/mutation.yml` fails when changed logic scores under the 65 break threshold (Q3). Review holds the base score and the 80 floor.
- `pnpm check:comments`, `noMagicNumbers` in `biome.json` and `pnpm check:ratchet` (Q2, Q10).
- `pnpm check:dead-code` (Q6).
- Held by review against `REVIEW.md` at every milestone: Q4, Q5, Q7, Q8 and Q9, with the output in the pull request.

## Reversibility

The bar is a table. A row changes through a new record. A row is relaxed only with a measurement that shows it forces a worse result. The bar as a whole is wrong if a milestone cannot be made green on its own with it: split the milestone before relaxing the bar.
