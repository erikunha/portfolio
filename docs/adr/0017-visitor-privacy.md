# 0017. Visitor data is hashed for limits and never stored with an address

Date: 2026-12-15
Status: Accepted
Locks: every client rate limiter keys on the salted IP hash; stored ask and contact records hold no IP hash; forgetting one request id of an ask conversation deletes the whole conversation
Rejects: the raw client address in a limiter key; an IP hash in a stored record
Log: [2026-12-13 shared bucket without an address](../decisions/2026-12.md#2026-12-13-5f78), [2026-11-16 no lock without a hash](../decisions/2026-11.md#2026-11-16-39bc), [2026-11-08 limiters take the salted hash](../decisions/2026-11.md#2026-11-08-4c15), [2026-11-13 forget deletes the conversation](../decisions/2026-11.md#2026-11-13-fc7a), [2026-11-16 stored records hold no IP hash](../decisions/2026-11.md#2026-11-16-440e)

## Context

The contact form said the address was hashed, while the limiter keys of several routes held the raw IPv4 address or IPv6 prefix, because the hash was computed later for the stored record. Nothing read the stored hash: forgetting works by conversation id and contact retry reads the message fields.

## Decision

The limiter helper hashes the client bucket and returns a branded identifier, and a limiter accepts only that type. Stored records keep what a feature reads and nothing else. A visitor whose address cannot be hashed shares one hashed bucket and takes no identical-question lock.

## Consequences

- A new limiter cannot take a raw address: the type refuses it.
- A forget request removes the conversation, so a visitor cannot keep half of one.

## Revisit triggers

- A feature needs the stored hash to answer a real question, such as abuse tracing.

## Enforced by

- `lib/server/rate-limit-key.ts` through its branded type and its tests.
- `__tests__/api/persisted-records-no-iphash.test.ts`.
