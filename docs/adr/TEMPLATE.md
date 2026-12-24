# NNNN. Title in the form of the decision

Date: YYYY-MM-DD
Status: Proposed | Accepted | Superseded by NNNN | Superseded in part by NNNN
Locks: what stays fixed until a newer record supersedes this one, separated by semicolons (optional)
Rejects: what stays out, separated by semicolons (optional)
Log: links to the decision log entries it rests on, as `[label](../decisions/YYYY-MM.md#YYYY-MM-DD-xxxx)` (optional)

## Context

The forces at play when the decision was made: the constraint, the measured fact, the cost of leaving it alone.
End with a `Sources:` line that names each published work the decision rests on, by author and title. A decision that rests on the log names its entries in the `Log:` line instead.

## Decision

What is decided, in the present tense and in full sentences.
One decision per record. A second decision gets its own record.

## Alternatives

Each option weighed, with the strongest objection to the chosen one. Optional when `Rejects:` and the context already say it.

## Consequences

What changes for the code, the tests, the gates and the people who work here.
Name the cost as well as the gain.

## Revisit triggers

What evidence would show the decision is wrong, and how to undo it with what it costs.

## Enforced by

The gate, test, lint rule or CI check that fails when the decision is broken, named by command or path.
A part that no tool holds yet says `to be enforced in Mx` with the milestone.
A part that only review can hold says so.

---

Rules for this folder.

- A file is named `NNNN-title.md`. Numbers are sequential and never reused.
- An accepted record is immutable. A change of mind is a new record, and the old one gets `Status: Superseded by NNNN`. Only the status line of the old record changes.
- A decision that a gate, a locked stack line or a rejection depends on gets a record. A small product or copy decision stays a one-bullet entry in the decision log.
- `Locks:` and `Rejects:` feed the locked and rejected list of `DECISIONS.md`. Each `Log:` link must name an entry of the archive, and `pnpm check:decisions-index` fails when it does not.
- A record from 0009 on is at most 6 KB. Every record has the sections Context, Decision, Consequences, Revisit triggers and Enforced by (records 0001 to 0008 name the Revisit triggers section Reversibility).
- A record states what no tool states. If a gate already says it, name the gate and stop.
- No em or en dash, no source comment text copied in, no provenance story: describe the mechanics as they are.
