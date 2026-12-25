---
name: visual-baseline-regen
description: Use when a CSS, layout, typography, spacing or rendering change can move a Playwright screenshot, or when adding a component capture. Generate and inspect Darwin PNGs locally and Linux PNGs with the CI baseline workflow before opening the pull request.
---

# Regenerate visual baselines

Use the locked design and the production build. Group all visual changes for the PR into one regeneration run. If the rendered pixels stay the same, keep the existing images. The visual comparison aligns the render with the baseline band by band before it counts pixels. A section that moves is a baseline to regenerate, not a tolerance to widen.

| Spec | Chromium projects | Linux artifact |
| --- | --- | --- |
| `tests/visual/visual.spec.ts` (page sections, including the hero, and route pages) | `chromium`, `chromium-mobile` | `visual-baselines-chromium`, `visual-baselines-chromium-mobile` |
| `tests/e2e/layout/design-system-components.spec.ts` (component captures) | `chromium` | `ds-components-baselines-chromium` |

## 1. Capture and inspect Darwin on macOS

Build with the same links feed that CI uses. Start the production server and wait for it to answer on the test port.

```sh
E2E_LINKS_FEED_FIXTURE=tests/e2e/fixtures/links-feed.json pnpm build
E2E_LINKS_FEED_FIXTURE=tests/e2e/fixtures/links-feed.json DEPLOY_SALT=test pnpm start --hostname 127.0.0.1
```

`DEPLOY_SALT=test` keeps the production salt lookup away from Upstash Redis (see `lib/server/ip-hash.ts`).

From a second terminal run the comparison for each affected spec. It lists the captures that moved.

```sh
pnpm test:e2e --project=chromium --project=chromium-mobile tests/visual/visual.spec.ts
pnpm test:e2e --project=chromium tests/e2e/layout/design-system-components.spec.ts
```

Regenerate one capture at a time: `-g` takes the test title of the capture you changed. An unfiltered `--update-snapshots=all` also rewrites captures you did not change.

```sh
pnpm test:e2e --project=chromium --project=chromium-mobile tests/visual/visual.spec.ts -g '<capture title>' --update-snapshots=all
pnpm test:e2e --project=chromium tests/e2e/layout/design-system-components.spec.ts -g '<capture title>' --update-snapshots=all
```

Open every changed `*-darwin.png`. A shared layout change can move several captures. Inspect each difference and correct unintended changes before committing. Run the comparison commands again against the reviewed images. Commit the capture code and reviewed Darwin images on the feature branch.

## 2. Publish the revision for Linux capture

Start in the feature checkout and record its branch and commit. Qualify that commit in a fresh worktree on either host. Keep the shell open through the dispatch.

```sh
unset capture_sha
feature_checkout=$(git rev-parse --show-toplevel) &&
  feature_ref=$(git symbolic-ref HEAD) &&
  branch=${feature_ref#refs/heads/} &&
  candidate_sha=$(git rev-parse "$feature_ref") &&
  scratch_dir=$(mktemp -d) &&
  git worktree add --detach "$scratch_dir/source" "$candidate_sha" &&
  cd "$scratch_dir/source" &&
  changes=$(git status --porcelain=v1 --untracked-files=all) &&
  test -z "$changes" &&
  pnpm install --frozen-lockfile
```

On native Linux, build and start the production server in this worktree as in step 1. Set `CI=true` and `E2E_DS_COMPONENTS_VISUAL=1` for the focused comparisons. Use the spec and projects in the table. Select the affected capture and an existing control with `--grep`. For a new capture, confirm the missing filename and passing control. Inspect any difference for an existing capture. Generate only the affected images with `--update-snapshots=all`, then run the normal comparison for the capture and control. Keep these Linux images in the disposable worktree through the full check. A new PNG stays untracked. On macOS the visual stages use the committed Darwin PNGs. The Docker stages exercise Linux browser behavior, not pixels: never commit a PNG that a local container rendered. WebKit projects keep no baselines.

Run the full check in the disposable worktree. The command includes the Linux e2e stages required for capture-spec changes. A successful check records its commit.

```sh
pnpm ci:full --linux &&
  test "$(git rev-parse HEAD)" = "$candidate_sha" &&
  capture_sha=$candidate_sha
```

Return to the original checkout. It must still be on the recorded branch, be clean and point to the tested commit. Qualify any new revision before publishing it. Push the tested commit through the ordinary hook before dispatching. Ordinary hosted unit runs require the tracked Darwin and Linux pair.

```sh
cd "$feature_checkout" &&
  current_ref=$(git symbolic-ref HEAD) &&
  test "$current_ref" = "$feature_ref" &&
  test "$(git rev-parse HEAD)" = "$capture_sha" &&
  changes=$(git status --porcelain=v1 --untracked-files=all) &&
  test -z "$changes" &&
  git push origin "$capture_sha:$feature_ref" &&
  gh workflow run ci.yml --ref "$branch" -f update_visual_baselines=true &&
  gh run list --workflow ci.yml --branch "$branch" --event workflow_dispatch --commit "$capture_sha" --json databaseId,headSha,status,conclusion
```

## 3. Inspect the hosted files and open the PR

Set `run_id` to the dispatch you just started. Wait for it to pass and check `headSha` against `capture_sha`. If the branch moved or the run produced a different revision, dispatch the revision you intend to review.

```sh
gh run watch "$run_id" --exit-status
gh run view "$run_id" --json event,headSha,conclusion
incoming=$(mktemp -d)
gh run download "$run_id" --name ds-components-baselines-chromium --dir "$incoming/components"
```

For page captures, download each affected `visual-baselines-<project>` artifact to its own directory. Check that the artifact contains the exact `<capture>-<project>-linux.png` you requested. A successful download alone only proves the artifact exists.

Open each requested or changed Linux PNG and compare it with the intended design. Copy the reviewed images into the corresponding spec's `*-snapshots/` directory. Commit them on the same feature branch, rerun the applicable gates, and push. Open the PR with both platforms in Git. Its ordinary visual job compares the Linux pixels, and the owner reviews the Argos build.
