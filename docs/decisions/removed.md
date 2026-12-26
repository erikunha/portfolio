# Decisions removed or retitled on purpose

`docs/decisions/` is an archive. `pnpm check:decisions-index` fails when a record that is on the merge base is gone, where a record is a dated bullet or a section heading. A bullet whose title stays may have its text reworded.

To retitle, replace or remove a record on purpose, add one list line below in this form, with the anchor that the failure names and the reason: `- <anchor>: <why>`.
