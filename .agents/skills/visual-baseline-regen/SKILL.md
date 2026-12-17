---
name: visual-baseline-regen
description: Use when a push or PR may touch a Playwright screenshot baseline, any CSS, layout, typography, spacing, or rendering change. Page sections (hero above the fold, contact, shell idle and mid-stream, hottest takes, footer) and the route pages `/cv`, `/summary`, `/links/en` and the `/pt` hero are captured in `tests/visual/visual.spec.ts`, which runs on the `chromium` and `chromium-mobile` projects and is CI-gated per-platform (darwin + linux). Design-system component baselines live in `tests/e2e/layout/design-system-components.spec.ts`, which runs on the `chromium` project only and is CI-gated per-platform (darwin + linux) in the same `e2e-visual-chromium` job. Covers assessing baseline impact before a push, the darwin regen path (`--update-snapshots` against a prod server), the linux regen path for both specs (the `update_visual_baselines` CI dispatch + artifact download + per-project PNG copy), committing both platforms in one commit, the batch-to-one-push cost rule, and the inspect-before-commit rule.
---

# Visual baseline regeneration

Two specs capture screenshot baselines with different CI treatment:
- **`tests/visual/visual.spec.ts`** (page sections: hero above the fold, contact, shell idle
  and mid-stream, hottest takes, footer; route pages: `/cv`, `/summary`, `/links/en`, the
  `/pt` hero): CI-gated, per-platform (darwin + linux). A stale
  baseline fails the `e2e-visual-chromium` job in CI. Requires full darwin + linux regen
  (Steps 1-3 below).
- **`tests/e2e/layout/design-system-components.spec.ts`** (DS component baselines): CI-gated,
  per-platform (darwin + linux). The `e2e-visual-chromium` job runs it on the `chromium`
  project with `E2E_DS_COMPONENTS_VISUAL` set; without that variable the `chromium` project
  `testIgnore`s it when `CI` is set, so `e2e-functional` never compares it. A stale or
  missing linux baseline fails the job: CI never writes a baseline. Requires full darwin +
  linux regen (Steps 1-3 below).

## Step 0: assess impact

Decide whether the change touches a baseline before CI does.
- **NO** baseline affected (e.g. a string moved to content with identical rendering):
  nothing to regenerate.
- **YES, `visual.spec.ts` baseline affected:** regenerate and commit baselines for BOTH
  platforms (darwin + linux) alongside the code so the first CI run is green. Continue
  through Steps 1-3.
- **YES, DS component baseline affected (`design-system-components.spec.ts`):** regenerate
  and commit baselines for BOTH platforms, the same as `visual.spec.ts`. Continue through
  Steps 1-3. `__tests__/meta/snapshot-orphans.test.ts` fails when a capture lacks its
  darwin or linux file.

Never defer baselines, the test suite, or runtime/perf (LHCI) gates pending a design or
"the shade might change" decision. Lock the decision, regenerate, run every gate, then
open the PR. If the decision is not locked, hold the PR. Do not open a half-gated one.

## Step 1: darwin baseline (local, both specs)

Regenerate against a production server locally, then update snapshots:

    E2E_LINKS_FEED_FIXTURE=tests/e2e/fixtures/links-feed.json pnpm build
    DEPLOY_SALT=test pnpm start &
    # wait for server at localhost:3000, then run ONLY the spec being regenerated:

    # for visual.spec.ts baselines, run BOTH chromium projects:
    pnpm test:e2e --project=chromium --project=chromium-mobile tests/visual/visual.spec.ts --update-snapshots

    # for design-system-components.spec.ts baselines, run the only project that runs it:
    pnpm test:e2e --project=chromium tests/e2e/layout/design-system-components.spec.ts --update-snapshots

`E2E_LINKS_FEED_FIXTURE` makes `/links/en` render the fixture feed instead of live YouTube
data, as CI does; without it the links baselines fail with the fixture message.
`DEPLOY_SALT=test` prevents prod-mode salt resolution from hitting Upstash Redis
(see `lib/server/ip-hash.ts`). Use `pnpm start`, not `pnpm dev`: baselines must match
the production build. Scope the command to the specific spec to avoid regenerating
unrelated baselines.

This writes the `*-darwin.png` baselines.

**Regenerate every project that produces a baseline for the spec, not the one you tested.**
`visual.spec.ts` runs on the `chromium` and `chromium-mobile` projects only, so a captured
section has two darwin baselines and two linux baselines. The hero is the exception: it is
skipped on `chromium-mobile`, so it has one darwin baseline and one linux baseline.
`design-system-components.spec.ts` runs on the `chromium` project only, so a DS component
has one darwin baseline and one linux baseline. The webkit projects run neither spec: no CI job compares webkit
pixels, so a webkit baseline would be darwin-only and drift unseen.

## Step 2: linux baseline (CI dispatch, artifacts uploaded, not committed)

The linux runner's pixels differ from darwin; you cannot fake them locally. Dispatch the
CI regen workflow, wait, then pull the artifacts:

    gh workflow run "CI" -f update_visual_baselines=true --ref <branch>
    # wait for the run to finish, then download:
    # artifacts are visual-baselines-chromium, visual-baselines-chromium-mobile and
    # ds-components-baselines-chromium

Download the first two into `tests/visual/visual.spec.ts-snapshots/` and
`ds-components-baselines-chromium` into
`tests/e2e/layout/design-system-components.spec.ts-snapshots/`. Each artifact holds only that
project's `*-<project>-linux.png` files, so the artifacts cannot overwrite each other. The CI workflow uploads the baselines as artifacts and does not commit them; you
commit them.

## Step 3: commit both platforms together

Commit the darwin + linux PNGs **in the same commit as the code change** so the first CI
run is green. Do not push the code first and let CI fail.

## Hard rules

- **Inspect before committing.** Always Read the regenerated PNG before committing. Never
  blind-update. A wrong baseline locks in a regression.
- **Batch visual tweaks to one push.** NEVER push code that knowingly leaves a baseline
  stale for a project the spec runs in, let CI fail, then dispatch a regen, then push
  again: that is 3 paid runs (build + dual-LHCI ~9min + 2 visual jobs) for what should
  be 1. Batch all visual tweaks so the whole regen cycle happens once.
- **Never revert an unedited section's baseline as "noise."** A Tailwind utility change
  can reflow any captured section by 1px; commit ALL changed darwin baselines, not only
  the section you intended to touch.
- A local Docker generator that produces linux pixels in one push is desirable, but only
  if its output is first validated to match the CI runner. Do not commit an unvalidated
  one; it churns review. `pnpm ci:full --linux` runs the functional e2e specs in the CI
  Playwright image, native on the host architecture, and excludes the visual specs: its
  pass or fail is proven for behaviour, not for pixels, so Docker visual output stays out
  until it is validated against the CI runner.

## Related

- `tests/visual/visual.spec.ts`: CI-gated page sections (hero above the fold, contact,
  shell idle and mid-stream, hottest takes, footer) and route pages (`/cv`, `/summary`,
  `/links/en`, the `/pt` hero); requires darwin + linux regen when
  changed.
- `tests/e2e/layout/design-system-components.spec.ts`: design-system component baselines;
  CI-gated per-platform in `e2e-visual-chromium`; requires darwin + linux regen when
  changed.
- The runtime/perf (LHCI) gate stays inline in AGENTS.md; this skill is only the
  baseline-regen mechanics.
