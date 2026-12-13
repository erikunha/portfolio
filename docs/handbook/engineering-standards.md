# Engineering Standards

> Standards that live outside a single `STANDARDS.md` chapter. Root `STANDARDS.md` holds the standards and the gate behind each.

## Conventions

- **Naming.** `Foo/Foo.tsx` plus `Foo/index.ts` per component; `*.client.tsx`/`*.client.ts` or a `client` directory for client code; `*Lazy` for dynamic-import wrappers; `*Desktop/*Mobile` for dual-variant RSC; `_components`/`_lib` for route-private; `sec-*` ids for sections.
  See [`/docs/09`](../09-hidden-knowledge.md) for the full map.
- **Commit hygiene.** Conventional Commits with a mandatory feature-area scope; commit in scope blocks (one logical unit per commit); `(design-system)` commits regenerate the changelog.
- **The four-conditions rule for any fix.** State the root cause, scan for the pattern, defer no debt and verify the measured property with a before and after.
- **Smallest reasonable change.** Do not rewrite a working implementation without explicit permission. Do not change unrelated code in the same commit.
- **Reversibility.** Every architectural decision gets an ADR with a "how to undo" note.
- **AI usage.** Follow `AGENTS.md`, implement new behavior test-first and verify before claiming completion. Pre-PR review is a convention; claude-review reviews a PR only when requested with a `/claude-review` comment.
- **The gate is the spec.** Fix a red gate by reducing the measured property. Do not disable the gate or lower a threshold. The only acceptable gate-config change corrects a miswritten assertion.

## Performance and accessibility

Performance, accessibility and security apply to every change (`AGENTS.md`).
A visual change regenerates baselines before a PR.
A new interactive element passes the axe-core gate (`tests/a11y/axe.spec.ts`).
A change that trips a Core Web Vital gate gets a performance review before the PR.
The budgets are in [`/docs/08`](../08-performance-and-accessibility.md).

## Unenforced standards

Some standards rest on the author. Reading your own diff before opening the PR is one: no check reads the diff or shows that a review ran.
