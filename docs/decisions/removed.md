# Decisions removed or retitled on purpose

`docs/decisions/` is an archive. `pnpm check:decisions-index` fails when a record that is on the merge base is gone, where a record is a dated bullet or a section heading. A bullet whose title stays may have its text reworded.

To retitle, replace or remove a record on purpose, add one list line below in this form, with the anchor that the failure names and the reason: `- <anchor>: <why>`.
- 2026-12-12-5528: the title names the commit by its current id
- 2026-12-11-348b: the title names the commit by its current id
