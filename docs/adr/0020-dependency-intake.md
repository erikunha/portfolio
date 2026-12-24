# 0020. A new dependency version waits seven days, and overrides must resolve

Date: 2026-12-15
Status: Superseded in part by 0026 (Dependabot groups and limit)
Locks: `minimumReleaseAge` of seven days in `pnpm-workspace.yaml`; Dependabot waits seven days and groups updates as security, majors and rest; `minimumReleaseAgeExclude` is for a security fix only and every entry carries a removal date; `pnpm.overrides` holds only overrides the lockfile resolves
Rejects: a dependency exact pin outside the zod and TypeScript holds; an exclusion with no removal date
Log: [2026-11-06 ranges not exact pins](../decisions/2026-11.md#2026-11-06-6121), [2026-11-08 pnpm quarantine](../decisions/2026-11.md#2026-11-08-bae7), [2026-11-08 Dependabot cooldown](../decisions/2026-11.md#2026-11-08-a83c), [2026-11-13 overrides are held by a test](../decisions/2026-11.md#2026-11-13-7fbf)

## Context

The old age check fetched abbreviated npm metadata with no time field, so it skipped every package and never flagged one. pnpm 10.34.9 resolves against full metadata and refuses a version younger than the window, for direct and transitive dependencies, before the lockfile changes. A dead override reads as a mitigation that does nothing and rewrites the next version a new dependency asks for.

## Decision

The age window is the install-time gate. An exclusion names the package and a removal date in a log bullet. An override exists when the lockfile resolves it.

## Consequences

- A security fix younger than seven days needs a dated exclusion and a log bullet.
- Dependabot pull requests no longer fail on a version the install refuses.

## Revisit triggers

- pnpm changes how `minimumReleaseAge` resolves metadata.
- The owner accepts a shorter window for security updates.

## Enforced by

- `__tests__/meta/release-age-exclusions.test.ts` fails an exclusion with no dated log entry or a passed date.
- `__tests__/ci/dependabot-config.test.ts` fails a shorter cooldown.
- `__tests__/meta/release-age-quarantine.test.ts` holds the seven day window, and `__tests__/meta/pnpm-overrides-live.test.ts` fails an override the lockfile does not resolve.
- `pnpm check:dep-pinning` and `pnpm check:dependency-vetting`.
