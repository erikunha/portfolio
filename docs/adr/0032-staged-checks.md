# 0032. Check the staged change locally and the full pull request in CI

Date: 2026-12-29
Status: Accepted
Locks: Local checks follow staged changes and indirect effects. GitHub Actions owns full qualification.
Log: [Local checks](../decisions/2026-12.md#2026-12-29-f323)

## Context

A commit can contain part of a file. Running tests on the working copy can hide a regression or blame an unrelated edit. Repeating the entire pipeline locally delays feedback even for an isolated change.

## Decision

The commit hook materializes the Git index in a temporary repository. It shares installed dependencies and reads Git objects from the source repository. Its own index and working files are disposable. The hook checks formatting, scans staged secrets and runs changed Vitest files and tests that import the changed modules. It rejects results if the original index tree or HEAD changes.

The author checks effects outside the import graph and records the additional evidence in the PR. The push hook protects the destination and branch name and checks whitespace in each pushed range. GitHub Actions checks the combined revision before merge.

## Alternatives

Using staged filenames with working files is cheaper but cannot establish which version passed. Running every policy test on each edit covers more file readers at the cost of unrelated work.

## Consequences

A stylesheet, a deleted module or a file read at runtime can have no related test in the import graph. A dependency change also needs a matching installation. The author checks these cases explicitly. A local pass says nothing about coverage or hosted results.

## Revisit triggers

If a class of missed failures recurs, add a targeted rule with a regression test. Restoring the broader push diagnostic trades faster commits for longer pushes.

## Enforced by

`__tests__/meta/pre-commit-hook.test.ts` and `__tests__/meta/pre-push-hook.test.ts` exercise the hooks. `scripts/__tests__/staged-tree.test.ts` and `scripts/__tests__/staged-tests.test.ts` cover isolation and selection. Review checks the additional evidence under [Done means verified](../../AGENTS.md#done-means-verified).
