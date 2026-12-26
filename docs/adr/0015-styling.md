# 0015. Styling is Tailwind v4 with tokens as custom properties

Date: 2026-12-15
Status: Accepted
Locks: Tailwind v4 with tokens as custom properties in `app/css/theme.css`; the palette is five hue ramps (`signal`, `carbon`, `sage`, `gold`, `coral`) read through roles; raw px lengths only as `0px` and a 1px hairline
Rejects: Style Dictionary; CSS modules; CSS-in-JS; a PostCSS plugin besides `@tailwindcss/postcss`
Log: [2026-05-18 CSS architecture lock](../decisions/2026-05.md#2026-05-18-f322), [2026-05-31 Tailwind v4 migration](../decisions/2026-05.md#2026-05-31-3875), [2026-11-19 the palette](../decisions/2026-11.md#2026-11-19-b51e), [2026-11-20 raw px lengths](../decisions/2026-11.md#2026-11-20-5cc7)

## Context

The log records global CSS locked on 2026-05-18 with CSS modules rejected, then a CSS modules migration on 2026-05-22 and a Style Dictionary pipeline on 2026-05-23. The tree holds neither today: it has no `.module.css` file and no Style Dictionary dependency. The one grep-able stylesheet surface made audits fast, and per-component scoping scattered the same rules over many files.

## Decision

Style goes through Tailwind v4 utilities and partial stylesheets, under `app/css/` or beside the code they style. A component reads a role through the typed custom property form, for example `bg-(color:--color-surface)`. One owner holds each rule. A token read by one component sits in an `@theme` block at the top of that component's stylesheet.

## Consequences

- A color, spacing or type change edits `theme.css` once.
- A new styling mechanism needs a record that supersedes this one.
- Tailwind reads class names only from the sources that `app/globals.css` lists: `app`, `components`, `features`, `design-system`, `content`, `lib`, `mdx-components.tsx` and `instrumentation-client.ts`, without `*.test.*` and `*.e2e.*` files. A new folder of published interface joins that list, or its classes get no rule.

## Revisit triggers

- Multi app reuse or a published design system package becomes in scope.
- Tailwind drops the custom property forms the roles rely on.

## Enforced by

- `pnpm lint:css-tokens` fails a primitive color outside `theme.css`, a removed ordinal name, a raw px length, a legacy `-[var(--name)]` utility and an unused `@theme` property.
- `pnpm check:css-ownership` gives each selector one owning stylesheet and holds the hero selectors in one file. A grouped base rule followed by a refinement in the same file is allowed.
- `postcss.config.mjs` lists the one plugin.
- `__tests__/meta/tailwind-sources.test.ts` fails a published file outside the listed sources, a listed path that does not exist, and a class name that reaches the compiled CSS from a test file or from outside the sources.
