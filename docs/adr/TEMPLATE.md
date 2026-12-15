# NNNN. Title in the form of the decision

Date: YYYY-MM-DD
Status: Proposed | Accepted | Superseded by NNNN

## Context

The forces at play when the decision was made: the constraint, the measured fact, the cost of leaving it alone.
End with a `Sources:` line that names each work the decision rests on, by author and title.

## Decision

What is decided, in the present tense and in full sentences.
One decision per record. A second decision gets its own record.

## Alternatives

Each option weighed, with the strongest objection to the chosen one.

## Consequences

What changes for the code, the tests, the gates and the people who work here.
Name the cost as well as the gain.

## Enforced by

The gate, test, lint rule or CI check that fails when the decision is broken, named by command or path.
A part that no tool holds yet says `to be enforced in Mx` with the milestone.
A part that only review can hold says so.

## Reversibility

How to undo it, what it costs, and what evidence would show the decision is wrong (the revisit trigger).

---

Rules for this folder.

- A file is named `NNNN-title.md`. Numbers are sequential and never reused.
- An accepted record is immutable. A change of mind is a new record, and the old one gets `Status: Superseded by NNNN`. Only the status line of the old record changes.
- A decision that a gate, a locked stack line or a rejection depends on gets a record. A small product or copy decision stays a one-bullet entry in the decision log.
- A record states what no tool states. If a gate already says it, name the gate and stop.
- No em or en dash, no source comment text copied in, no provenance story: describe the mechanics as they are.
