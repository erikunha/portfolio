# 0033. The GitHub totals and the canvas share one public snapshot

Date: 2026-12-29
Status: Accepted
Locks: The GitHub section names the edition it renders. The canvas requests that exact edition.
Log: [GitHub city](../decisions/2026-12.md#2026-12-27-00a0)

## Context

A visitor can scroll to the city after the daily refresh. If the canvas then fetches the latest pull requests, its buildings can disagree with the totals already on the page. Embedding every record in the page also charges visitors who never reach the city.

## Decision

The server renders the figures and passes the closing date and a content digest as one version. The canvas requests that version at `/api/city/[version]`. A second publication on the same day can have a different version.

The publisher writes the current and previous editions together. It keeps the previous edition only if its names and titles still meet the publication rules. The server accepts stored editions only through the last completed day in São Paulo. It uses the committed file when the current edition is missing, invalid or older than that file.

The page uses the committed edition if the published copy matches every field except for a missing addition count. Both version URLs stay readable. A different set of records on the same day keeps its own totals.

## Alternatives

A single mutable URL needs coordination between the page cache and every open tab. A permanent archive would keep serving old records after the publisher drops them. Keeping one prior edition covers a daily rollover with bounded storage.

## Consequences

A successful response is public and immutable for one year. A cached copy can outlive the publisher's retention window. The publisher must filter sensitive text before publication. Removing an edition cannot recall copies already delivered.

If neither the page cache nor a fresh lookup knows the version, the route returns an uncached 404. The figures remain readable. A visitor can reload the page for a new edition.

## Revisit triggers

If visitors regularly encounter expired versions between page load and first scroll, measure that delay before extending retention. Returning to a build-time file would require a deployment for each refresh.

## Enforced by

- `features/home/github/server/city-source.test.ts` and `city-published-day.test.ts` cover the choice of edition and day boundary.
- `app/api/city/[version]/route.test.ts` and `snapshot-boundary.test.ts` cover version lookup, caching and invalid data.
- `scripts/__tests__/generate-github-city.test.ts` covers publication and retention.
