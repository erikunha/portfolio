# Security Policy

## Supported versions

This is one continuously deployed web application. Only the current `main` branch (live at erikunha.dev) is supported; there are no released versions or backports.

## Reporting a vulnerability

Do not open a public issue for security problems.

Report privately by email: erikhenriquealvescunha@gmail.com with `SECURITY` in the subject. The same contact is published at `/.well-known/security.txt`.

GitHub private vulnerability reporting is the second private channel: the repository's **Security → Report a vulnerability** tab, also listed as a `Contact` in `/.well-known/security.txt`.

Please include a description of the issue, the affected URL or code path, reproduction steps or a proof of concept, and the impact you believe it has. If you have a suggested fix, include it.

What to expect: an acknowledgement within a few days, a severity assessment, and a fix or mitigation for confirmed issues as quickly as one maintainer can manage. You are credited in the fix unless you prefer to stay anonymous. Give a reasonable window for a fix before any public disclosure.

## Scope

In scope: the deployed site and its API routes (`/api/*`), the build and CI configuration, and the dependency supply chain.

Out of scope: findings that require a compromised maintainer machine or account, denial of service through raw request volume, best-practice suggestions with no demonstrated impact, and reports generated solely by automated scanners without a working proof of concept.

## Security posture

CI enforces most of these on every change.

- **Secret scanning**: `gitleaks` runs as a pre-commit hook and in CI, where the binary is checksum pinned. A fixture test proves the scanner fires. GitHub push protection refuses a push that holds a known secret.
- **Static analysis**: Semgrep and GitHub CodeQL run in CI, and a pull request into `main` needs the CodeQL check.
- **Dependency review**: a dependency-review gate runs on pull requests, and GitHub alerts the owner to a vulnerable dependency already on `main`. Dependencies use caret or tilde ranges and install with a frozen lockfile in CI. Tilde is mandatory for the listed framework packages, and `scripts/gates/check-dep-pinning.ts` rejects exact pins for stable versions.
- **Supply chain**: pnpm installs a new version only seven days after its release (`minimumReleaseAge`). CI runs `pnpm audit` and a publish-trust check when the lockfile changes.
- **Headers**: the Content Security Policy and every other security header are static headers from `next.config.ts`. No request-time function sits in front of the routes.
- **CSP reports**: the policy reports to `/api/csp-report`, which logs one bounded, sanitised line per violation, at most ten per report request.
  `Content-Security-Policy-Report-Only` holds `connect-src 'self'`, `script-src-attr 'none'`, `style-src-elem 'self'`, `style-src-attr 'unsafe-inline'` and the reporting directives.
  It measures whether the analytics host can leave the `connect-src` allowlist and whether inline handler attributes and `<style>` elements can be refused.
  The enforced policy still allows inline script elements and style attributes, and `'unsafe-inline'` stays on `script-src`.
- **Other headers**: `Permissions-Policy` denies camera, microphone, geolocation, payment, USB, serial and topics. HSTS sets two years with subdomains and carries no preload token. Build assets under `/_next/static` carry `Cross-Origin-Resource-Policy: same-origin`. Every response sets `Cross-Origin-Opener-Policy: same-origin`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.
- **API boundary**: in the routes built on `defineHandler`, rate limiting and Zod validation run before any handler logic. Every request through the shared wrappers logs one event with no IP, body or query string.
- **Privacy**: stored ask and contact records hold no IP hash. The hash is a short-lived rate-limit and duplicate-question key. The ask preflight also writes it as `ipHash` to the log line of a request it rejects or refuses, which stores no question. No log line holds it together with the request id of a stored question.
- **Field vitals**: `/api/vitals` stores LCP, INP and CLS timings per route class, locale, device class and release in a weekly Redis list with a 21-day TTL.
  It also keeps per-day counts of kept page views and automated loads in a `vitals:day:<yyyy-mm-dd>` hash with the same TTL.
  Beside the measurements, the client sends `firstOfView: true` on the first beacon of a page view, and an automated load sends only `{"automated":true}`.
  A record holds no IP, hash, user agent, timestamp, query string, URL, selector, class name or text.
  The element is an allow-listed tag and section id, and anything else is `other`.
  The IP hash only keys the rate limiters.
- **Client errors**: `/api/log` keeps one record per release, day and error fingerprint, plus the latest report, with a 7-day TTL, and counts the repeats. A daily cron mails the new and the noisy fingerprints that carry no origin tag.
- **Forget endpoint**: anyone who holds one request id can delete the whole conversation it belongs to, and the stored contact message that has that id.
  Request ids are random v4 UUIDs.
  Responses never reveal whether an id exists, and the route is rate limited per IP.
  The server accepts the client-chosen conversation id only as a UUID, lower-cases it and writes the conversation index itself, so a client cannot write to it directly.
- **Assistant history**: the earlier turns of a conversation come from the server's own records, never from the request, so a client cannot write what the assistant said.
  Whoever holds a conversation id can continue that conversation, and so can have the assistant repeat what was asked in it. The id is a random v4 UUID, stays in the visitor's tab, and no response or log line carries it.
  Earlier messages are data: the input guard reads them with the new one, and the output guard starts from the earlier answers.
- **Contact file**: `/.well-known/security.txt` publishes the reporting contact.
- **Secrets**: no credentials live in the repository. Every credential is an environment variable provided at deploy time.
