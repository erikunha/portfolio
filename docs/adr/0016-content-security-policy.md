# 0016. The content security policy keeps inline scripts and reports before it tightens

Date: 2026-12-15
Status: Accepted
Locks: `script-src 'self' 'unsafe-inline'` in production; a Report-Only probe beside the enforced policy; `/api/csp-report` as the one violation sink
Rejects: nonce based CSP through middleware; hash based CSP without a post-build step that does not exist
Log: [2026-05-15 unsafe-inline kept](../decisions/2026-05.md#2026-05-15-6943), [2026-05-23 hash CSP deferred](../decisions/2026-05.md#2026-05-23-da53), [2026-12-04 reaffirmed](../decisions/2026-12.md#2026-12-04-569b)

## Context

React 19 and Next emit inline scripts whose content varies per build (the flight payload and hydration), and the motion bootstrap must run before paint. A nonce needs a middleware on every request and costs latency. A hash needs a post-build pass over every generated page. The site has no user generated content, so the XSS surface is small.

## Decision

The enforced policy keeps `'unsafe-inline'` for scripts. A stricter directive ships first in the Report-Only probe, with its violations written to the sink, and moves to the enforced policy only after a clean window.

The window is read from the daily counter `csp:report:<day>` and is 14 valid days. A day is valid when its `reports` field is below 500, because a day at the cap may have lost a real violation. After 14 valid days, `script-src-attr` and `style-src-elem` join the enforced policy when they have no `report` violation of kind `inline` or `own-host`. Otherwise the directive is fixed, or it leaves the probe in the same change.

## Consequences

- An inline script is allowed, so the review of any new inline script is the control.
- The probe measures the stricter policy without risk to a visitor.

## Revisit triggers

- An untrusted HTML sink, a third party script, or Next SRI that covers the inline flight scripts appears.
- The counter holds 14 valid days.

## Enforced by

- `__tests__/api/proxy-csp.test.ts`, `__tests__/api/csp-report-only.test.ts`, `app/api/csp-report/route.sink.test.ts`, `lib/errors/csp-violation.test.ts` and `tests/e2e/contracts/csp-inline-surface.spec.ts`.
