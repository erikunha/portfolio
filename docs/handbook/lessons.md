# Lessons

Numbered rules learned from review findings and CI reds on this repository. Every contributor,
human or agent, reads the index by task before a change, then reads and follows the lessons in
each group that matches. Each rule names the check that proves it was followed. A new rule is appended when a finding or a red build reveals
a mistake that can repeat. Rules are never renumbered; a retired rule keeps its number and says
why it was retired. Add each new rule to the index and run
`pnpm exec vitest run __tests__/meta/ai-config.test.ts` to check that readers can find it.

The prompt for a manual or agent review that applies these rules to a diff is `docs/handbook/review-standard.md` (the claude-review bot uses `.github/claude-review-prompt.md`).

## Index by task

| When the change involves | Lessons |
| --- | --- |
| anything | 7, 15, 17, 44 |
| a push (also read the pre-push judgement list) | 3, 18, 20, 41, 57 |
| a commit, a pull request or a review | 1, 2, 11, 12, 16, 23, 52 |
| docs or decisions | 6, 10, 13, 24, 25, 91 |
| something a visitor can see | 4, 5, 39, 69, 70 |
| CSS, a component or UI behaviour | 8, 19, 21, 29, 37, 42, 49, 50, 68, 69, 76, 79, 80, 82, 84, 87, 95 |
| a browser test or a capture | 22, 26, 27, 28, 31, 32, 33, 34, 35, 36, 38, 40, 54, 56, 58, 59, 65, 67, 71, 75, 81, 83, 84, 86, 88, 89, 90, 97, 98 |
| a unit or policy test | 9, 47, 48, 55, 66, 72, 85, 93, 94, 96 |
| CI, gates, scripts or dependencies | 30, 51, 53, 60, 61, 71, 72, 73, 74, 77, 78, 83, 92, 93, 99 |

## Rules

1. Fix every blocking finding in the PR that received it (`REVIEW.md` lists what blocks). Never reply "fixed in #NNN" or cite a commit
   that is not reachable from this PR's head. Check: `git merge-base --is-ancestor <sha> HEAD`.
2. A commit body cites only SHAs reachable from the branch it lands on. Describe off-branch facts
   in words. Check: the same `merge-base --is-ancestor` test for every SHA in the body.
3. Run the affected specs locally and confirm the Linux WebKit result in GitHub Actions (lesson 57).
   Scope page-wide assertions
   (`locator('canvas')`, counts over `document`) to the element they guard. Check: the specs pass on the production build.
4. A layout, spacing, type or color change regenerates the darwin baselines of
   `tests/visual/visual.spec.ts` and `tests/e2e/layout/design-system-components.spec.ts` in the same
   change, and every regenerated PNG is read before it is committed. Linux baselines of both specs come from the
   CI dispatch (`update_visual_baselines`). Check: `git status tests/visual tests/e2e/layout` lists the PNGs.
5. `--update-snapshots` writes every capture it runs, inside the tolerance or not, so an unfiltered
   run rewrites PNGs you did not change. Limit it to the subject you changed:
   `--update-snapshots=all -g <subject>`. Check: open the regenerated PNG and confirm the fix is in it.
6. The decision log (`docs/decisions/<YYYY-MM>.md`): every entry is one bullet that starts with its date, goes at the top of its month file and names how to undo it.
   An entry that cites its landing PR cites the PR number. Check: read the entry as a stranger who must revert it.
7. Format the changed files and confirm `pnpm check:staged` reports no errors. Never call a
   lint error pre-existing without showing it on the base branch.
8. Tokens added to `app/css/theme.css` by two branches conflict; keep both sides.
9. A test that guards a property names that property in its failure message.
10. Every path, file or symbol named in a description, comment or commit body exists on the
    branch it lands on. Check: `git ls-tree -r HEAD --name-only | grep <path>`.
11. A sub-PR merged at an older head drops its later commits. Before replying "fixed" on the
    integration PR, prove the fix is on its head: `git merge-base --is-ancestor <fix> origin/<head>`
    or `git show origin/<head>:<path>` shows the fixed line.
12. Every reply in a review thread that claims a fix links the fix commit on the PR:
    `[<short-sha>](https://github.com/<owner>/<repo>/pull/<n>/commits/<full-sha>)`.
13. When a file's role changes, update every doc that describes it in the same change.
    Check: grep the docs for the file path.
14. Retired: enforced by `pnpm check:no-dashes`, which fails an em or en dash in any tracked text
    file, outside the generated Next.js block of `AGENTS.md`.
15. Any error you meet, in the code or in the tooling, is yours to investigate: reproduce it,
    find the cause, fix the cause, add the test and report the cause in one line. Outside your
    scope means you say so with the evidence.
16. Every review finding is addressed, minor and nit included: fixed at the root or answered in
    the thread with why it is wrong. Only CRITICAL and IMPORTANT findings block a merge (`REVIEW.md`).
17. Never stop a server by its port (`lsof -ti :PORT | xargs kill`). Stop the process group you started.
18. A gate chained with `&&` is never piped (`gate | tail -1 && merge`): the pipeline's exit
    status is the last command's. Use `set -o pipefail` and read each gate's own exit code.
19. A modal panel is a `<dialog>` opened with `showModal()`, never a div made inert by hand. A
    click outside lands on the dialog element itself (`event.target === event.currentTarget`).
    jsdom has no `showModal`, hit-testing or inertness (`tests/mocks/dialog-shim.ts` stands in):
    prove it with a real Playwright mouse click.
20. For a shared layout change, find every affected page and run the relevant Playwright cases.
    Check the affected routes with Lighthouse when rendering cost can change. Confirm the full result in GitHub Actions.
21. A descendant that must follow its container's hidden state uses `visibility: inherit`, because
    `visibility: visible` on a child overrides an ancestor's `visibility: hidden`. Check: the
    computed visibility of the child under a hidden ancestor is `hidden`.
22. A screenshot helper hides chrome with `visibility: hidden`, so a `sticky` bar keeps its room.
    `display: none` on an in-flow bar moves the content below it. Check: the captured section
    matches its visual baseline.
23. After a squash merge of a sub-PR that a later branch was based on, sync that branch in two
    merges: first the sub-PR's final head SHA, then the base. Add/add conflicts where the base file
    equals that head resolve to ours.
24. The decision log is append-only for a change: add new bullets, never reflow, rewrap or reformat
    existing lines. Check: `git diff --stat docs/decisions` shows only insertions, and
    `scripts/__tests__/decisions-archive.test.ts` holds the migrated entries byte for byte.
25. A doc that says a tool or bot uses a file names the file that wires it in, and a doc that
    forbids exact counts holds none itself. Check: grep the named consumer (for the review bot,
    `.github/claude-review-prompt.md`) for the path, and grep the doc for literal tallies.
26. An e2e test that measures a streamed section (`#sec-live-metrics`, `#sec-live-perf`) waits until
    the section has no `[aria-busy="true"]`, because the DOM holds both the fallback and a hidden
    staged copy until React swaps the boundary.
27. A test that sets motion state clicks the MOTION toggle after `waitForHydration`. Writing
    `body.dataset.motion` before hydration is reset by the section navigation provider.
    With motion on, wait for the visible hero dialog to show two distinct nonempty strings.
    The desktop loop can hold a complete phrase for two seconds.
    A window that asserts no mutations must be longer than that hold.
28. A test that needs a still page seeds the stored choice with `freezeMotion` from
    `tests/e2e/_helpers/motion.ts` before `goto`. Emulated `reducedMotion` changes nothing.
29. A loading fallback is measured against what replaces it, in both locales and at 320, 390, 768 and
    1280px, with the stream held. A reserve list shared by two states is one function. Check:
    `tests/e2e/layout/loading-states.spec.ts`.
30. After `pnpm update` or `pnpm add`, run `pnpm install --frozen-lockfile`. A direct dependency
    that also has an `overrides` entry in `pnpm-workspace.yaml` records the override as its lockfile specifier, and an
    update rewrites it to the manifest range.
31. `waitForHydration` returns only once React committed the node: its fiber exists, no fiber
    above it is still hydrating or placed, and the tree reaches the root. Wait with
    `waitForHydration`, `gotoHydrated` or `openSectionMenu`, then act once: a retry around the first
    action hides a missing wait. Check: `tests/e2e/contracts/hydration-commit.spec.ts` reads the committed
    tree through the React devtools hook, independent of the helper.
32. Playwright's WebKit refuses a screenshot over 32767px on any side. A `fullPage` screenshot that
    nothing asserts on is not taken.
33. A scroll loop paced by `waitForTimeout` outruns an IntersectionObserver, which delivers once per
    frame. Bring each target into the observer's band, wait for frames, and check the band geometrically.
    Give each footer counter viewport its own test and deadline. Before checking the initial section
    count, wait for the same client component to advance the footer uptime.
34. `page.goto` resolves at `load`, before React swaps a streamed Suspense boundary in. A spec that
    measures or counts anything under `#sec-live-metrics`, `#sec-live-perf`, the `/links` feed or the
    topbar locale switch navigates with `gotoSettled` (`tests/e2e/_helpers/streamed.ts`). Read a box
    with `boxOf` (`tests/e2e/_helpers/geometry.ts`), never `boundingBox()?.x ?? 0`. `gotoSettled`
    waits for `domcontentloaded` and the self-hosted font faces, not `load`; a spec that needs
    decoded images passes `{ waitUntil: 'load' }` or waits on the image.
    When comparing two boxes, read both in a single synchronous `evaluate`. Content above
    them can move between reads. The narrow phone check in
    `features/home/github/ui/GithubSection/GithubSection.e2e.ts` measures the count and
    its label together and rejects a missing or hidden child.
    For controls that hydrate on page load, pass one selector per component to `gotoHydrated`
    (`tests/e2e/_helpers/hydration.ts`). For [deferred islands](../../ARCHITECTURE.md#client-islands),
    scroll to the section first, then call `waitForHydration` on the control before interacting.
    `openShell` in `tests/e2e/_helpers/shell.ts` shows the sequence.
    Check: `tests/e2e/contracts/streamed-settle.spec.ts` and `tests/e2e/journeys/islands-on-demand.spec.ts`.
35. A `PerformanceObserver` for `longtask` is installed after the page is idle and without
    `buffered: true`, because buffered entries include page-load hydration. Check:
    `cross-cutting.spec.ts` test 4b.
36. CI fails a test that passes on a retry (`failOnFlakyTests`). Fix the race, never the retry
    count: wait on the state the assertion reads (`expect.poll`, `toPass`, `gotoSettled`), not on a
    timeout. The trace stays `on-first-retry`. Check: `__tests__/ci/playwright-flaky-policy.test.ts`.
37. Controls in a stuck phone bar carry a negative `scroll-margin-top` equal to the bars' height,
    because `html { scroll-padding-top }` makes a scroll into view treat them as hidden and move
    the page. Check: `tests/e2e/layout/sticky-bar-focus.spec.ts`.
38. The aria snapshots under `tests/e2e/contracts/aria-structure.spec.ts-snapshots/` pin landmarks and heading
    levels, not copy. A change that adds, removes or re-levels a landmark or heading edits the
    matching `.aria.yml` in the same commit. Never run `--update-snapshots` blind: read the diff.
    Check: `tests/e2e/contracts/aria-structure.spec.ts`.
39. A copy change above a screenshotted section can move the section below by 1px. Regenerate the
    darwin baseline of every section below the changed copy: run `tests/visual/visual.spec.ts` on
    chromium and chromium-mobile after any content edit on the home page, and read each PNG.
    Check: the visual spec passes on both projects, and `tests/e2e/layout/leading-integrity.spec.ts`
    holds every line box on a whole pixel.
40. The `/cv` and `/pt/cv` print tests hold a regression ceiling of 10 pages, not a content budget.
    Resume length is a content decision; do not tighten the ceiling to today's page count.
    Check: `tests/e2e/layout/reading-shell.spec.ts`.
41. A commit made with `--no-verify` skips commitlint, and CI's quality-fast job runs it on every
    commit of a pull request. Check: commit through the hooks, or run
    `pnpm exec commitlint --from origin/<base>` before pushing.
42. A leading ratio scales with the reader's font size and a length does not. When a rule gives
    every element its own line-height, descendants stop inheriting, and the ratio has to be carried
    on purpose. A Tailwind `text-xs` writes `line-height` in the utilities layer and wins over a
    component rule. Compare against `main` element by element, not by eye. Check:
    `tests/e2e/layout/leading-integrity.spec.ts` (a descendant inherits the ratio or length its parent
    declares) and `__tests__/meta/leading-integrity.test.ts` (a font-size utility carries its ratio).
43. Retired: enforced by `__tests__/css/compiled-is-pseudo-element.test.ts`, which fails a pseudo-element
    inside `:is()` or `:where()` in the compiled stylesheets.
44. Parallel writers reset only the files they own. Never run `git checkout`, `restore`, `reset`
    or `clean` on a shared tree. Check: `git status` before and after a write lists only the paths
    the contract owns.
45. Retired: enforced by `scripts/__tests__/bare-node-scripts.test.ts` and
    `scripts/__tests__/main-module-guard.test.ts` (script location, `isMain` guard, `.ts` extension
    in imports of a script run with plain `node`).
46. Retired: enforced by `pnpm check:detect-changes-paths`.
47. A test that spawns a slow subprocess (`playwright test --list`, a build) runs it once in
    `beforeAll` with its own timeout and caches the result. Check:
    `__tests__/meta/playwright-visual-projects.test.ts`.
48. A test about which Playwright project runs which spec reads the selection Playwright reports
    (`playwright test --list --reporter=json`), not a copy of `testMatch` or `grep` logic. Check:
    `__tests__/meta/playwright-visual-projects.test.ts`.
49. A class that a test or a rule uses to name one element is never reused as a styling hook on
    another. Check: `tests/e2e/contracts/skip-link-unique.spec.ts`.
50. A modal `<dialog>` ends its modal state when the close starts and lets only the paint finish,
    with the leaving panel `inert`, so a user or test that types during the exit is not dropped and
    the exiting panel takes no focus, Tab stop or click. Check:
    `features/chrome/ui/SectionNavigation/SectionDrawer.fade.test.tsx`.
51. A local mirror of CI reproduces the workflow's environment, not only its commands. `ci:full`
    runs each stage with the top-level `env:` plus the `env:` of the jobs the stage mirrors, and
    lists the values it cannot reproduce. Check: `scripts/__tests__/ci-full-workflow-env.test.ts`.
52. A lint finding from a rule the repository does not run is a hypothesis, not a defect. Apply the
    fix the rule suggests and watch the test that guards the behaviour: a red test proves the
    pattern is deliberate, and no test means the pattern is unguarded and gets one. Check: dropping
    `failureCount` from the `focusSummary` dependencies fails
    `features/contact/ui/ContactForm/ContactForm.refocus.test.tsx`.
53. A change to a path that only runs on the Linux CI runner is proven in the runner's image
    before the push (`docker run ubuntu:24.04` for apt behaviour). Check:
    `scripts/__tests__/install-playwright-browsers-apt-partial.test.ts` and
    `scripts/__tests__/install-playwright-browsers-apt-prune.test.ts`.
54. A journey that reaches the contact form through the section menu waits for the form's own
    hydration, not the menu trigger's: the form is a `React.lazy` island whose server-rendered markup
    is clickable while its chunk loads. `sendVisitorMessage` (`tests/e2e/_helpers/contact-journey.ts`)
    waits with `waitForHydration` before it fills and clicks (lesson 31). The delivery spec counts
    POSTs and asserts exactly one before it reads the success state.
    Check: `tests/e2e/journeys/contact-early-send.spec.ts` and `tests/e2e/journeys/contact-delivery.spec.ts`.
55. A guard for a gate's precondition lives inside the gate's own command, not beside it. The
    `links-en` visual test calls `expectLinksFeedFixture` before the capture and
    `waitForImagesDecoded` for the captured region. Check:
    `scripts/__tests__/visual-links-feed-precondition.test.ts`.
56. A test that throttles the CPU throttles every script on the page. Before a spec sets a throttle,
    ask whether holding the work gives the same window. `tests/e2e/contracts/hydration-commit.spec.ts` holds
    the island chunk and samples React's own write of the fiber key. Check: a key-only mutant of the
    predicate fails the spec.
57. A green macOS WebKit run proves nothing about the Linux WebKit that CI runs.
    `pnpm ci:full --linux=gate` runs the specs that failed on Linux before and `--linux` adds the
    ones the branch changed, in the Playwright image natively on the host architecture. A pass
    there is evidence, CI stays the gate, and its pixels are never a visual baseline. Check:
    `scripts/__tests__/ci-full-linux.test.ts` (no `--platform`, the image tag equals the lockfile version).
58. An e2e spec that samples an animation does not assume the runner draws frames: software WebKit
    on Linux can deliver no `requestAnimationFrame` for seconds, and a CSS transition's clock only
    advances with a rendering update. Sample DOM state on a timer, not on frames. Judge a slide on a
    seeked transition: pause the `CSSTransition` from `getAnimations()`, seek `currentTime` to 0.1
    through 0.9 of the effect duration, read the computed position at each step, restore and
    `play()`. The real-time test proves only the clock, with a bound taken from a probe of 100 runs
    (0.75 of the duration), never a round share.
59. A click that follows a long scroll waits for the layout above the target to stop moving: a
    deferred module's placeholder shrinks to its real height after the scroll, and the pointer comes
    up on another element. Call `revealDeferredContent(page)` before the scroll. Check: probe
    `pointerdown`, `pointerup`, `click` and `submit` targets with a capture listener before blaming
    hydration.
60. A timeout that cancels a job is a measurement to read before it is a number to raise. Compare
    the cancelled run and a green one per file; a job with under 25% headroom over its normal time
    fails on the next slow runner. Check: `__tests__/meta/unit-suite-duration.test.ts` (node
    environment for a file with no DOM, the per-file budget, the step limit below the job's) and the
    `Duration` line of the unit step in the run log.
61. A step that times out in a package install is a cold start until the log says otherwise. Read the
    cache step's `Cache not found` line and the bytes per second before touching a timeout or a
    retry. Actions caches belong to a ref. The e2e and visual jobs run in the Playwright image of the
    pinned `@playwright/test`; a job that needs a tool the image lacks (Lighthouse's system Chrome)
    stays on the runner. Check: `__tests__/meta/ci-browser-install.test.ts` and
    `scripts/__tests__/ci-workflow.test.ts`.
62. Retired: enforced by `pnpm lint:css-tokens`, which fails a class in a scanned stylesheet that equals a
    generated utility name (`scripts/__tests__/lint-css-tokens-class-collision.test.ts`).
63. Retired: enforced by `pnpm check:test-integrity`, which fails an awaited `new Promise` holding
    `setTimeout` with a numeric literal delay. A real wait needs `behavioral-test-allow: <reason>`.
64. Retired: enforced by `__tests__/meta/e2e-navigation-guard.test.ts` and
    `__tests__/e2e-helpers/navigation-stall.test.ts` (a spec imports `test` from
    `tests/e2e/_helpers/test.ts` and passes its own browser through `guardBrowser`).
65. An e2e spec never names `localhost:3000`. It reads `baseURL`, because `pnpm ci:full` serves on a
    random port. Check: `__tests__/meta/e2e-origin.test.ts`.
66. `querySelector` returns `null`, not `undefined`, when nothing matches, so a test asserts presence
    with `.not.toBeNull()`. An assertion that the result is defined passes with the element missing.
    Check: read the assertion on every `querySelector` result in the test.
67. A Playwright screenshot in WebKit appends a `<style>` element to the page and removes it, so the
    report-only probe reports `style-src-elem`. The report names no element, because it is gone, and no
    source, because the injected script has no URL. Read policy violations before the first
    screenshot. Do not change the policy or the page for this report. WebKit also
    checks an inline handler only when it runs, so a `script-src-attr` control makes the handler run.
    Check: `tests/e2e/contracts/csp-inline-surface.spec.ts`.
68. A `history.replaceState` or `pushState` call that a framework patches is never followed by a
    queued `location` navigation. Next commits the router when either is called, so WebKit writes
    the old address back first, the navigation becomes a hash jump, fires `popstate` and can loop
    until WebKit refuses more history calls. Let the link load the document by itself. Check: drive
    the journey in WebKit and count documents and `popstate` events, as
    `tests/e2e/journeys/error-navigation.spec.ts` does.
69. A query marker carries a value, and the value is no path segment of the site.
    `@vercel/analytics` turns each search value into a route pattern, so an empty value counts `/`
    under the marker's own name, as in `/[error]`. Check:
    `app/_composition/failed-address-analytics.test.ts`.
70. A saved scroll position is not a saved place. WebKit queues a jump to the fragment of the
    address that can run after it restores the position, and it has no scroll anchoring, so a
    height that changes above the reader moves the content. Where the place must survive, save the
    section and its distance from the viewport, take restoration over for that one load, and hand
    it back. Never take the fragment out of the address: the router keeps the one it saw at
    hydration. Check: `lib/dom/module-sizes.dom.test.ts` and
    `tests/e2e/journeys/history-position.spec.ts`.
71. A wait in CI ends on something that is sure to happen. A browser test never waits for
    `networkidle`, which one unanswered request holds for the whole test: it waits for the state its
    next line reads, or calls `trackPendingRequests`, and it positions the page with
    `scrollToCenter`, never `scrollIntoViewIfNeeded`, which waits for animation frames that may not
    come; only `tests/visual/visual.spec.ts` and `tests/inp/inp.spec.ts` keep it, because their
    captures and timings depend on it (check: `__tests__/meta/e2e-waits.test.ts`). A checkout with `fetch-depth: 0` also takes
    `filter: blob:none`, except in the secret scan, because a slow download can outlast the job
    (check: `__tests__/ci/checkout-history.test.ts`).
72. A Git fixture owns its repository. Pass `inheritedEnvWithIsolatedGit()` to Git even for
    `init`, since an inherited `GIT_DIR` can redirect writes outside the fixture. Read tracked
    paths with `git ls-files -z` and keep whitespace intact. Two names may differ by one space.
    Checks are in `scripts/__tests__/check-doc-drift.every-gate.test.ts` and
    `scripts/__tests__/check-comments.paths.test.ts`.

73. Resolve the test selector inside the staged snapshot. An absolute path into the working
    copy can hide an error in the staged selector. The divergent entry points in
    `__tests__/meta/pre-commit-hook.test.ts` check which version runs.

74. Check the readers of contributor files. A test can execute a guide as a shell script or scan
    a new test for subprocesses without importing it. Use the [examples](../06-ai-development.md#choosing-extra-tests)
    to find these checks when the Git hook lists no direct consumer.

75. A text element can leave the page after Chromium lists its nodes. If the font lookup
    reports a missing node, read the whole document again once. Keep any machine fonts
    already found. The replacement case in `tests/e2e/contracts/glyph-coverage.spec.ts`
    checks that a fallback font on the new element still fails the scan.

76. Switch input methods in the same browser session. After a tap, move the selection
    with the keyboard. Check that the card, live region and destination identify the same
    item. Resize the view and check that an action for a discarded selection disappears.
    Also hover over another building while the slider has focus. The card and Enter must
    agree until a click transfers control to the picture.
    See `features/home/github/ui/CityCanvas/CityCanvas.e2e.ts`.

77. A publisher that keeps the previous edition must apply current publication rules
    before copying it. Exercise both a new day and a repeat publication on the same day.
    See `scripts/__tests__/generate-github-city.test.ts`.

78. Test a programmatic test runner from a plain Git environment. A parent test process can
    supply a test mode that hides a setup error. The mode fixture in
    `scripts/__tests__/staged-tests.test.ts` removes the inherited mode before starting the selector.

79. Test the fallback during a drag. A lost graphics context stops the frame that would
    normally restore the text. Check the opacity of the heading and totals after the
    canvas disappears. See `features/home/github/ui/CityCanvas/CityCanvas.e2e.ts`.

80. Check the card with long names at 200% text size. When the dock and the section
    heading leave too little room, keep the selected roof visible. Exercise both
    the narrow and wide layouts in `features/home/github/ui/GithubSection/GithubSection.e2e.ts`.

81. Measure text revealed by scrolling with its animation in view. After measuring,
    restore the scroll position. A line that stays clipped still fails the check.
    See `tests/e2e/layout/zoom-spacing-sweep.spec.ts`.

82. Center the city after capturing its canvas. A tall screenshot can scroll it
    out of view on a phone and pause the tour. Confirm the stage is in view before
    testing keyboard focus. Check the slider at double text size too.
    See `features/home/github/ui/CityCanvas/CityCanvas.focus.e2e.ts`.

83. Check which tests read changed files from disk. A source scan can cover a file
    without importing it. Use the [extra checks](../06-ai-development.md#choosing-extra-tests)
    for browser helpers, stylesheets and the lesson index.

84. Move the pointer from a building to its card in several steps. Check that the
    opened URL matches the repository and number read before the move. A direct
    click can skip buildings along the way. Exercise slow frames in WebKit. For a
    canvas gesture, pick a point clear of the moving labels with `freePoint`.
    Keep the pointer still when reversing a zoom. A label or card can move under
    it between wheel events. Verify that the city receives both directions and
    the plain wheel still scrolls the page. Check a second click after a secondary
    button and a resize while the camera returns home. See the city pointer tests,
    `CityCanvas.e2e.ts` and `overlay/idle.dom.test.ts`.

85. When a test relies on a DOM matcher, run `__tests__/meta/dom-ts-tests.test.ts`
    alongside it. The matcher can be the only direct use of the DOM in the test.
    Check that a plain assertion still fails the naming rule.

86. When a WebGL canvas changes resolution under load, two equal buffer widths
    can belong to the old scene. Wait for the replacement canvas after a resize.
    During construction, count lit pixels on a visible animation frame at CSS
    resolution. Keep screenshot checks for the finished scene. An element capture
    waits for stable frames and can scroll the scene before measuring it.
    See `waitForCityFrame` and the construction tests in `CityCanvas.e2e.ts`.
    For the first gesture tip and the still frame with motion off, use
    `screenOf(isMobile)` in each browser project. At phone pixel density a
    desktop canvas can take the whole observation window to draw or capture.
    Compare the two finished screenshots at the device's native pixel density.

87. A streamed section can mount its status before the HTML for its controls
    arrives. Resolve the notice position when the loading state changes.
    Check the reading order with a late slot and the retry action with no slot
    in `components/LazyIsland/IslandStatus.test.tsx`. Check both sections' edges
    in `tests/e2e/journeys/islands-on-demand.spec.ts`.

88. The section names and their previews share destinations. A preview can
    appear first in the drawer as its pictures load. Choose the link in
    `#section-nav` when testing a section name. Check that focus reaches the
    section in `tests/e2e/journeys/islands-on-demand.spec.ts`.

89. A streamed form can be attached but still hidden. Playwright can then
    send the first keystrokes to the page body. Wait for the form to be
    visible before typing and check the field value before Enter. Keep the
    script response on hold through submission in
    `tests/e2e/journeys/islands-on-demand.spec.ts`.

90. A streamed section can grow above the viewport. The browser then
    adjusts the scroll position and can hide the back-to-top button during
    a measurement. Use `openScrolledHome` in `tests/e2e/_helpers/to-top.ts`
    to wait for the page and its position meter before scrolling to a fixed
    offset. Check the gap above the dock in
    `tests/e2e/layout/mobile-readability.spec.ts`.

91. A limit in a browser test can block a merge. Record the measurement, margin and rollback in the monthly decision log. Link the entry from the budget ADR and run `pnpm decisions:index`.

92. When a dependency audit fails on the main branch, check the advisory
    against the locked versions. A pull request with an unchanged lockfile
    skips that audit. Check the direct and transitive versions after the
    fix with `pnpm audit --audit-level=moderate`. Apply
    [ADR 0020](../adr/0020-dependency-intake.md) to each version that needs
    early installation.

93. In a table of route tests, give each row a loader with a literal import
    path. A computed path can work in the full suite while Vitest misses the
    test when selecting by dependency. Set `range` to the source path and
    line range (for example, `features/ask/server/preflight.ts:309-312`) and
    `test` to its test path. Run
    `pnpm exec stryker run --mutate "$range" --testFiles "$test" --force`.
    In the JSON report, check that each covered survivor ran at least one test.

94. When a test starts or stops reading repository files, run
    `pnpm exec vitest run __tests__/meta/policy-test-ledger.test.ts` after staging.
    The ledger finds readers with `git grep`, outside the import graph. Keep the
    rows and outcome totals in `docs/policy-test-ledger.md` in sync.

95. When the GitHub summary grows, open the movement controls on a short
    laptop screen. A row of buttons puts the pad below them and leaves less
    room for the chart. Run the “clear of the chart” cases in
    `features/home/github/ui/CityCanvas/CityCanvas.e2e.ts` with the pad open and closed.

96. For a test that checks a directory of modules, use a literal
    `import.meta.glob` pattern so Vitest can trace each module. Check
    `pnpm verify:staged --plan` with only a new module staged. Staging the
    test alongside it can hide a missing dependency. The locale case in
    `scripts/__tests__/staged-tests.test.ts` also checks an unrelated edit.

97. A pause between touch and movement can turn a swipe into a long press.
    Use `waitForCityFrame` to see when the canvas is ready for a swipe during
    construction. A screenshot can take the whole wait to capture and decode.
    Send the first move with the initial contact. Check which element received
    the touch and whether the page scrolled. A swipe over a label can scroll
    the page without exercising the canvas.

98. When a moving view changes which controls accept Tab, check them while
    focus is in that view. The city camera can reveal a tag after the visitor
    has left. Run the “keyboard walk” cases in
    `tests/e2e/layout/zoom-spacing-sweep.spec.ts` to check both a skipped tag
    and a tag that appears later.

99. A remote delete can take effect even when the client reports an error.
    Check the affected names against a fresh inventory before repeating the
    operation. Test both a lost reply and a file that remains. A failed
    inventory leaves the outcome unknown and must fail the job.

## Pre-push judgement list

Ranked by how often review caught each class on this repository.
1. Stale sibling docs: which `ARCHITECTURE.md`, `AGENTS.md`, `STANDARDS.md`, `docs/*`, SVG
   diagrams, agent or skill mirrors, counts or "N-point" phrases describe what changed?
2. Duplicated literal: does the value already have one source (`content/social.ts`, a token, a
   shared constant)? Import it.
3. Fail-open guard: on a transient failure, empty input or odd spelling, does each script, hook
   or workflow step fail closed?
4. Claim vs diff: does every sentence in the PR body, commit message and ADR match the final
   diff, including what the last commit removed?
5. Dead code: what imports each new export, CSS class or schema field today?
6. Accessibility: accessible name, focus-visible, keyboard path, native `disabled`, no display
   change that strips table roles.
7. Weak test: would it still pass with the feature broken? Does it assert its title's claim?
8. Rename leftovers: do comments, labels or error strings still name the old thing?
9. Identity or copy change: checked `content/*`, `features/ask/server/system-prompt.ts`,
   `evals/ask/corpus.ts`, `public/llms.txt`, the CV PDF and JSON-LD?
