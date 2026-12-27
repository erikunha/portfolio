---
paths:
  - "**/*.test.*"
  - "**/*.spec.*"
  - "**/*.e2e.ts"
  - "__tests__/**"
  - "tests/**"
---
# Tests

**Rule.** Tests assert behavior, not source.
Render the component and inspect the DOM, call the handler and inspect the response, trigger the side effect and assert it happened.
Reading application source with `readFileSync` to make a structural assertion is banned, except with a `// behavioral-test-allow: <reason>` tag where the file itself is the artifact under test (a config or manifest read, a built CSS asset whose effect jsdom cannot evaluate).
Every API route, kill switch and interactive client component has a behavioral test.
Before removing a test assertion, read `docs/adr/0030-test-removal-rule.md`. A removal outside its rule needs a named behavioral replacement.
A test of a change asserts the new state (the new item, value, layout or behaviour), never that the previous state is gone. Absence is asserted only when absence is the required behaviour (no secret in a response, no JobPosting in the JSON-LD, a gate refusing bad input).
A claim of the form "held by X" is honest only after you break the property and watch X fail.

**Queries and input.** Find elements by role, label or text first; use a class or data selector only for a property no accessible query exposes.
Use `user-event` for keyboard and pointer input. For composition, assert the text the user sees after input settles.
Assert with the `jest-dom` matchers, registered by `tests/mocks/rtl-setup.ts` for the `unit-dom` project (jsdom: every `*.test.tsx` and `*.dom.test.ts`); the repo policy tests (`__tests__/meta`, `__tests__/ci`, `scripts/__tests__`) run in `policy`, and every other test runs in `unit-node`, except `*.redis.test.ts`, which `pnpm test:redis` runs in the `contact-redis` job.
Tests that read the file system are triaged in the static test triage section of `docs/policy-test-ledger.md`.

**Mocks and browsers.** Mock the external service. Exercise the real limiter, deduplication, spending and persistence logic against the shared Redis fake. Use `spyOnLog()` to inspect or silence log output.
A browser API that jsdom lacks (`IntersectionObserver`, `ResizeObserver`, `matchMedia`, `Worker`), `fetch` and Redis each have one shared fake in `tests/support/`, and ask tests build their mock model with `features/ask/testing/ask-model.ts`.
Use `GOLDEN_FRAMES` from `features/ask/testing/golden-frames.ts` to compare the route response body with the bytes the shell and evaluation runner consume. Keep partial chunks separate when testing interrupted streams.
Call `recover()` before `flushall()` so an injected failure cannot block cleanup. Clear recorded calls after seeding. Exercise each new Redis command through `tests/support/redis-contract.ts` against both implementations.
Look up controls by role and accessible name, then by visible text. Use structural selectors for markup or styling that has no accessible equivalent. Keep the remaining counts by folder in `__tests__/meta/unit-query-folders.json`.

Control asynchronous work with a deferred promise or fake clock. Use fixed frames for stream decoding and vary byte boundaries independently of the expected output.
A fake clock does not wait for work outside the test thread. `tests/mocks/on-thread-digest-setup.ts` makes `crypto.subtle.digest` settle on it in `unit-node`. Await other such work (`fs/promises`, zlib, DNS, other `crypto.subtle` methods, a lazy `import()`) before the clock moves.
A browser test sets its viewport from `tests/e2e/_helpers/geometry.ts`, never from a number, and takes `test` from `tests/e2e/_helpers/test.ts` (it contains the WebKit navigation stall and stubs `**/api/vitals`). A browser test that launches its own browser hands it to `guardBrowser`. A CSS or layout property jsdom cannot compute is asserted in a `*.e2e.ts` file on the computed style.
