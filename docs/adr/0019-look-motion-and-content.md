# 0019. The look, the motion switch and where copy lives

Date: 2026-12-15
Status: Accepted
Locks: a pure black background with signal green for headings, accents and large text and a separate body text role; one MOTION switch is the only motion control and a first visit starts with motion on; copy lives in `content/*.ts`
Rejects: reading the operating system reduced-motion preference to start a visit; user-facing copy inline in JSX; green paragraph text
Log: [2026-05-13 two-token palette](../decisions/2026-05.md#2026-05-13-806b), [2026-10-31 motion label read the system (superseded)](../decisions/2026-10.md#2026-10-31-5a96), [2026-11-07 one MOTION switch](../decisions/2026-11.md#2026-11-07-1cf2), [2026-11-19 the palette ramps](../decisions/2026-11.md#2026-11-19-b51e)

## Context

The terminal look is the product: pure black, a signal green that WCAG AA allows for headings and large text, and a body text role for paragraphs. The owner chose to start every visit with motion on and to let one control govern it, after being told the cost: a visitor who set the system preference still sees animation until the switch is off.

## Decision

The effects (scanlines, mask, grain, beam, flicker, phosphor shadow) stay at dialed-back opacity and are all off while `body[data-motion="reduce"]`. Existing motion (typing, Matrix Rain, boot, CRT, blink) is not removed. The one exception that reads the system preference is the no-script block in `animations.css`, where no switch can load. A change to a section lands in every variant of it.

## Consequences

- Accessibility rests on the switch, the contrast gate and the motion test, not on the system preference.
- Copy edits never touch components.

## Revisit triggers

- An accessibility audit finds the default motion harmful to a measured group.
- A light theme or a third locale enters scope.

## Enforced by

- `pnpm lint:css-tokens` and `pnpm lint:contrast` hold the roles.
- `lib/motion/motion-bootstrap.dom.test.ts` holds the motion bootstrap.
- `pnpm validate-content` holds the copy files.
- `__tests__/css/motion-single-switch.test.ts` holds the one MOTION switch.
