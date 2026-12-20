# Whole-codebase refactor

The progress list for the milestone series that restructures tests, folders, CSS, gates, the ask feature, CI and docs. Each independently verifiable batch goes through a pull request into `refactor/whole-codebase`. The owner reviews and merges the final pull request into `main` in M17. Keep this plan with the product so a fresh checkout includes the acceptance criteria.

The decisions live in the records of [docs/adr](../adr/README.md). This file holds the order and the acceptance of the work, not the reasons.

| Record | Decision |
| --- | --- |
| [0001](../adr/0001-feature-folders-and-shared-kernel.md) | Target layout: feature folders and a shared kernel |
| [0002](../adr/0002-dependency-rule.md) | Dependency rule |
| [0003](../adr/0003-test-tiers-and-test-doubles.md) | Test tiers and test doubles |
| [0004](../adr/0004-decision-record-format.md) | Decision-record format |
| [0005](../adr/0005-gate-manifest.md) | Gate manifest |
| [0006](../adr/0006-function-limits-and-code-quality-rules.md) | Function limits and code-quality rules |
| [0007](../adr/0007-quality-bar.md) | Quality bar |
| [0008](../adr/0008-milestones-and-integration-branch.md) | Milestones and the integration branch |
| [0023](../adr/0023-refactor-batches.md) | Independently verified batches |

## How a milestone is accepted

The closing pull request links each batch and includes the combined results for these checks.

- [ ] Every commit passes `pnpm typecheck`, `pnpm test --run` and `pnpm build`.
- [ ] The no-behaviour-change checklist of 0008 shows no difference against the baseline, except the differences a behaviour or upgrade commit lists.
- [ ] The quality bar of 0007 holds for every owned path.
- [ ] `pnpm ci:full` passes. A change to an e2e spec or to what WebKit exercises also passes `pnpm ci:full --linux`.
- [ ] Each user-visible change follows the protocol of 0008.

## Milestone map

| M | Outcome | Depends on |
| --- | --- | --- |
| M0 | The base is measured and the decisions are recorded | none |
| M1 | The open queue is in: design-system screenshots on Linux, the lab INP guard, the footer journeys | M0 |
| M2 | Mutation testing finishes with a score, weekly and per pull request | M0 |
| M3 | Guard rails: gate manifest, three test tiers, shared test support, zero-hit rules, ratchets, boundary report | M0 |
| M4 | Pilot move: the shared kernel is grouped and contact lives in one folder | M1, M2, M3 |
| M5 | Every domain lives in its folder, with its stylesheets and tests | M4 |
| M6 | The decision log is an index, monthly archives and numbered records | M0 |
| M7 | The unit suite is behavioural: fakes at the edge, role queries, no real waits | M5 |
| M8 | Production code meets the bar: small functions, named values, explicit errors, no dead code, thin routes | M7 |
| M9 | The browser suite is cheaper and steadier with the same properties | M5 |
| M10 | One owner per CSS rule and one design-system mechanism | M5 |
| M11 | CI, hooks and gates are faster and registered once | M5 |
| M12 | Policy tests check effects, in their own tier | M3, M5 |
| M13 | The ask feature and its evals: code graders, intervals, wider corpus, safer output | M8 |
| M14 | API and supply-chain hardening | M8 |
| M15 | Performance behaviour: measured spikes adopted or closed | M8, M10 |
| M16 | Dependencies are current | M9 to M15 |
| M17 | Rules enforced, docs final, evidence compared, final pull request open | M6, M16 |

M1, M2, M3 and M6 can run in parallel. After M5, M7 and M9 to M12 can run in parallel. M13, M14 and M15 can run in parallel after M8.

## Execution queue

M0 through M6 have landed on the integration branch. Check their acceptance boxes against the evidence before final sign-off. M7 is in progress. Start each batch from the verified integration tip. The integrator checks the diff, review, CI and Argos before merging. After a squash, compare the resulting tree with the reviewed tree before releasing the checkout.

### Documentation in every refactor pull request

Include a `docs(refactor)` update in the same pull request as the change. Update the queue row, the acceptance checks it satisfies and the next verification. Keep affected guides, decisions, diagrams and screenshots in sync. In the pull request checklist, link the changed documents and identify any evidence still missing. Reviewers check these links and the documented behaviour before merge.

### Pending work

Resolve outstanding work in order. Each repair has its own pull request. Preserve the current page and navigation contracts outside the cases described here.

| ID | State and owner | Next check | Acceptance |
| --- | --- | --- | --- |
| Q0 | Implemented, CI maintainer | Run `scripts/__tests__/ci-full-run.test.ts` under coverage. The child can time out before it writes a PID file. | The parent observes one live child without waiting for a file. The stage reports a timeout and the same PID exits. The production deadline stays unchanged. |
| Q1 | Implemented, browser test maintainer | Run `tests/e2e/contracts/streamed-settle.spec.ts` with the M9 browser checks. Run the [Linux checks](../07-workflows.md) on both WebKit component profiles. Check each site map width independently. The footer counter must observe the hero before scrolling at desktop scale, even from the mobile project. Release the early swaps, then register the last swap. | Navigation waits for the last swap. If it never runs, the test confirms that the early heading is visible and the stream assertion reports one pending boundary. |
| Q2 | Open, runtime maintainer | In `lib/errors/chunk-load-recovery.client.ts`, reproduce a contact script load failure while offline. | The loaded document survives and the reload timestamp is untouched. After reconnection a fresh failure can reload once per ten minutes. Verify storage and reload calls in Vitest and the visible page in all four browser profiles. |
| M7 | In progress, test maintainer | Resume P1 below after Q1 and Q2. | Meet every M7 criterion before starting M8. |

For each repair, reproduce the failure on the integration tip and keep the failing case as a regression test. Run `pnpm ci:full --linux` for browser changes. Revert the individual squash to roll back a repair. After M7, follow the milestone map in numerical order and check dependencies before starting each row. The owner decides on paid runs and publication.

## M0. Baseline and decisions

Branch `refactor/whole-codebase-baseline`.

Outcome: every later milestone can compare itself with a measured base, and the decisions of this series are records in the repo.

- [x] The ADR template and records 0001 to 0008 exist and pass `pnpm check:no-dashes` and `pnpm check:doc-drift`.
- [ ] The baseline capture and compare scripts exist, and comparing the base with itself is empty.
- [ ] Each item of the no-behaviour-change checklist has a captured artifact or a recorded number on the base commit.
- [ ] The commit classifier exists and separates move commits from the rest.
- [ ] Gate margins are measured on a fresh build: route JS, global chunks, critical bytes per route, flight payload for `/` and `/pt`, and both Lighthouse profiles.
- [ ] Unit timings per Vitest project, `pnpm ci:full` duration and CI job timings are recorded.
- [ ] One `pnpm ask:eval` run on the base is recorded.
- [ ] One full Stryker run ends with a score per module and its duration per mutated folder, or the exact reason and the partial data if it cannot.
- [ ] Test-body overlap between the unit and browser tiers is measured for shell, contact and footer.

## M1. The open queue

Branch `refactor/whole-codebase-queue`.

Outcome: three finished pieces of work stop waiting.

- [ ] Design-system component screenshots run in CI on Linux. The four Linux images nobody opened (badge, cmd-line, copybutton, kbd-key) are opened and judged.
- [ ] `__tests__/playwright-visual-projects.test.ts` stays under its 45 second per-file budget at normal load, or is made cheaper.
- [ ] A lab INP spec holds p98 under 200 ms per control at 4x CPU for the shell, the section menu, the MOTION toggle, the contact fields and the mixer knob. Its negative control, a 300 ms busy loop in `toggleMotion`, fails.
- [ ] The footer section counts are verified independently at each viewport.
- [ ] Quality bar and no-behaviour-change checklist pass.

## M2. Mutation that finishes

Branch `refactor/whole-codebase-mutation`.

Outcome: the weekly run ends with a score, and a pull request job judges the logic files a pull request changes. Q3 of 0007 becomes runnable.

- [ ] On CI, touching a covered `lib/` file and weakening its test fails the job and lists the survivors. Restoring the test passes. The timing is recorded.
- [ ] A dispatched weekly run finishes with a score inside its limit.
- [ ] A guard fails the workflow when a run ends without a score, and fails on a seeded early exit.
- [ ] The weekly mutate set excludes logging-only and constant-only modules, with the reason per exclusion in a decision record.
- [ ] Quality bar and no-behaviour-change checklist pass.

## M3. Guard rails

Branch `refactor/whole-codebase-guardrails`.

Outcome: every gate is registered with a seeded violation, tests run in three tiers, and the counts that later milestones bring to zero are committed.

- [x] The gate manifest exists with the same steps, order and exit codes as before, and removing a row fails the lock.
- [x] The three Vitest projects exist, the `.dom.test.ts` renames are done, and the Vitest test count is equal.
- [x] Shared fakes, the fake Redis with its contract test, and the ask test builders exist in `tests/support`.
- [x] The boundary report and its committed count exist.
- [ ] Deep relative imports use the alias, and per-route JS is identical.
- [x] Prose comments are removed and the comment gate is on, red on a seeded comment.
- [x] The zero-hit Biome rules are at error, and the starting counts for literals, limits and promises are committed.
- [ ] Each new rule and gate fails on its seeded violation.

## M4. Pilot move

Branch `refactor/whole-codebase-pilot`. Serial.

Outcome: `lib/` is a grouped kernel and contact is one folder. The pilot checkpoint of 0001 is passed.

- [ ] `refactor(lib)` groups the shared kernel by purpose. The classifier says move.
- [ ] `refactor(contact)` moves the contact feature into one folder. The classifier says move.
- [ ] Every path list that names a moved file is updated in the same commit.
- [ ] Gate scan counts are not lower, and the boundary count fell.
- [ ] The stop conditions of 0001 are clear.

## M5. All domains moved

Branch `refactor/whole-codebase-folders`. Serial.

Outcome: the tree of 0001 exists.

- [ ] The domains move in order: links, ask with `evals/ask`, measured, errors, motion, chrome, home, reading.
- [ ] The composition root and shared components move.
- [ ] Every client file ends in `.client.ts(x)`.
- [ ] Stylesheets sit beside their feature, and the compiled CSS is byte-equal.
- [ ] Browser specs are grouped into `journeys`, `layout` and `contracts`, and the per-project totals are equal.
- [ ] Tests sit beside the feature they describe, and the test count is equal.
- [ ] Every commit is classified as move. The paid-eval trigger closure lists the same files under new paths. `pnpm ci:full --linux` passes.

## M6. Decision records

Branch `refactor/whole-codebase-decisions`.

Outcome: an answer to "was this rejected?" comes from an index of at most 60 KB and one record (0004).

- [ ] Every dated bullet of the old log is present, unedited, in a monthly file.
- [ ] The index lists every entry and carries a locked and rejected list, at most 60 KB.
- [ ] The standing decisions are ADRs with the template headings.
- [ ] `pnpm check:decisions-index` passes and fails on a seeded missing entry.

## M7. Behavioural unit suite

Branch `refactor/whole-codebase-unit`.

Outcome: tests fail for useful reasons and survive refactors. This comes before M8 so M8 has a net.

- [ ] Mocks of owned modules are at most 300 calls, files that mock `ai` at most 5, hand-rolled fakes 0.
- [ ] Files importing `fireEvent` are the IME files only.
- [ ] Structure-coupled queries are only where no accessible query exists, and the count is committed.
- [ ] Real waits in Vitest are 0.
- [ ] Test titles are the same set where files were split. One seeded break per component folder fails a migrated test.
- [ ] Mutation score per module is at least the M0 score.
- [ ] Quality bar and no-behaviour-change checklist pass.

### M7 work order

Run `pnpm check:unit-counts` to measure the checkout. Compare the result with [the committed ceilings](../../scripts/gates/ratchet.json) using `pnpm check:ratchet`. Lower each ceiling with the batch that reduces it.

| Part | Scope and next proof |
| --- | --- |
| P0 | Shared test helpers and counters are integrated. Exercise the shared Redis fake against the real Redis contract when adding a command. |
| P1 | Finish Ask server tests for aborts, timeouts, preflight, settlement and logging. Drive the real SDK and assert the reservation balance after each outcome. |
| P2, P3 | Finish platform and security tests with shared storage and request helpers. Verify expiry, error handling and redaction. Keep shared factory checks while consumers still mock budget or rate limits. |
| P4 | Exercise contact submission, deduplication and outbox retries with the shared fake. Assert delivery count and persisted state. |
| P5 | Inject the clock into evaluation retries. Exercise backoff and exhaustion without sleeping or calling a paid provider. |
| P6, P7, P8, P9 | Cover Ask UI, chrome and motion, home, then links, reading and design-system examples. Use shared browser fakes and role queries. Drive real user interactions and explain any remaining structural query. |
| P10 | Check stream parsing across byte splits, cost and budget arithmetic, redaction and Unicode folding. Pin the seed and retain a failing counterexample for each deliberately broken invariant in a scratch checkout. |
| PY | After P1 through P9, remove module resets in isolation. Diagnose each failure before changing production state handling. Report the remaining file count and keep it from growing. |
| PZ | After PY and P10, compare test titles and mutation scores to the baseline. Update the test rules in `STANDARDS.md` and `ARCHITECTURE.md`. Run `pnpm ci:full --linux` and record missing evidence separately. |

## M8. Clean production code

Branch `refactor/whole-codebase-code`.

Outcome: the code a master engineer would sign.

- [ ] The function-limit, magic-number and promise counts are zero in each owned path.
- [ ] The dead-code gate reports nothing.
- [ ] `createAskStream` is three units and the ask wire transcript is byte-equal.
- [ ] `app/api/error-digest/route.ts` is a thin adapter.
- [ ] No test body changed except mock wiring.
- [ ] Q3 holds for every touched logic file.

## M9. Browser suite

Branch `refactor/whole-codebase-browser`.

Outcome: the same properties with less runner time and no known flake.

- [ ] `waitForTimeout` and ad hoc waits in Playwright are 0.
- [ ] Visual and accessibility specs run in their own projects.
- [ ] Browser executions per run are reported after the engine-risk retag, and may not grow. Summed e2e runner time is at most 3,600 s. Shard imbalance is at most 1.15.
- [ ] Overlap ledgers exist for the three overlap areas and for the `@cross-browser` retag.
- [ ] Each rewritten geometry assertion is shown failing once.
- [ ] The five flaky and local-only tests are each reproduced, explained and fixed, or their cause is recorded.
- [ ] Every touched spec passes 20 repeats on Chromium and Linux WebKit. `pnpm ci:full --linux` passes.

## M10. CSS and design system

Branch `refactor/whole-codebase-styles`.

Outcome: one owner per rule, one mechanism per component.

- [ ] Double-declared selectors are 0 and legacy role-colour spellings are 0.
- [ ] Every design-system component uses one styling mechanism, and every component has a production consumer or a recorded docs-only status.
- [ ] Each CSS gate fails on its fixture.
- [ ] Each user-visible change follows the protocol of 0008.
- [ ] Critical bytes and flight payload are inside budget.

## M11. CI, hooks and gates

Branch `refactor/whole-codebase-ci`.

Outcome: the pull request critical path and the local hooks meet their targets, and each gate exists once.

- [ ] The static chain is at most 12 s, pre-commit at most 5 s and pre-push at most 90 s on a one-file change.
- [ ] The pull request critical path median is at most 15 minutes over five runs.
- [ ] No gate id left the manifest without a record and a red fixture on its replacement.
- [ ] The four slow `ci-full` test files run under 20 s together.

## M12. Policy tests

Branch `refactor/whole-codebase-policy`.

Outcome: repo invariants are held by effects and by generation, outside the fast loop.

- [ ] The ledger of repo-reading tests is complete.
- [ ] Every removed test has a replacement shown failing on that test's own failure cases.
- [ ] No unit file of 20 s or more remains in the fast loop.
- [ ] A route method policy test holds the exported methods of every API route.

## M13. Ask and evals

Branch `refactor/whole-codebase-ask`.

Outcome: countable properties are graded by code, the gate reports an interval, and the output guard and the logs say more.

- [ ] The code graders fail on seeded bad answers.
- [ ] The eval gates pass on a paid run, with every flipped item explained.
- [ ] Each user-visible change follows the protocol of 0008.
- [ ] Q3 holds for the ask server segment.

## M14. Hardening

Branch `refactor/whole-codebase-security`.

Outcome: the API boundary and the dependency supply meet the named ASVS items.

- [ ] Each control has a test that failed first.
- [ ] Header and API differences are exactly the listed ones.
- [ ] `pnpm install --frozen-lockfile` passes with the new settings.

## M15. Performance behaviour

Branch `refactor/whole-codebase-perf`.

Outcome: each performance spike is adopted with numbers or closed with numbers.

- [ ] Before and after numbers are in each commit body.
- [ ] Every budget is inside its cap.
- [ ] Each user-visible change follows the protocol of 0008.

## M16. Upgrades

Branch `refactor/whole-codebase-upgrades`. Serial.

Outcome: dependencies are current, each step attributable.

- [ ] One upgrade per commit, with every gate and the no-behaviour-change checklist after each.
- [ ] The framework floor and total move together when the floor moves.
- [ ] The real-SDK canary set and one paid eval pass after the `ai` step.

## M17. Enforce and close

Branch `refactor/whole-codebase-close`. Serial.

Outcome: the rules are Biome errors, the docs describe the new repo, and the final pull request is open with its evidence.

- [ ] The boundary rules are Biome rules at error with the count at zero.
- [ ] The function limits are at error with no suppression.
- [ ] `AGENTS.md`, `STANDARDS.md`, `ARCHITECTURE.md`, the merged docs and the lessons file describe the new repo.
- [ ] Remove temporary snapshots. Keep the plan, acceptance evidence links and any open items in the final pull request. `pnpm changelog:sync` has run.
- [ ] The final no-behaviour-change compare, the mutation compare, `pnpm ask:eval` and `pnpm ci:full --linux` have output attached.
- [ ] Every target below is met, or the miss is explained.
- [ ] A review against `REVIEW.md` has zero open blocking findings.

## Targets

M0 replaces each start value with a measurement on the base commit.

| Measure | Start | Target |
| --- | --- | --- |
| Vitest fast loop wall time (node plus dom) | 342 s for node alone under contention | at most 120 s |
| Unit files of 20 s or more in the fast loop | 19 | 0 (all in `policy`) |
| `vi.mock` calls on owned modules | 827 calls in 196 files | at most 300 calls |
| Files that mock the whole `ai` module | about 30 | at most 5 |
| Hand-rolled observer and worker fakes | 17 | 0 |
| Files importing `fireEvent` | 27 | IME files only |
| Real waits in Vitest | 4 files | 0 |
| `waitForTimeout` and ad hoc waits in Playwright | 18, plus 49 `setTimeout` waits | 0 |
| Summed e2e runner time per run | about 5,300 s | at most 3,600 s |
| Shard imbalance (slow to fast) | 1.5 | at most 1.15 |
| Pull request critical path, median | 22.5 min | at most 15 min |
| Static gate chain | 26.6 s | at most 12 s |
| Pre-commit hook | about 14 s | at most 5 s |
| Double-declared CSS selectors | 6 | 0 |
| Legacy role-colour spellings | 14 | 0 |
| Styling mechanisms inside the design system | 2 | 1 |
| Homes of ask feature code | 8 | 3 (`features/ask`, `evals/ask`, `content/ask-*`) |
| Functions over cognitive complexity 15 | 62 | 0 |
| Functions with more than 4 parameters | 10 | 0 |
| Functions over 50 lines | 82 | 0 over the limit set in 0006 |
| Unnamed numeric literals | 269 | 0 |
| Promises with no visible outcome | 11 `void` calls, 10 swallowing catches | 0 |
| Unused files and exports | not measured | 0, held by a gate |
| Prose comments in source | about 39 lines in 10 files, plus root configs | 0, held by a gate |
| Deep relative imports | 116 | 0, held by a rule |
| Decision log to read | 1.6 MB, one file | index at most 60 KB plus one record |
| `AGENTS.md` | 169 lines, 19 KB | at most 150 lines, 10 KB |
| Hand-written docs files | 26 | at most 15 |
| Mutation score, touched logic | not measured | at least the base score and at least 80 |

## Owner actions

These need the owner because they spend money, need a console or a judgement only the owner has, or sit outside the repository.

- [ ] Merge the final pull request into `main` in the browser, by squash with the Argos check approved, or choose a merge commit to keep the milestone history on `main`.
- [ ] Approve about four paid `pnpm ask:eval` runs (base, after the ask split, after the graders, after the `ai` upgrade) and the `ai-eval` label on the pull request.
- [ ] Decide whether to ship merged milestones to `main` early if the revisit trigger of 0008 fires.
- [ ] Console and credential actions: an AI Gateway budget on the key that serves `/api/ask`; a firewall rule in front of `/api/ask` if wanted; a read-only Redis credential for the log sample; confirmation that each `*_BUILD` secret is minimum scope; one run of `pnpm vitals:report`; the Argos approval.
- [ ] Label the new gold-set negatives for the ask calibration.

## Deferred, with the exact reason

Only work that this series cannot contain.

| Item | What ships now | Why the rest cannot ship |
| --- | --- | --- |
| Enforcing a hash-based `script-src` | the policy as Report-Only | enforcement needs at least 7 days of production reports |
| HSTS `preload` | nothing | it needs the owner's inventory of every subdomain and a submission outside the repo |
| Attestation of the shipped build | the current job, unchanged | the owner must create a deploy token and turn off the Git integration build, and verification exists only after a production deploy |
| Slim CI on pushes to `main`, and the merge queue | the `merge_group` trigger | both need a repository ruleset that only an admin can set |
| Production cache hit rate | the log field | the data exists only in production logs |
| Delivery of traces to Langfuse | spans proven against an in-memory exporter | delivery can be seen only after a deploy with the owner's keys |
| Removing `cacheComponents` and `partialPrefetching` from the config | the measurement | the options disappear only with Next 17, which is not released |
