# 0023. A milestone can span independently verified pull requests

Date: 2026-12-19
Status: Superseded by 0024
Log: [Refactor plan](../decisions/2026-12.md#2026-12-19-5535)

## Context

A shared test helper can be verified before every consumer migrates. Waiting for all migrations ties the helper's review and rollback to unrelated test suites.

## Decision

This record supersedes the one-pull-request-per-milestone rule in [0008](./0008-milestones-and-integration-branch.md). Its other controls still apply.

Start a short branch from the verified tip of `refactor/whole-codebase` for each batch. Keep changes that must land together in one batch. Each pull request names its milestone, acceptance check and remaining work. The integrator merges one reviewed batch at a time after CI and Argos pass. Verify the resulting tree before starting the next batch.

## Alternatives

One pull request per milestone simplifies rollback when changes share an invariant. Use that form whenever a partial migration would leave a broken contract.

## Consequences

Each batch can be reverted independently. The last pull request links the earlier batches and shows the combined milestone checks. Only the owner merges the final pull request into `main`.

## Revisit triggers

Combine dependent changes if reverting one batch would break another. Reconsider the split if the combined checks expose failures that individual checks miss.

## Enforced by

CI checks each pull request. Review verifies the base, scope, combined evidence and rollback under [the milestone plan](../plans/whole-codebase-refactor.md).
