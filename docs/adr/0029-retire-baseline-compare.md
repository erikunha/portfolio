# 0029. The baseline compare tool is retired

Date: 2026-12-25
Status: Accepted

## Context

Records 0001 and 0008 name the compiled-CSS compare and the baseline capture and commit classifier as guards for the file moves of the refactor. The moves are merged. No workflow or gate runs these three scripts, and their modules and tests are only reachable through them.

Sources: Documenting Architecture Decisions, Michael Nygard.

## Decision

The `baseline:capture`, `baseline:compare` and `baseline:classify` scripts, their modules and their tests are removed. This supersedes in part 0001 (the compiled-CSS compare as a move guard) and 0008 (the three commands under Enforced by, and the baseline compare output as pull request evidence). `check:baseline-docs`, `check:route-table` and `route-js-check` stay.

## Consequences

A later large move of files has no byte-for-byte compare against a baseline. The doc script check accepts the three retired names inside `docs/adr/` only, so the old records stay unedited.

## Revisit triggers

A new move of many files that the remaining gates cannot guard. Restore the scripts from git history and supersede this record.

## Enforced by

`pnpm check:dead-code` and `pnpm check:doc-drift`.
