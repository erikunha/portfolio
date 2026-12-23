# Whole-codebase refactor

The progress list for the milestone series that restructures tests, folders, CSS, gates, the ask feature, CI and docs. Commit each reviewed milestone directly to `refactor/whole-codebase-final`. The owner reviews and merges the final pull request into `main` in M17. Keep this plan with the product so a fresh checkout includes the acceptance criteria.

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
| [0024](../adr/0024-refactor-delivery.md) | Direct commits and one final pull request |

## How a milestone is accepted

Review each batch against its milestone criteria. At M17, run the combined checks below, fix failures and link the results and milestone commits in the single pull request to `main`.

- [x] The combined branch passes `pnpm typecheck`, `pnpm test --run` and `pnpm build`.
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

The work of M0 through M16 is on `refactor/whole-codebase-final`, and M17 is in progress. A box that stays open is not proven yet. Recheck affected results after each fix. Keep the hooks active. Track remaining cross-suite checks under M17.

### Documentation in every refactor batch

Include a `docs(refactor)` update in the same commit as the change. Update the queue row, the acceptance checks it satisfies and the next verification. Keep affected guides, decisions, diagrams and screenshots in sync. In the pull request checklist, link the changed documents and identify any evidence still missing. Reviewers check these links and the documented behaviour before merge.

### Repair queue

The repair queue is closed. All functional browser jobs and unit shards of pull request #562 passed at `e1799fd5`. The visual job for `chromium` failed on that commit, and `4609a1d5` updates its component captures.

| ID | Repair | Evidence |
| --- | --- | --- |
| Q0 | The timeout test observes the child in the parent registry, not through a PID file. The production deadline is unchanged. | #559, and the unit shards |
| Q1 | `gotoSettled` waits for the last streamed boundary, and the Linux footer checks wait for the layout they measure. | #560: 20 repeats on Chromium and on Linux WebKit |
| Q2 | A failed chunk load recovers without a second reload of the same error. | `offline-chunk-recovery.spec.ts` in the functional browser jobs, and `lib/errors` in the unit shards |
| M7 | The behavioural unit suite is in. Its quality bar and checklist box stays open under M7. | The ticked M7 boxes, and the safe-zone spec in the functional browser jobs |

For each later repair, reproduce the failure and keep the failing case as a regression test. Run the M9 repetitions for changed browser specs. Revert the individual commit to roll back a repair. The owner decides on paid runs and publication.

## M0. Baseline and decisions

Outcome: every later milestone can compare itself with a measured base, and the decisions of this series are records in the repo.

- [x] The ADR template and records 0001 to 0008 exist and pass `pnpm check:no-dashes` and `pnpm check:doc-drift`.
- [x] The baseline capture and compare scripts exist, and comparing the base with itself is empty.
- [ ] Each item of the no-behaviour-change checklist has a captured artifact or a recorded number on the base commit.
- [x] The commit classifier exists and separates move commits from the rest.
- [ ] Gate margins are measured on a fresh build: route JS, global chunks, critical bytes per route, flight payload for `/` and `/pt`, and both Lighthouse profiles.
- [ ] Unit timings per Vitest project, `pnpm ci:full` duration and CI job timings are recorded.
- [ ] One `pnpm ask:eval` run on the base is recorded.
- [ ] One full Stryker run ends with a score per module and its duration per mutated folder, or the exact reason and the partial data if it cannot.
- [x] Test-body overlap between the unit and browser tiers is measured for shell, contact and footer.

## M1. The open queue

Outcome: three finished pieces of work stop waiting.

- [x] Design-system component screenshots run in CI on Linux. The four Linux images nobody opened (badge, cmd-line, copybutton, kbd-key) are opened and judged.
- [x] `__tests__/meta/playwright-visual-projects.test.ts` stays under its 45 second per-file budget at normal load, or is made cheaper.
- [x] A lab INP spec holds p98 under 200 ms per control at 4x CPU for the shell, the section menu, the MOTION toggle, the contact fields and the mixer knob. Its negative control, a 300 ms busy loop in `toggleMotion`, fails.
- [x] The footer section counts are verified independently at each viewport.
- [ ] Quality bar and no-behaviour-change checklist pass.

## M2. Mutation that finishes

Outcome: the weekly run ends with a score, and a pull request job judges the logic files a pull request changes. Q3 of 0007 becomes runnable.

- [ ] On CI, touching a covered `lib/` file and weakening its test fails the job and lists the survivors. Restoring the test passes. The timing is recorded.
- [x] A dispatched weekly run finishes with a score inside its limit.
- [x] A guard fails the workflow when a run ends without a score, and fails on a seeded early exit.
- [x] The weekly mutate set excludes logging-only and constant-only modules, with the reason per exclusion in a decision record.
- [ ] Quality bar and no-behaviour-change checklist pass.

## M3. Guard rails

Outcome: every gate is registered with a seeded violation, tests run in three tiers, and the counts that later milestones bring to zero are committed.

- [x] The gate manifest exists with the same steps, order and exit codes as before, and removing a row fails the lock.
- [x] The three Vitest projects exist, the `.dom.test.ts` renames are done, and the Vitest test count is equal.
- [x] Shared fakes, the fake Redis with its contract test, and the ask test builders exist in `tests/support`.
- [x] The boundary report and its committed count exist.
- [ ] Deep relative imports use the alias, and per-route JS is identical.
- [x] Prose comments are removed and the comment gate is on, red on a seeded comment.
- [x] The zero-hit Biome rules are at error, and the starting counts for literals, limits and promises are committed.
- [x] Each new rule and gate fails on its seeded violation.

## M4. Pilot move

Run this milestone serially.

Outcome: `lib/` is a grouped kernel and contact is one folder. The pilot checkpoint of 0001 is passed.

- [ ] `refactor(lib)` groups the shared kernel by purpose. The classifier says move.
- [ ] `refactor(contact)` moves the contact feature into one folder. The classifier says move.
- [ ] Every path list that names a moved file is updated in the same commit.
- [ ] Gate scan counts are not lower, and the boundary count fell.
- [x] The stop conditions of 0001 are clear.

## M5. All domains moved

Run this milestone serially.

Outcome: the tree of 0001 exists.

- [ ] The domains move in order: links, ask with `evals/ask`, measured, errors, motion, chrome, home, reading.
- [x] The composition root and shared components move.
- [x] Every client file ends in `.client.ts(x)`.
- [x] Stylesheets sit beside their feature, and the compiled CSS is byte-equal. The compiled CSS files had the same md5 before and after the move (#553), and `e9b6232d` moved the last single-owner sheets with identical bytes. The partials left in `app/css` with several owners are [recorded](../decisions/2026-12.md#2026-12-22-5991).
- [x] Browser specs are grouped into `journeys`, `layout` and `contracts`, and the per-project totals are equal. `playwright test --list` gave 7199 tests in 199 files before and after (#554). CI runs 50146421200 and 50151257926, one on each side of the move, ran equal totals per project.
- [x] Tests sit beside the feature they describe, and the test count is equal.
- [ ] Every commit is classified as move. The paid-eval trigger closure lists the same files under new paths. `pnpm ci:full --linux` passes.

## M6. Decision records

Outcome: an answer to "was this rejected?" comes from an index of at most 60 KB and one record (0004).

- [x] Every dated bullet of the old log is present, unedited, in a monthly file.
- [ ] The index lists every entry and carries a locked and rejected list, at most 60 KB.
- [x] The standing decisions are ADRs with the template headings.
- [x] `pnpm check:decisions-index` passes and fails on a seeded missing entry.

## M7. Behavioural unit suite

Outcome: tests fail for useful reasons and survive refactors. This comes before M8 so M8 has a net.

- [x] Mocks of owned modules are at most 300 calls, files that mock `ai` at most 5, hand-rolled fakes 0.
- [x] Files importing `fireEvent` are the IME files only.
- [x] Structure-coupled queries are only where no accessible query exists, and the count is committed.
- [x] Vitest unit tests outside the repository policy suites have zero real waits.
- [x] Test titles are the same set where files were split. One seeded break per component folder fails a migrated test.
- [x] Mutation scores for the four changed modules meet the 80% floor and their respective pre-change scores.
- [ ] Quality bar and no-behaviour-change checklist pass.

### M7 work order

Run `pnpm check:unit-counts` to measure the checkout. Compare the result with [the committed ceilings](../../scripts/gates/ratchet.json) using `pnpm check:ratchet`. Lower each ceiling with the batch that reduces it.

| Part | Scope and next proof |
| --- | --- |
| P0 | Shared test helpers and counters are integrated. Exercise the shared Redis fake against the real Redis contract when adding a command. |
| P1 | The real SDK tests cover startup rejection, interrupted streams, timeouts and unavailable usage. Check both Redis balances for cached and partial answers, the deferred write order, localized errors and lock release before the first token. Check the gateway model, deadline and prompt cache marker at the HTTP boundary. Exercise log redaction before and during streaming. Keep SDK interception for the instructions contract and unresolved or rejected finish reasons. Check upstream cancellation on disconnect, unread rate-limited bodies, lock isolation when hashing fails, and retries after budget refusal. Verify preflight against stored limiter counters and the monthly spending cap. Check Haiku sampling and thinking options in the serialized Gateway request. Check single-answer settlement and duplicate lock release against shared Redis state. Wait for persistence before clearing balances between cases. Check privacy through preflight and inspect stream spans with an intercepted Gateway response. |
| P2, P3 | Exercise the digest and log routes against shared Redis state. Verify UTC day selection, pagination, redaction, expiry and repeated errors. Check that a pending deletion prevents a late write from restoring either the row or conversation index. Compare the Redis set lifecycle against the real server. Check the Lighthouse cache header against the 25-hour score lifetime. |
| P4 | Check submission, localized responses, delivery logs and denial against shared Redis state and a simulated Resend client. Verify pending messages at the retry deadline and on both sides of the 24-hour delivery window. Check retention, retry counts and recovery when a queued message cannot be read. Locate the channel links by role within the named region. Group form and timezone tests by interaction. Compare full titles with `pnpm exec vitest list --no-static-parse` so parameterized cases expand and helper calls stay out of the list. Use accessible controls for form submission, focus and slot proposals. Exercise hydration and clock visibility with the shared observer. |
| P5 | Await the evaluation directly. Inject a clock for transport, calibration and grading. Exercise both waits and exhaustion without a paid provider. Check the warning for missing Redis after the response callbacks finish. Verify startup errors, response decoding, cache costs and report isolation across invocations. Exercise streaming and grading through the real SDK with synthetic models. Verify serialized Redis writes, publication failures and error redaction with an offline Upstash client. |
| P6 | Exercise each stream partition as a separate case under the default timeout. Run the seven InteractiveShell suites together with [the shared setup](../../__tests__/helpers/InteractiveShell.setup.tsx). Check streaming, cancellation, errors, clipboard, history, localized hints and focus. Use named controls for interactions. Inspect markup for hidden animation frames, transcript line kinds, active receipt labels and row placement. Check receipt absence in the DOM so a hidden receipt also fails the test. Drive placeholder visibility through the shared intersection observer. Use the motion preference and media query for desktop, mobile and hydration. Advance the test clock through timeout and retry, then deliver the first answer late and check that only the second appears. |
| P7 | Install a fresh [Worker fake](../../tests/support/worker.ts) for each Matrix Rain scenario so messages and constructor failures stay local to the test. Run the navigation, language switch, drawer and menu trigger suites with [the shared setup](../../__tests__/helpers/SectionNavigation.setup.tsx). Exercise scrolling, motion preferences, focus and dismissal through browser events. Check the language links in server HTML before the pathname resolves. Keep structural queries for decorative canvases, wrapping points, CSS properties and hidden transition states. |
| P8 | Exercise home composition with real motion preferences, mixer controls and metrics backed by the shared Redis fake. Query named controls by role. Inspect markup directly for responsive wrappers, decorative output, CSS contracts and prerendered state. |
| P9 | Exercise links, reading and design-system examples through named controls and shared user input. Check markup directly for CSS utility conflicts, hidden content, native elements and reserved layout space. |
| P10 | Check stream parsing across byte splits, cost and budget arithmetic, redaction and Unicode folding. Run `pnpm exec vitest run .property.test.ts --retry=0` with 100 cases per property. The default seed is 4242. Set `FAST_CHECK_SEED` to replay another seed. Keep minimized failures as table cases. |
| PY | Keep a module reset when a test needs a fresh import, a new singleton or isolated module state. Run with shuffled test order before removing it. Check the exact schema field rejected by each content fixture so an import error cannot satisfy the test. |
| PZ | After PY and P10, compare test titles and mutation scores to the baseline. Update the test rules in `STANDARDS.md` and `ARCHITECTURE.md`. Record outstanding checks for the combined M17 run. |

## M8. Clean production code

Outcome: the code a master engineer would sign.

- [ ] The magic-number and parameter counts are zero. The remaining long functions (4) and deliberate `void` operators (4) are only in the shell and contact client files, and their ratchet ceilings only fall. `pnpm check:ratchet` holds the counts in [ratchet.json](../../scripts/gates/ratchet.json). One long function is in the shell and three are in the contact timezone files. The four `void` operators are in the shell. The box stays open because the long-function ceiling rose once, from 3 to 4, in `970c6014`, because a split cost bytes against the client cap.
- [x] The dead-code gate reports nothing.
- [x] `createAskStream` is three units and the ask wire transcript is byte-equal.
- [x] `app/api/error-digest/route.ts` is a thin adapter.
- [ ] No test body changed except mock wiring.
- [ ] Q3 holds for every touched logic file.

## M9. Browser suite

Outcome: the same properties with less runner time and no known flake.

- [x] `waitForTimeout` and ad hoc waits in Playwright are 0. The one exception is the tap and key cadence in `tests/inp/inp.spec.ts`, which is part of the measurement.
- [x] Visual specs run once on `chromium` and once on `chromium-mobile`, and axe specs once on `chromium`.
- [ ] Browser executions per run are reported after the engine-risk retag, and may not grow. Summed e2e runner time is at most 3,600 s. Shard imbalance is at most 1.15.
- [x] Overlap ledgers exist for the three overlap areas ([test overlap](../policy-test-ledger.md#test-overlap-ledger)) and for the `@cross-browser` retag ([cross-browser](../policy-test-ledger.md#cross-browser-ledger)).
- [ ] Each rewritten geometry assertion is shown failing once.
- [x] The five flaky and local-only tests are each reproduced, explained and fixed, or their cause is recorded.
- [x] Open `/#sec-contact` at each browser profile’s own viewport. Submit the empty form after hydration and verify that the error summary contains three links and has no outline. Reserve explicit widths for layout checks.
- [x] Measure the shell placeholder after streamed content and fonts settle. Confirm that the text is in the viewport and changes during sampling in both locales.
- [ ] Every touched spec passes 20 repeats on Chromium and Linux WebKit. Confirm the full browser matrix at M17.

### Header and page layout coverage

The shared header spec measures the first visible block before opening the drawer. It checks the ordered destinations against the navigation content on every route in the spec, including both home pages. The safe-zone spec compares the horizontal edges of the header controls, page container, visible content and footer. Reading views also check the position of each block and the aside.

## M10. CSS and design system

Outcome: one owner per rule, one mechanism per component.

- [x] Double-declared selectors are 0 and legacy role-colour spellings are 0.
- [x] Every design-system component uses one styling mechanism, and every component has a production consumer or a recorded docs-only status.
- [x] Each CSS gate fails on its fixture.
- [ ] Each user-visible change follows the protocol of 0008.
- [x] Critical bytes and flight payload are inside budget.

## M11. CI, hooks and gates

Outcome: the pull request critical path and the local hooks meet their targets, and each gate exists once.

- [ ] The static chain is at most 12 s, pre-commit at most 5 s and pre-push at most 90 s on a one-file change.
- [ ] The pull request critical path median is at most 15 minutes over five runs.
- [x] No gate id left the manifest without a record and a red fixture on its replacement.
- [ ] The four slow `ci-full` test files run under 20 s together.

## M12. Policy tests

Outcome: repo invariants are held by effects and by generation, outside the fast loop.

- [x] The ledger of repo-reading tests is complete.
- [ ] Every removed test has a replacement shown failing on that test's own failure cases.
- [ ] No unit file of 20 s or more remains in the fast loop.
- [x] A route method policy test holds the exported methods of every API route.

## M13. Ask and evals

Outcome: countable properties are graded by code, the gate reports an interval, and the output guard and the logs say more.

- [x] The code graders fail on seeded bad answers.
- [ ] The eval gates pass on a paid run, with every flipped item explained.
- [ ] Each user-visible change follows the protocol of 0008.
- [ ] Q3 holds for the ask server segment.

## M14. Hardening

Outcome: the API boundary and the dependency supply meet the named ASVS items.

- [ ] Each control has a test that failed first.
- [ ] Header and API differences are exactly the listed ones.
- [x] `pnpm install --frozen-lockfile` passes with the new settings.

## M15. Performance behaviour

Outcome: each performance spike is adopted with numbers or closed with numbers.

- [x] Before and after numbers are in each commit body.
- [x] Every budget is inside its cap.
- [x] Each user-visible change follows the protocol of 0008. The milestone made none: `a41de282` and `970c6014` move no visual baseline, and the [page transition was not adopted](../decisions/2026-12.md#2026-12-22-cb86).

## M16. Upgrades

Run this milestone serially.

Outcome: dependencies are current, each step attributable.

- [ ] One upgrade per commit, with every gate and the no-behaviour-change checklist after each.
- [x] The framework floor and total move together when the floor moves.
- [ ] The real-SDK canary set and one paid eval pass after the `ai` step.

## M17. Enforce and close

Run this milestone serially.

Outcome: the rules are Biome errors, the docs describe the new repo, and the final pull request is open with its evidence.

- [x] An import that breaks a boundary rule fails `pnpm check:ratchet`, with every count at zero. A Biome plugin reports the same import on commit.
- [ ] The function limits are at error with no suppression.
- [ ] `AGENTS.md`, `STANDARDS.md`, `ARCHITECTURE.md`, the merged docs and the lessons file describe the new repo.
- [ ] Before opening the PR, independently review the full diff against the current `origin/main`. Validate deployment configuration locally and run `pnpm ci:full --linux --base origin/main`. Fix failures and repeat on the final revision. Record hosted-only and paid checks separately.
- [x] Run `tests/e2e/contracts/design-system-toc-targets.spec.ts` without retries. Inspect malformed server HTML with JavaScript disabled so hydration cannot repair the fixture. Expect one report per repeated link. Keep JavaScript enabled for the unmodified pages.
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
| CI runs on `main` that pass on the first attempt, last 100 runs | 62 | at least 95 |

## Owner actions

These need the owner because they spend money, need a console or a judgement only the owner has, or sit outside the repository.

- [ ] Merge the final pull request into `main` in the browser, by squash with the Argos check approved, or choose a merge commit to keep the milestone history on `main`.
- [ ] Approve about four paid `pnpm ask:eval` runs (base, after the ask split, after the graders, after the `ai` upgrade) and the `ai-eval` label on the pull request.
- [ ] Decide whether to ship merged milestones to `main` early if the revisit trigger of 0008 fires.
- [ ] Console and credential actions: a firewall rule in front of `/api/ask` if wanted; a read-only Redis credential for the log sample; removal of the `UPSTASH_REDIS_REST_*_BUILD` repository secrets, which no workflow reads; one run of `pnpm vitals:report`; the Argos approval.
- [x] Label the new gold-set cases for the ask calibration: the owner confirmed the 15 cases marked `pendingRecalibration` on 2026-12-22. The mark goes when a judge run agrees with them.

## Deferred, with the exact reason

Only work that this series cannot contain.

| Item | What ships now | Why the rest cannot ship |
| --- | --- | --- |
| Enforcing a hash-based `script-src` | the policy as Report-Only | enforcement needs at least 7 days of production reports |
| HSTS `preload` | nothing | it needs the owner's inventory of every subdomain and a submission outside the repo |
| Attestation of the shipped build | the current job, unchanged | the owner must create a deploy token and turn off the Git integration build, and verification exists only after a production deploy |
| Slim CI on pushes to `main`, and the merge queue | nothing: there is no merge queue, and no workflow has a `merge_group` trigger | both need a repository ruleset that only an admin can set. A queue also needs every required check to report on `merge_group`: a trigger in `ci.yml` and `ai-eval.yml`, a `merge_group` entry in the event list of `ci-gate`, and base and head commits for the jobs that read them from `github.event.pull_request` |
| Production cache hit rate | the log field | the data exists only in production logs |
| Delivery of traces to Langfuse | spans proven against an in-memory exporter | delivery can be seen only after a deploy with the owner's keys |
| Removing `cacheComponents` and `partialPrefetching` from the config | the measurement | the options disappear only with Next 17, which is not released |
