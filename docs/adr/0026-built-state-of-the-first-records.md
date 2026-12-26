# 0026. The code decides where the first records and the build differ

Date: 2026-12-23
Status: Superseded in part by 0028 (how client code is kept out of `server/` folders)
Locks: the ask budget refuses the call when Redis is down; the site frame and the chrome live in `app/_composition` and `features/chrome`; Dependabot opens no version pull request

## Context

An audit compared every record with the code. Nine records state a detail that was built another way or was decided again later. A reader who trusts the record gets a wrong answer, and the wording of a record is not edited.

## Decision

Each line replaces the named detail and nothing else in that record.

- **0001.** The MCP tools live in `lib/agent`, not in a feature folder. The design system stylesheet is `app/css/design-system.css`. `features/links/ui/client/` stays as a folder, and its component files carry the `.client.tsx` marker.
- **0002.** Not every module of a `server/` folder imports `server-only`; the import direction rules keep client code out of these folders. A documentation page of the design system may import a component by its path. The boundary report script stays as the ratchet that counts edges.
- **0003.** The Playwright projects are browsers and their component twins, and tags choose the specs of each one. CI retries twice, and a pass on a retry still fails the run.
- **0005.** A gate row holds a remediation text instead of a sentence on the property. A gate without a seeded violation states the reason in `fixtureGap`. Each static check is its own command.
- **0006.** `turbopackIgnore: true` is an allowed directive.
- **0008.** The integration branch and the tag are gone after the squash. A bisect stops at the squash commit.
- **0012.** When Redis is down, the budget refuses the call with a 503 and logs the error. No model call starts without a reservation.
- **0020.** Dependabot also groups the AI SDK and Vitest packages, and its limit of open version pull requests is zero. A person raises the version updates.
- **0022.** The chrome lives in `features/chrome`.

## Alternatives

Editing the nine records would hide what was decided at the time. Changing the code to match them would undo later decisions, and for the ask budget it would remove the spending limit during an outage.

## Consequences

The status of each record names this one. A later audit adds a new record and leaves this one as it is.

## Enforced by

`features/ask/server/budget.test.ts` holds the budget refusal. `scripts/gates/check-comments.ts` holds the directive list, `scripts/gates/manifest.ts` the shape of a gate row and `playwright.config.ts` the projects. No tool holds the other lines.

## Revisit triggers

Revisit when an audit finds a record that the code contradicts again.
