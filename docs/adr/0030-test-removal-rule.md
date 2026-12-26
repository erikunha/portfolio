# 0030. A test assertion is removed only under a written rule

Date: 2026-12-25
Status: Accepted

## Context

Tests repeat `content/` sentences, and nothing says when a test is redundant.

Sources: Beck (Test Desiderata), Just et al. (FSE 2014).

## Decision

Supersedes in part 0007 (no removal without replacement) and 0003 (a ledger row per overlap). Other removals need a named behavioural replacement.

**Terms.** Unit: one `expect`, even in loops or helpers; an `it.each` row is a case. Subject: what the case renders or calls, its production imports and the `content/` they read. Possible failure: a production change that fails it. Visible: text, role, name, value, presence.

**First, literals.** Outside the owner file, visible text equal to a whole `content/` field the subject renders (or their concatenation) becomes the field, in an earlier commit. Fragments, regexes and wire values stay, except a fragment that embeds `errors.requestFailed` or `errors.retryUnavailable`: build it from the fields it holds, losing no character it asserted. Call a function field with the same arguments, unless it branches: `content/` is not mutated.

**Steps.** First match decides; in doubt, keep.

1. Keep cases in `tests/`, `*.e2e.ts`, `*.property.test.ts` or `*.redis.test.ts`, type assertions, and cases that read disk, even indirectly.
2. Keep the owner's assertion of its table row.
3. Remove what cannot fail:
   - (a) guaranteed by an earlier statement of the case, with no user action or awaited effect between. `getBy*` and `findBy*` guarantee existence and the queried role or name, never `toBeVisible`. A lone `expect(getByText(x)).not.toBeNull()` is not this;
   - (b) `not.toBe(y)` after `toBe(x)` on one value, no action between;
   - (c) a constant compared with itself, not through the subject;
   - (d) absent text, class or test id no subject branch or import renders: `git grep -F` non-test `app components features lib content design-system`, open hits. Never for step 5 attributes, data that must not leak, `not.toHaveBeenCalled` or an owned ban.
4. Of duplicates (same observable, boundary, state) keep one.
   - Observable: same node or value, property, and expected source, whatever the query. On DOM nodes `not.toBeNull`, `toBeTruthy` and `toBeInTheDocument` are one matcher. A weaker matcher (`toContain`, not `toBe`) is no duplicate.
   - Boundary: screen, `fetch` body, call made, function or hook return.
   - State: the deciding code reads equal values. Different inputs differ, even in one branch.
   - Keep the one mounting least (function, hook, child, parent), then in `it.each`, then first by file and position.
5. Keep `role`, `aria-*`, `alt`, `href`, `target`, `rel`, `id`, `for`, `lang`, `tabindex`, `type`, `name`, `method`, `action`, `formmethod`, `required`, `disabled`, `maxLength`, `autocomplete`, presence of `a`, `button`, `form`, `input`, `select` or `textarea`, HTTP headers, redaction and abuse limits.
6. Remove unread markup: class, tag, hierarchy or `data-*` equal in every state (changing ones go to 7). Readers: `*.css` selectors, production code (`querySelector`, `closest`, `matches`, `dataset`), Tailwind, and for `data-testid` also `*.e2e.ts` or `tests/`. Other test selectors are not. Keep the only proof of count or order of a `content/` list until a role and name assertion replaces it.
7. Remove what only a mock or fixture change fails.
8. Keep the rest.

Assertions in `waitFor` stay; a lone `await findBy*` is none. A case left without `expect` goes only if all its queries are step 4 duplicates, else its last assertion stays.

**Merge** then, losing none: cases differing only in data become `it.each`; files of a unit merge only with equal `vi.mock`, `vi.doMock` and `resetModules`.

**Accept** a batch if `mutants:compare <base> <scope>` and `faults:run compare` say `held`: [all was measured](../07-workflows.md#measured). `<base>` precedes the removals; the scope is the module and each production file the changed tests run. A file with no mutant run, or one unmeasured, gets only faults; a run may miss some, not all. List faults from production code before classifying, and only add: one edit per rendered text, contract attribute, unused-return call, hidden value and read `data-*` or class. Stryker skips JSX text and attributes. A step 4-7 removal naming what no fault touches adds it to both runs.

**Numbers.** Coverage finds untested code, survivors weak assertions. The score is no target; no threshold changes.

## Worked examples

- Keep: four invalid emails (other inputs); `submit.tagName` is `BUTTON` (5: a `div` can take its role); `querySelector('form')` null after sending (5, unless duplicate); `getByText('Erik Cunha')`, as `linksContent.profile.name`.
- Use fields for the privacy paragraph (owner proves no screen) and `expect(getByText('✓ message sent')).not.toBeNull()` (only 4 removes it).
- Remove: a null `.ref-chip` in the receipt (3d); both alert checks of the failure sentence (in the `502-generic` table); the second pre-submit `queryByRole('alert')` null and its empty case (4).
- Remove the form's panel focus check (the child decides) and the second same `href` check in `ContactResult`; a `linksContent` one differs in source.
- `IdentityCard` renders no `chegando`, imports no `Badge`: remove that case (3d). Its `img` keeps `alt=""` (the role implies none) and loses not-null.

## Contract text

Text whose change is a decision, in both languages. No row, no contract. A new one needs a row and owner assertion before copies leave.

| Text | Owner |
| --- | --- |
| Short privacy notices (contact, assistant) and periods | `content/privacy.test.ts` |
| Public name, title, profile meta description | `__tests__/content-single-source.test.ts` |
| Home meta description prefix and length | `app/(en)/meta-description.test.ts` |
| Machine-read facts (`llms.txt`, `agent.json`, JSON-LD) | `__tests__/identity-consistency.test.ts` |
| Contact wire fields, codes, values | `tests/support/contact-contract-vectors.ts` |
| Contact name label `$ name:` | `content/contact-copy.test.ts` |
| Contact email label `$ email:` | `content/contact-copy.test.ts` |
| Contact message placeholder | `content/contact-copy.test.ts` |
| Contact email placeholder and example `you@company.com` | `content/contact-copy.test.ts` |
| Contact submit label `EXECUTE_SEND` | `content/contact-copy.test.ts` |
| Reply window after a send, `Reply within 2 working days.` | `content/contact-copy.test.ts` |
| Faster route lead, `Faster:` | `content/contact-copy.test.ts` |
| Faster route link, `message on LinkedIn` | `content/contact-copy.test.ts` |
| Kept text line, `Your text is still here.` | `content/contact-copy.test.ts` |
| Retry line, `Retry, or email` | `content/contact-copy.test.ts` |
| Every other contact copy string | `content/contact-copy.test.ts` |
| Sending label `SENDING...` | `ContactForm.locale-and-server-message.test.tsx` |
| Unconfirmed send | `content/contact-rules.test.ts` |
| Unconfirmed save | `ContactForm.delivery.test.tsx` |
| Delivered and saved titles, saved message | `features/contact/server/contact-queued-copy.test.ts` |

## Consequences

An accidental reword shows only in `content/` diffs and visual baselines.

## Revisit triggers

A defect a removed assertion would catch: revert. Readers agreeing on under 18 of 20: fix the rule.

## Enforced by

Both proofs, `pnpm check:ratchet`; review holds verdicts.
