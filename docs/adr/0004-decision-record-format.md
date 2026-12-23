# 0004. One decision, one immutable record, superseded by link

Date: 2026-12-15
Status: Superseded in part by 0009 (the log and index paths)

## Context

`DECISIONS.md` is about 1.6 MB with over 1,000 bullets, and single lines reach 12,000 characters. It is excluded from Biome. The repository rules tell every contributor to check it before proposing anything, and nobody can read it whole. An answer to "was X rejected?" costs the whole file.

The one-bullet form suits small product and copy decisions. It does not suit a standing decision that a gate, a locked stack line or a rejection depends on: such a decision needs room for alternatives and a named enforcement.

Two homes for decisions can drift, and one file per bullet would add over a thousand files. Documentation sprawl is a known failure mode.

Sources: Nygard (Documenting Architecture Decisions), Fowler (Architecture Decision Record), Thoughtworks Technology Radar Vol 35 (documentation sprawl in Caution).

## Decision

There are two kinds of record.

1. **ADR.** A standing architectural decision gets `docs/adr/NNNN-title.md` from `docs/adr/TEMPLATE.md`: Title, Date, Status, Context, Decision, Alternatives, Consequences, Enforced by, Reversibility. The target is about 40 to 60 ADRs, and at most 80.
2. **Log bullet.** A small product or copy decision keeps the one-bullet form: date, decision, reversibility note.

Rules for both.

- A record is immutable. A change of mind is a new record that names the old one, and the old one is marked superseded by link. Historical wording is never edited.
- A record holds only what no tool states. If a gate already says it, the record names the gate and stops.
- A record names its enforcement: the command or test that fails when the decision is broken, or `to be enforced in Mx`.
- Every ADR cites its sources by author and title.

The log moves from one file to monthly files, `docs/decisions/log/YYYY-MM.md`, with every bullet's wording untouched. One generated file, `docs/decisions/INDEX.md`, lists every ADR and every log bullet with date, area, status and reversibility. It also carries a short list of what is locked and what is rejected. The index is at most 60 KB. A reader answers "was X rejected?" from the index plus one record of at most 6 KB.

Until the log moves, `DECISIONS.md` stays the log and carries one bullet that points to these ADRs.

## Alternatives

- Keep one file. Rejected: the cost of one answer stays 1.6 MB.
- One ADR per decision for the whole history. Rejected: it creates over a thousand files and a second copy of every bullet.
- Monthly split and index only, with no ADRs. Kept as the fallback: if the index passes 60 KB or more than 80 ADRs are needed, only the split and the index ship.

The strongest objection: two homes can drift. The index reads both from one generator and fails when it is stale, so a reader never has to search two places.

## Consequences

- The `decisions:index` generator reads both the log files and `docs/adr/`. Its `--check` mode fails when an entry is missing from the index.
- `AGENTS.md`, `STANDARDS.md` chapter 10 and the Biome exclusion change in the same commit that moves the log.
- A new standing decision costs a file. A small decision costs a bullet.

## Enforced by

- Existing: `pnpm check:decisions-index` (the index of `DECISIONS.md` is current), `pnpm check:no-dashes` and `pnpm check:doc-drift`.
- To be enforced in M6: the generator reads the monthly files and the ADRs, the index size limit, a check that every dated bullet of the old log appears unedited in a monthly file, an ADR template check on `docs/adr/`, and a failure when an entry is missing from the index.

## Reversibility

The monthly files concatenate back into one file in date order, and the ADRs stay as records. The decision is wrong if the index passes 60 KB or more than 80 ADRs are needed. Then only the monthly split and the index remain.
