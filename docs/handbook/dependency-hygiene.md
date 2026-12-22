# Dependency hygiene

> Nine surfaces guard the dependency graph. Each answers one question.

## The nine surfaces

| # | Surface | Question it answers | Where it lives | When it runs |
| - | ------- | ------------------- | -------------- | ------------ |
| 1 | Lockfile | Is this install exactly what was reviewed? | `pnpm-lock.yaml`, `pnpm install --frozen-lockfile` in `.github/actions/setup/action.yml` | Every CI install; a drifted lockfile fails the install |
| 2 | Release-age gate | Is every resolved version old enough to have been noticed if it was malicious? | `minimumReleaseAge` in `pnpm-workspace.yaml` (10080 minutes, seven days) | Every resolving install |
| 3 | Pinning gate | Does each manifest range follow the pin policy? | `pnpm check:dep-pinning` (`scripts/gates/check-dep-pinning.ts`) | `quality-fast` job and `pnpm verify` |
| 4 | Vetting file | Does every direct dependency have a stated purpose, an allowed license and no unexplained install script? | `dependency-vetting.json`, `pnpm check:dependency-vetting` | `quality-fast` job and `pnpm verify` |
| 5 | Audit | Does the lockfile contain a known vulnerability of moderate severity or higher? | `pnpm audit --audit-level=moderate` in `ci.yml` | `unit` job, on every push and on pull requests that change the lockfile |
| 6 | Publish trust | Did a pinned version lose the publish evidence that an earlier one had? | `pnpm check:lockfile-trust` (`scripts/gates/check-lockfile-trust.ts`), needs network | `unit` job, on every push and on pull requests that change the lockfile |
| 7 | Dependency review | Does this pull request add a high-severity or denied-license package? | `dependency-review` job in `ci.yml` (`fail-on-severity: high`, GPL and AGPL denied) | Pull requests only |
| 8 | Dependabot | Which dependencies and actions have a newer version, grouped into one pull request per kind? | `.github/dependabot.yml`: weekly, seven-day cooldown, `zod` and `typescript` held back, `open-pull-requests-limit: 0` so it opens no pull requests. The owner bumps with `pnpm up --latest` | Weekly |
| 9 | Tool pins | Are the binaries no package manager tracks (gitleaks, semgrep) still current? | `pnpm check:tool-pins`, `.github/workflows/tool-pins.yml` | Weekly; a stale pin is a nudge and blocks no pull request |

## How the surfaces fit

The release-age gate refuses a version younger than seven days.
When every version in a range is that young, resolution fails, and so does the Dependabot update that needs it.
CI installs frozen and never resolves, so the weekly `.github/workflows/lockfile-resolution-probe.yml` run is the only report of that block.

Adding a direct dependency touches three surfaces at once: the manifest range must pass the pinning gate (3), the package needs a purpose and license entry (4), and the lockfile changes (1, then 5, 6 and 7 on the pull request).

## The publish-trust check

`trustPolicy: no-downgrade` in `pnpm-workspace.yaml` acts only while pnpm resolves a version.
A frozen install takes what the lockfile pins, so a hand edit or a bot can pin a version that a resolve would refuse.

`pnpm check:lockfile-trust [--base <ref>] [--all]` reads the full packument of each package from `registry.npmjs.org` and applies the rule of the pinned pnpm:

- Evidence ranks trusted publisher above provenance attestation above none.
- A version fails when a version published earlier, by date and not by number, has stronger evidence.
- A stable version ignores earlier prereleases. A prerelease counts them.
- `trustPolicyExclude` and `trustPolicyIgnoreAfter` apply as pnpm applies them.

It checks the `name@version` entries that are new against the merge base with `origin/main`, against `--base <ref>`, or all of them with `--all`.
It needs network and sends the package name only.
Exit 0 means trusted, 1 a downgrade, 3 not checked: no network, a registry error, unreadable metadata, or an entry that does not resolve from the public registry.
Run it again after a pnpm upgrade changes the rule.

Fix a failing surface at its cause. Do not lower the release age, widen a range, add a license to the allow list without review, or drop an audit level to get a green run.
