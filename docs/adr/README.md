# Architecture decision records

A record states one standing decision, its alternatives, how it is enforced and how to undo it. Start from [TEMPLATE.md](./TEMPLATE.md).
Small product and copy decisions stay as one bullet in `DECISIONS.md`.

| No. | Decision | Status |
| --- | --- | --- |
| [0001](./0001-feature-folders-and-shared-kernel.md) | Code is organised in feature folders around a small shared kernel | Accepted |
| [0002](./0002-dependency-rule.md) | Dependencies point one way, and a tool enforces the direction | Accepted |
| [0003](./0003-test-tiers-and-test-doubles.md) | Tests are tiered by what they touch, and doubles sit only at the system edge | Accepted |
| [0004](./0004-decision-record-format.md) | One decision, one immutable record, superseded by link | Accepted |
| [0005](./0005-gate-manifest.md) | Every gate is registered once in a manifest, with a seeded violation | Accepted |
| [0006](./0006-function-limits-and-code-quality-rules.md) | Functions are small, modules are deep, and a style rule exists only when a tool holds it | Accepted |
| [0007](./0007-quality-bar.md) | Quality decides when quality and delivery speed conflict | Accepted |
| [0008](./0008-milestones-and-integration-branch.md) | The refactor ships as ordered milestones on an integration branch | Accepted |
