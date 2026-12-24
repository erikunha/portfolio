---
paths:
  - "components/**"
  - "design-system/**"
  - "app/**/*.css"
  - "features/**/*.css"
  - "features/**/*.tsx"
  - "**/*.client.tsx"
---

# Components, design system and CSS

Path-scoped: loads only when working on these files. The gates are `check-client-naming`,
`lint:css-tokens`, `lint:contrast`, the component-docs coverage check and the axe gate.

## Before implementing a component

1. Which attributes does the consumer control (`id`, `className`, `aria-*`)? Pass them through,
   never override them.
2. Any `outline: none` on `:focus` must be `:focus-visible`.
3. Testing a query for an element: follow lesson 66 in `docs/handbook/lessons.md`.
4. Can the component render twice? A hardcoded `id` breaks the second instance.
5. A directory under `design-system/components/` needs a page with a props table at
   `app/(en)/design-system/primitives/<slug>/page.mdx` and a link to it from
   `app/(en)/design-system/components/page.mdx` (`pnpm check:component-docs`).

## CSS

- Tokens are `@theme` custom properties in `app/css/theme.css`; no raw hex in components.
- Complex patterns are named classes in `@layer components`, in the stylesheet beside their owner,
  or in an `app/css/components-*.css` partial when several owners share them. No CSS modules.
- Tailwind v4 ignores a utility whose token does not exist and says nothing, so check that the
  class resolves in the rendered page.
- A new interactive element needs a keyboard path, a visible focus state and a 44px target.
- Client files: `'use client'` modules are named `*.client.ts(x)` or live in a `client/` directory, except Next's `error.tsx` and `global-error.tsx`.
  `pnpm check:client-naming` holds this.
