# 0002. Dependencies point one way, and a tool enforces the direction

Date: 2026-12-15
Status: Superseded in part by 0026 (`server-only`, documentation imports and the report script) and 0028 (route composition and design system folder imports)

## Context

Five Biome `noRestrictedImports` overrides and `__tests__/meta/layer-direction.test.ts` hold the layer direction today. They cover `lib`, `content` and `design-system`. They say nothing about features, because features do not exist as folders yet (see 0001). A cycle check (`noImportCycles`) runs at error and finds no cycle.

Two things make a plain "warn first" rollout impossible. `pnpm check` runs Biome with `--error-on-warnings`, so a rule at warn level still fails the gate. And a markdown rule that no tool reads drifts.

One more fact shapes the rule: `SiteHome` composes the ask and contact features, so a composition root must exist above them.

Sources: Martin (Clean Architecture: the dependency rule, Acyclic Dependencies Principle, Stable Dependencies Principle), bulletproof-react, Böckeler (Maintainability sensors: dependency rules replace a markdown guide), Abramov (React for Two Computers), Next.js docs (Server and Client Components), Fowler (Branch By Abstraction), Ousterhout (A Philosophy of Software Design: information hiding).

## Decision

The import direction, from the bottom up:

1. `lib`, `content` and `design-system` import nothing above them.
2. `components` imports those three.
3. A feature imports those four and never another feature.
4. `app` imports anything. Only `app/_composition` composes several features.
5. `evals`, `scripts` and `tests` sit outside the shipped graph.

Inside a feature:

- `server/` modules import `server-only` and no React.
- `wire/` and `model/` are pure: no I/O, no React.
- A client file ends in `.client.ts(x)`, and a client file is a leaf of the server graph.
- `ai` and `@ai-sdk/*` are imported only under `features/ask/server` and `evals`. One seam holds the SDK, and the route handler is a thin adapter.

Across the tree:

- No import cycles.
- No multi-module barrel in a feature. `design-system/index.ts` is the one public barrel, and code outside the design system imports through it.
- An import that climbs two or more levels uses the `@/` alias, so a moved file does not change its importers.
- A framework or SDK is a detail behind one seam.

The rollout uses a ratchet, not a warning. A report script counts every edge that breaks these rules and compares the count with a committed number that may only fall. When the count reaches zero the rules become Biome `noRestrictedImports` overrides at error and the report script is removed. If a rule cannot be written as an override or a GritQL plugin, a small check joins the existing import-closure script. A second linter is not added.

## Alternatives

- ESLint boundaries or dependency-cruiser. Rejected: the stack locks Biome, and Biome already holds the layer rules.
- A written rule in `STANDARDS.md` only. Rejected: prose drifts, and only a tool fails a build.
- Biome rules at warn during the rollout. Rejected: `--error-on-warnings` turns warn into error, so the rollout would block every commit.

The strongest objection: Biome overrides cannot express every graph rule. The fallback is the import-closure script, not a new tool.

## Consequences

- A new cross-feature need becomes a move down into `lib`, `components` or `design-system`, or a composition in `app/_composition`.
- Client-only code cannot leak into a server module, and a server module cannot be imported from a client file.
- The count of rule-breaking edges is a committed number. A change that raises it fails review.
- Each rule needs a seeded import that fails it.

## Enforced by

- Existing: Biome `noImportCycles` and the `noRestrictedImports` overrides in `biome.json` (`pnpm check`), and `__tests__/meta/layer-direction.test.ts`, which fails when an override stops firing.
- `pnpm check:ratchet` holds the boundary report counts at zero, `scripts/boundaries/biome-plugin.mjs` reports the same imports at error in `pnpm check`, and `noRestrictedImports` in `biome.json` holds the `@/` alias rule.
- `pnpm check:client-naming` holds the client suffix or a `client/` directory, and `pnpm check:baseline-docs` checks the generated client-boundary inventory.
- No tool holds a `server-only` import in every `server/` module.

## Reversibility

Each rule is a configuration entry and can be removed alone. A rule that blocks a real need is replaced through a new record, not by an ignore entry. The ratchet rule is revisited if a needed rule cannot be written in Biome or in the import-closure script.
