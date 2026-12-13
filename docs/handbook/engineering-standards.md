# Engineering Standards

> Standards that live outside a single `STANDARDS.md` chapter. The canonical source is root `STANDARDS.md`.

The standards and the gate behind each are in root `STANDARDS.md`.

## Implicit standards made explicit

These are not in a single chapter but are consistently enforced by practice and gates:
- **Naming.** `Foo/Foo.tsx` + `Foo/index.ts` per component; `*.client.tsx`/`*.client.ts` or a `client` directory for client code; `*Lazy` for dynamic-import wrappers; `*Desktop/*Mobile` for dual-variant RSC; `_components`/`_lib` for route-private; `sec-*` ids for sections. (See [`/docs/09`](../09-hidden-knowledge.md) for the full map.)
- **Commit hygiene.** Conventional Commits with a mandatory feature-area scope; commit in scope blocks (one logical unit per commit); `(design-system)` commits regenerate the changelog.
- **The four-conditions rule for any fix.** Root cause stated, pattern scan complete, no deferred debt, measured property verified (cite before/after).
- **Smallest reasonable change.** Never rewrite a working implementation without explicit permission; never change unrelated code in the same commit.
- **Reversibility.** Every architectural decision gets an ADR with a "how to undo" note.
- **AI usage.** Follow `AGENTS.md`, implement new behavior test-first and verify before claiming completion. Pre-PR review is a convention; claude-review reviews a PR only when requested with a `/claude-review` comment.
- **The gate is the spec.** A red gate is fixed by reducing the measured property, never by disabling the gate or lowering a threshold. Acceptable gate-config changes are limited to correcting a genuinely-miswritten assertion.

## Performance and accessibility as standing constraints

Performance, accessibility, and security are explicitly "implicit on every change, not separate phases" (`AGENTS.md`). In practice: a visual change regenerates baselines before a PR; a new interactive element passes the axe-core gate (`tests/a11y/axe.spec.ts`); a change that trips a Core Web Vital gate gets a performance review before the PR. The budgets are in [`/docs/08`](../08-performance-and-accessibility.md).

## What "no enforcement" looks like

A few standards are honor-system by acknowledgment, and they are labeled as such rather than pretended to be enforced. The clearest example is reading your own diff before opening the PR: no check reads the diff, and nothing checks that a review ran. Naming these boundaries explicitly is itself a standard.
