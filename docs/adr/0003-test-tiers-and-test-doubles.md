# 0003. Tests are tiered by what they touch, and doubles sit only at the system edge

Date: 2026-12-15
Status: Superseded in part by 0026 (Playwright projects and retries) and 0030 (the ledger entry for a removed test)

## Context

The unit suite holds about 6,500 Vitest tests. Browser tests run about 7,100 executions per CI run, and browser stages take most of the time of `pnpm ci:full`. `DOM_TS_TESTS` in `vitest.config.ts` is a hand list of 40 `.ts` files that need jsdom. Seventeen of the twenty slowest unit files are script, CI or repo-reading tests, up to 73 seconds each.

The suite mocks owned modules heavily. About 200 files call `vi.mock` on an `@/` path, and fifteen files define their own `IntersectionObserver` fake. Many assertions read `querySelector`, test ids or class names. A refactor that changes no behaviour then breaks tests, and a defect that changes behaviour can pass them.

MSW stays rejected (DECISIONS 2026-11-15): every network edge is already a replaced module.

Sources: Beck (Test Desiderata, Canon TDD), Fowler (On the Diverse and Fantastical Shapes of Testing, Test Pyramid, Test Coverage, Eradicating Non-Determinism), Vocke (Practical Test Pyramid), Feathers (unit testing rules), Martin (When to Mock, Test Contra-variance), Khorikov (managed and unmanaged dependencies), Meszaros (xUnit Test Patterns: Fragile Test, Mystery Guest, Humble Object), Dodds (Colocation, AHA Testing, Common Mistakes), Testing Library guiding principles, Google Software Engineering at Google chapters 11, 12, 13 and 20, Google Testing Blog (flaky tests), Luo et al. (FSE 2014), Inozemtseva and Holmes (ICSE 2014), Just et al. (FSE 2014), Thoughtworks Technology Radar Vol 35 (mutation testing), Böckeler (Maintainability sensors), Ford, Parsons and Kua (fitness functions), Anthropic (Demystifying evals), Husain (Evals FAQ).

## Decision

**Tiers.** A tier is defined by what a test touches, and a tier is a runner project. No hand list names files.

- `unit-node`: process-local, no I/O, no DOM.
- `unit-dom`: jsdom. Files are `*.test.tsx` and `*.dom.test.ts`.
- `policy`: tests that read the file system, git or a subprocess, such as `__tests__/meta`, `__tests__/ci` and the subprocess tests in `scripts/__tests__`. They run outside the fast loop.
- Playwright `page`, `visual` and `a11y` projects. A browser test belongs to the lowest tier that can fail for the real reason. When a browser test finds a defect that no lower test caught, a lower test is added.

The fast loop (`unit-node` plus `unit-dom`) targets 120 seconds on a laptop.

**No shape quota.** Tests are judged by the Test Desiderata: behavioural, structure-insensitive, deterministic, fast, specific. Two cost ratchets replace a ratio: browser executions per run and summed e2e runner time may not grow without a decision record.

**Doubles.**

- Tests are sociable by default. Owned modules run for real.
- A double stands only at the system edge: the model provider, Resend, Upstash Redis, time, randomness and browser APIs that jsdom lacks. A `vi.mock('@/...')` of an owned module is a review finding.
- Prefer one fake with a contract test over many mocks. The fake Redis runs the same cases against real Redis 7 in the existing `contact-redis` job, and carries a fault switch for fail-open and fail-closed paths.
- Each browser API has one shared fake in `tests/support/`. A test does not define its own.
- Ask tests use the real `streamText` with `MockLanguageModelV4` builders and shared golden wire frames. `vi.mock('ai')` stays only where the SDK cannot produce the condition, with the reason in the test name.
- Assert state: the response, the DOM or the stored record. Assert a call only when the call is the outcome (mail sent, record written). Never assert calls on a stub that feeds data in.

**Queries and input.** Role and name first, test id last. Input goes through `user-event`, except IME composition. A class or data selector stays only for a property no accessible query exposes, and the count of those may only fall.

**Structure.** A pure refactor does not edit a test body. Tests sit beside the feature (see 0001) and are named for behaviour. A `setup()` factory hides irrelevant data, and the relevant data and the assertion stay inline. Trivial code gets no test file.

**Time and flakiness.** No real waits in Vitest and no `waitForTimeout` or bare sleeps in Playwright. Vitest runs with zero retries. Playwright retries once in CI for the trace, and a pass on retry still fails the run. A flaky test is read, owned and fixed before it is removed. A new or rewritten test passes 20 repeats first.

**Layout and CSS.** jsdom computes no layout, so geometry is asserted in a browser. A geometry assertion states a relation or a token bound with a 1 px tolerance, never a pasted pixel value. Pixel baselines come from one pinned environment.

**Coverage and mutation.** Coverage is a floor that finds untested code, and the thresholds (80, 70, 80, 80) do not move. The mutation score is the quality signal for logic modules and proves a test refactor did not hollow the suite.

**Policy tests.** A policy test is kept only when it checks an effect no tool already checks. It parses the structure or runs the effect. It never greps prose or counts files. A property that a Biome rule, a schema or a generator `--check` can hold moves there.

**Evals are not tests.** Deterministic checks gate every commit. Model-graded evals are statistical, tiered by cost and gated on a threshold with an interval. A test never asserts generated text.

**Red first.** Every gate carries a seeded violation that makes it fail. A claim of the form "held by X" stands only after the property was broken and X failed.

## Alternatives

- A pyramid with a fixed ratio, or a trophy with a thick integration band. Rejected as a quota: without a property check a ratio rewards counting. The result is trophy-like in practice, a thick sociable tier in Vitest, a thin journey tier and a browser-truth tier for geometry and engine risk.
- Delete every source-reading test. Rejected: some guard a real effect. Each goes through three questions: does a tool already catch it, does a behaviour-preserving refactor break it, would its silent failure harm a user, an attacker surface or CI. A test is removed only when a named replacement fails on that test's own failure cases.
- Vitest browser mode for component tests. Rejected as a default: it adds a runner tier and about double the time. A bounded spike ports three shim-dependent files and adopts browser mode only if all three run under 60 seconds on Chromium and WebKit, show zero failures in 20 repeats and keep the mutation dry run green.
- MSW. Rejected on 2026-11-15 and still rejected.

The strongest objection to no ratio: browser tests can grow unchecked. The two cost ratchets answer it.

## Consequences

- Tests move into three Vitest projects and into feature folders. The test count per project is recorded before and after each move, and the sum stays equal.
- Mocks of owned modules fall from about 830 calls to at most 300. Files that replace the whole `ai` module fall from about 30 to at most 5. Hand-rolled observer and worker fakes fall from 17 to 0.
- Tests that need real Redis behaviour stay in the Redis project.
- Browser specs split into `journeys`, `layout` and `contracts`. `contracts` runs on `chromium` only. A spec that asserts layout, focus, motion, a dialog or streaming `fetch` keeps the `@cross-browser` tag.
- A test removed for overlap is named in a ledger with its lower-tier replacement.

## Enforced by

- Existing: `expect.requireAssertions` and `unstubEnvs` in `vitest.config.ts`, `pnpm check:test-integrity` (focused tests, empty bodies, skips without a reason), `__tests__/meta/vitest-projects.test.ts`, `__tests__/meta/dom-ts-tests.test.ts`, `__tests__/meta/test-placement.test.ts`, `pnpm check:mutation-dry-run`, and the coverage thresholds.
- `__tests__/meta/vitest-projects.test.ts` holds the three Vitest projects. `__tests__/support/fake-redis.redis.test.ts` runs the fake Redis contract in the `contact-redis` job.
- `biome.json` refuses a `fireEvent` import in tests, and `pnpm check:ratchet` holds the counts of owned mocks, own fakes, structure-coupled queries and real waits.
- `__tests__/meta/e2e-waits.test.ts` holds `waitForTimeout` to its listed files, and `__tests__/ci/playwright-flaky-policy.test.ts` fails a CI run that passes only on a retry.
- `__tests__/meta/policy-test-ledger.test.ts` holds the policy ledger.
- No tool holds the shared fakes, a single retry, the `page`, `visual` and `a11y` project split, a repeat run for changed specs, or every file that reads the repo being in the `policy` project.

## Reversibility

Each tier and rule is a configuration entry. The doubles policy is a review rule until M7 turns its counts into committed numbers. The decision is wrong if the mutation score of `lib` and `app/api` logic falls after browser tests are removed or retagged: the removed tests return. A removed test whose replacement passes a case the old test failed also returns.
