# Architecture decision records

A record states one standing decision, its alternatives, how it is enforced and how to undo it. Start from [TEMPLATE.md](./TEMPLATE.md).
Small product and copy decisions stay as one bullet in the month file of `docs/decisions/`. `DECISIONS.md` is the generated index of both; its locked and rejected list is built from the `Locks:` and `Rejects:` lines of accepted records.

| No. | Decision | Status |
| --- | --- | --- |
| [0001](./0001-feature-folders-and-shared-kernel.md) | Code is organised in feature folders around a small shared kernel | Superseded in part by [0026](./0026-built-state-of-the-first-records.md), [0028](./0028-module-boundaries.md) and [0029](./0029-retire-baseline-compare.md) |
| [0002](./0002-dependency-rule.md) | Dependencies point one way, and a tool enforces the direction | Superseded in part by [0026](./0026-built-state-of-the-first-records.md) and [0028](./0028-module-boundaries.md) |
| [0003](./0003-test-tiers-and-test-doubles.md) | Tests are tiered by what they touch, and doubles sit only at the system edge | Superseded in part by [0026](./0026-built-state-of-the-first-records.md) and [0030](./0030-test-removal-rule.md) |
| [0004](./0004-decision-record-format.md) | One decision, one immutable record, superseded by link | Superseded in part by [0009](./0009-decision-log-layout.md) |
| [0005](./0005-gate-manifest.md) | Every gate is registered once in a manifest, with a seeded violation | Superseded in part by [0026](./0026-built-state-of-the-first-records.md) |
| [0006](./0006-function-limits-and-code-quality-rules.md) | Functions are small, modules are deep, and a style rule exists only when a tool holds it | Superseded in part by [0026](./0026-built-state-of-the-first-records.md) |
| [0007](./0007-quality-bar.md) | Quality decides when quality and delivery speed conflict | Superseded in part by [0030](./0030-test-removal-rule.md) |
| [0008](./0008-milestones-and-integration-branch.md) | The refactor ships as ordered milestones on an integration branch | Superseded in part by [0024](./0024-refactor-delivery.md), [0026](./0026-built-state-of-the-first-records.md) and [0029](./0029-retire-baseline-compare.md) |
| [0009](./0009-decision-log-layout.md) | The decision log is monthly archives and one generated index | Accepted |
| [0010](./0010-stack-lock.md) | The stack is locked | Superseded by [0027](./0027-stack-lock-typescript-7.md) |
| [0011](./0011-hosting-and-services.md) | Hosting and third-party services are Vercel, Upstash, Resend and the AI Gateway | Accepted |
| [0012](./0012-ask-endpoint-model-and-cost.md) | The ask endpoint has one model, a cost cap and a kill switch that fails safe | Superseded in part by [0026](./0026-built-state-of-the-first-records.md) |
| [0013](./0013-rendering-model.md) | Pages are static server components, and client islands are the exception | Accepted |
| [0014](./0014-performance-budgets.md) | Budgets are enforced by gates and never lowered to merge | Accepted |
| [0015](./0015-styling.md) | Styling is Tailwind v4 with tokens as custom properties | Accepted |
| [0016](./0016-content-security-policy.md) | The content security policy keeps inline scripts and reports before it tightens | Accepted |
| [0017](./0017-visitor-privacy.md) | Visitor data is hashed for limits and never stored with an address | Accepted |
| [0018](./0018-scope-and-rejected-technologies.md) | Scope stays small, and these technologies stay rejected | Accepted |
| [0019](./0019-look-motion-and-content.md) | The look, the motion switch and where copy lives | Accepted |
| [0020](./0020-dependency-intake.md) | A new dependency version waits seven days, and overrides must resolve | Superseded in part by [0026](./0026-built-state-of-the-first-records.md) |
| [0021](./0021-source-and-repository-hygiene.md) | Source is bare, and the repository tracks only what it uses | Accepted |
| [0022](./0022-site-frame-composed-in-app.md) | The site frame is composed in app, and features export shell-less pages | Superseded in part by [0026](./0026-built-state-of-the-first-records.md) |
| [0023](./0023-refactor-batches.md) | A milestone can span independently verified pull requests | Superseded by [0024](./0024-refactor-delivery.md) |
| [0024](./0024-refactor-delivery.md) | Direct refactor commits and one final pull request | Accepted |
| [0025](./0025-rate-limit-fallback.md) | Contact and ask keep a limit when the shared limiter is down | Accepted |
| [0026](./0026-built-state-of-the-first-records.md) | The code decides where the first records and the build differ | Superseded in part by [0028](./0028-module-boundaries.md) |
| [0027](./0027-stack-lock-typescript-7.md) | The stack is locked, with TypeScript 7 as the compiler | Accepted |
| [0028](./0028-module-boundaries.md) | Features never import app, and client files never reach server folders | Accepted |
| [0029](./0029-retire-baseline-compare.md) | The baseline compare tool is retired | Accepted |
| [0030](./0030-test-removal-rule.md) | A test assertion is removed only under a written rule | Accepted |
| [0031](./0031-browser-router.md) | Only the browser build uses the smaller Next.js router | Accepted |
| [0032](./0032-staged-checks.md) | Check the staged change locally and the full pull request in CI | Accepted |
| [0033](./0033-github-city-snapshots.md) | The GitHub totals and the canvas share one public snapshot | Accepted |
| [0034](./0034-on-demand-islands.md) | Load the shell and contact form when a visitor approaches or uses them | Accepted |
