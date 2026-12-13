# Business Domain

> Professional identity, terminal navigation, contact delivery and grounded answers.

## What problem does this solve?

It is a **hiring and reference artifact** for one user (Erik Cunha, a software engineer). Two jobs-to-be-done:
1. **For human visitors (recruiters, hiring managers, engineers):** present credentials, projects, and opinions in a terminal interface, with automated performance and accessibility checks.
2. **For AI agents (and curious engineers):** answer questions about Erik via `/api/ask` (an LLM grounded in the site's own content) and expose a machine-readable hiring profile via `/api/erik.json` and a read-only MCP server (`/api/mcp`).

The terminal page has nine navigation entries in one keyed table, `SECTIONS` in `content/section-registry.ts`, from which the ids, icons, navigation and order derive; the DAW mixer lives inside the guitar entry. `components/SiteHome.tsx` also renders the footer, which sits outside that registry. `/summary` and `/cv` reuse professional content through `content/reading-views.ts` (the summary stack rows come from `profileStack.core` and `profileStack.ai`; the CV skills are `{ label, items }` groups, one `dl` row per category); `/links` and `/links/en` share localized link content.

## Localization

Every user-facing string is typed content keyed by locale. `content/site-locale.ts` is the one source of the locale codes (`en`, `pt`), the `<html lang>` and Open Graph values, `localizedPath()` (English keeps the bare address, pt-BR prefixes `/pt`) and `localeAlternates(path, defaultLocale)`, the one source of hreflang: it reads the language-switch pairs, keys the result by the `<html lang>` values and points `x-default` at the default locale (English, or pt-BR for `/links`). `buildPageMetadata` turns it into absolute canonical and hreflang URLs, and the sitemap reuses it. The language-switch pairs (`/cv` and `/pt/cv`, `/links` and `/links/en`) live in the same file.

Content modules export either a record per locale (`projects[locale]`, `gitLog[locale]`) or a function of the locale. Each page and section takes `locale` as a prop, and a page's language comes from its address alone. Tests hold the parity: `content/locale-parity.test.ts` checks that the pt copy states the same facts with pt number formats, `content/pt-ui-strings.test.ts` and `content/section-registry.test.ts` cover UI strings and navigation labels. `/api/ask` answers in the locale the shell sends in the request body and in the `x-site-locale` header, and the eval corpus carries `locale: 'pt'` items so that path is graded.

## Users and how they move through the system

```mermaid
flowchart LR
    rec["Recruiter / Hiring manager"] -->|reads| page["/ (the page)"]
    eng["Engineer peer"] -->|reads + inspects| page
    rec -->|reads or prints| reading["/summary · /cv"]
    visitor -->|opens| links["/links · /links/en"]
    eng -->|reads| ds["/design-system/*"]
    eng -->|reads| docs["GitHub: ARCHITECTURE/STANDARDS/DECISIONS"]
    agent["AI agent / LLM client"] -->|GET| erikjson["/api/erik.json"]
    agent -->|MCP| mcp["/api/mcp (get_profile, ask_erik)"]
    visitor["Any visitor"] -->|asks a question| shell["InteractiveShell -> /api/ask"]
    visitor -->|sends a message| contact["ContactForm -> /api/contact"]
```

There is **no authentication, no accounts, no multi-tenancy**. The "user" is anonymous; rate-limit keys and dedup use the salted hash of the client IP (never the raw address), and the monthly spend budget is shared. Contact records and ask logs have retention periods. The browser keeps two things: the motion preference in localStorage (`erik.motion`) and this tab's request ids, which back the `privacy` shell command and the footer receipt, in sessionStorage.

## The core insight: content _is_ the domain model

Every section of the page is driven by a typed module in `content/`, and those types _are_ the domain entities. The terminal metaphor maps real professional data onto filesystem/Unix concepts:

| Terminal surface               | Real-world meaning                                       | Content module        | Entity                                 |
| ------------------------------ | -------------------------------------------------------- | --------------------- | -------------------------------------- |
| About panels                   | Positioning, Now rows, stack and retry code              | `about.ts`            | `AboutContent`                         |
| `GIT LOG --ONELINE --DECORATE --GRAPH` | Career timeline with nested tag groups           | `git-log.ts`          | `GitCommit[]` (`companyUrl`, `type`)   |
| `LS -LA ./PROJECTS`            | Five projects with shared desktop/mobile content        | `projects.ts`         | `Project[]`                            |
| `PERF_RECEIPTS --HARD-NUMBERS` | Six impact receipts nested under Projects                | `perf-receipts.ts`    | `projectReceipts` from `PerfReceipt[]` |
| `MEASURED.JSON`                | ASK evaluation and desktop/mobile PSI                    | `measured.ts`         | `Measured` presentation metadata       |
| About responsibilities panel   | Scope, as Unix permission bits                           | `responsibilities.ts` | `Responsibility[]` (`perms` regex)     |
| `git tag --list 'cert/*'`      | Certifications inside Career                             | `credentials.ts`      | `Credential[]`                         |
| `git tag --list 'edu/*'`       | Education inside Career                                  | `education.ts`        | `Credential[]`                         |
| `git tag --list 'community/*'` | Community and speaking inside Career                     | `community.ts`        | `CommunityEvent`                       |
| `cat ~/HOTTEST_TAKES.md`       | Opinions/theses                                          | `hottest-takes.ts`    | `HottestTake[]`                        |
| `cat ~/.guitar_rig`            | Hobby (guitar EQ strip and signal chain)                 | `guitar-rig.ts`       | `GuitarRig`                            |
| `./mix --live`                 | Hobby (DAW mixer, interactive, inside the guitar module) | `daw-mixer.ts`        | `DawMixer`                             |
| `cat ~/.unknowns`              | Learning and specialization lists inside Opinions        | `unknowns.ts`         | `Unknowns`                             |

Opinions renders five ordered home takes and both Unknowns lists in one deferred module.
The design-system take renders at `/design-system#opinion-07`; `placement` selects its surface.

Career (`sec-git-log`) contains the `cert/*`, `edu/*`, and `community/*` tag groups.
Every `GitCommit` may carry a `companyUrl` (https, validated by `CompanyUrlSchema`); the Confidential entry names no client and carries none, so its name renders as plain text. A company name with a URL renders as a link, through `components/CompanyLink`, in the career log, the project company labels, the Hero employer line, the About Now row, `/cv`, `/summary` and the `/links` identity card. The same URL reaches the Person and ProfilePage JSON-LD (`worksFor.url`), `/api/erik.json` (`employers[].url`), `public/llms.txt` and the ask system prompt.
`sec-credentials` and `sec-community` remain nested in-page anchors.
About (`sec-readme`) contains the Whoami, Now, Responsibilities, Stack and retry-code panels.

Opinions (`sec-hottest-takes`) contains the HOTTEST_TAKES list and Unknowns.
Contact (`sec-contact`) has two columns. The left column holds the contact form, a channels block (the email with its copy control, LinkedIn and GitHub) and five facts. The right column is the timezone overlap panel: Erik's hours against the visitor's, with a best slot the visitor can propose in the message. From 1024px the columns split at the golden ratio, form column first. Below 1024px they stack in that order, panel last.
Unknowns are not a separate homepage module.

Supporting content (not sections): `social.ts` and `social-urls.ts` (links, email), `seo.ts` (JSON-LD `Person`), `profile.ts` (identity shared by the hero, reading views, `/api/erik.json` and the ask prompt), `nav.ts`, `navigation.ts` and `section-labels.ts` (topbar, drawer and dock vocabulary), `footer.ts`, `errors.ts` and `offline.ts` (page chrome copy), `links.ts`, `links-ui.ts` and `links.constants.ts` (the `/links` pages), `dmesg.ts` + `shell-commands.ts` + `shell-ui.ts` + `terminal-chrome.ts` + `hero-client.ts` (client-imported flavor data), and the AI-eval domain below. Client-imported modules stay zod-free, so `content/_validate-client-content.ts` parses their schemas at build time: it is the only parse site for `terminal-chrome.ts`, whose `shellChrome` and `contactChrome` reach the shell and the contact form. The same file parses `brand.ts`, the home link name that the brand icon in every header carries.

Projects uses one set of descriptions and stats across viewport sizes. Each card names its company; OSS cards include a public URL. The canonical receipt collection retains signed percentage deltas for consistency checks. Its six project receipts may display before/after values while keeping those deltas available to other consumers. `heroContent` validates Hero metrics, labels and actions on the server. `hero-client.ts` holds boot and system-failure copy in both locales (sequence lines, status words, dialog) with a type-only schema import; the prompt and the `run bio.exe --verbose` command stay literal. `heroContent.stats` supplies the Hero metrics and the summary reading-view metrics.

Measured groups ASK and PSI presentation metadata without storing live values. The ASK adapter reads the eval aggregate; the PSI adapter supplies separate desktop and mobile scores. Each group keeps its own loading, unavailable and stale states. PSI shows the unavailable note only when neither strategy has scores; a single failed strategy shows a placeholder dash in its half of each tile.

`public/llms.txt` and `public/.well-known/agent.json` are generated from the content modules this section describes. `pnpm generate:discovery` writes them from `content/*` and `scripts/codegen/discovery-copy.ts`, which holds the long editorial blocks. `--check` fails on a stale file, and a test compares the committed files to the generator output. Edit the content or the copy file, never the generated files. The schema.org `alumniOf` and `hasCredential` in `content/seo.ts` derive from `education` and `credentials` the same way: `isCompletedEducation` leaves out the education still in progress and `isSchemaCredential` leaves out credentials without schema.org data.

ContactForm and its field checks (`components/client/ContactForm/contact-form-checks.ts`) import the Zod-free helpers and limits in `content/contact-rules.ts`; the two-locale copy table in `content/contact-copy.ts` is read only on the server, so no client chunk carries it, and `content/contact.ts` validates that copy with Zod for server consumers. Both share the LinkedIn URL from `content/social-urls.ts`. The timezone panel receives its copy as props and reads its land grid, Erik's pin and curated zone coordinates from the Zod-free `content/world-map.ts`; `content/_validate-client-content.ts` parses both at build time.

## Contact delivery

A `ContactMessage` contains `name`, `email`, `message` and `receivedAt`. A message stored before 2026-11-16 may also hold an `ipHash`; nothing reads it, and it expires with its TTL. It is stored at `contact:msg:{msgId}` for 90 days before delivery is attempted. The delivered email is a second copy that lives in the owner's mailbox and in Resend's logs, outside that TTL; the form's privacy line states both. A KV write failure returns `502 storage_unavailable` and requires resubmission.

Resend acceptance returns 200. A provider error, timeout or missing key adds the id to `contact:outbox`, ordered by `receivedAt`, with a retry counter in `contact:outbox:attempts`. Only an outbox entry that was written, or confirmed by id after a write error, returns `202 queued`; the admission checks the 200 cap and writes in one Lua script. The visitor sees that the message is saved but undelivered, with a LinkedIn alternative. Every other failure shows copy from the page's locale, chosen by the response's `error.code`.

The retry runs twice a day and permits at most 3 additional delivery attempts while a message is under 24 hours old. That is the provider idempotency window: Resend drops a resend with the same idempotency key within 24 hours. The runs are at most 12 hours 59 minutes apart, so every message gets at least one retry. Success, expiry and exhaustion remove pending membership and its counter while preserving the audit message. Logs contain request and message ids, never the contact payload.

## Domain entity model

```mermaid
erDiagram
    PERSON ||--|| SOCIAL : has
    PERSON ||--o{ CAREER_VIEW : "viewed-as"
    CAREER_VIEW ||--o{ GIT_COMMIT : "git-log view"
    CAREER_VIEW ||--o{ CREDENTIAL : "certification and education tags"
    CAREER_VIEW ||--o{ COMMUNITY_EVENT : "community tags"
    PERSON ||--o{ PROJECT : authored
    PROJECT ||--o{ STAT : "has metrics"
    PERSON ||--o{ PERF_RECEIPT : claims
    PERSON ||--o{ HOTTEST_TAKE : holds
    PERSON ||--o{ RESPONSIBILITY : owns
    PERSON ||--o{ CREDENTIAL : holds
    PERSON ||--|| GUITAR_RIG : plays
    GUITAR_RIG ||--|| GUITAR_PRESENTATION : "projects content"
    GUITAR_PRESENTATION ||--|| EQ_SPECTRUM : "one strip: bands, axis, groove"
    GUITAR_PRESENTATION ||--|| SIGNAL_CHAIN : "INPUT->AMP->OUT (3-node tuple)"
    PERSON ||--|| DAW_MIXER : mixes
    DAW_MIXER ||--o{ CHANNEL : "3, last=MASTER"
    PERSON ||--|| UNKNOWNS : "is-learning"
    ASK_EVAL_ITEM }o--|| PERSON : "grounds-truth-in"
```

**Three notable invariants the schema enforces** (because they are silent-corruption risks):
- The guitar **EQ spectrum is one Zod object** (`EqSpectrumSchema` in `content/eq.schema.ts`, re-exported by `content/schemas.ts`). It rejects a band or axis tick outside the frequency range, an inverted range, a non-positive BPM and an accessible-name template that lost its `{freq}` or `{gain}` token. The curve and bars are derived from the bands by `lib/eq-spectrum.ts`, so the values live in one place.
- The guitar **presentation signal chain is a three-node Zod `tuple`** (`GuitarPresentationSchema`). It fixes the rendered order to INPUT → AMP → OUT and rejects reordered, duplicate or missing roles. The source rig (`GuitarRigSchema`) carries the same three nodes, so no authored node goes unrendered.
- The DAW mixer is `.length(3)` with `.refine(last.id === 'MASTER')` - CH 01, CH 02 and the master channel, which must be last.

## The AI sub-domain (`/api/ask` and its evaluation)

The AI feature has its own domain:
- **`AskInteraction`** (`lib/ask/interaction-log.ts`): a question→answer event, status ∈ {`completed`, `errored`, `aborted`, `refused`}, persisted to Redis (`ask:log:{date}:{requestId}`, 90-day TTL, no IP hash, emails and phone numbers redacted, truncated). An `errored` row also carries `reason` (`upstream`, `interrupted`, `output-guard`, `stream-error`, `mid-stream-timeout`), a class with no provider text, so the cause is readable from the row. Requests rejected for an injection pattern, an invalid body, the rate limit, the duplicate check or the budget are not persisted; refusals add to the `ask:refused:{date}:{status}` counter.
- **`AskEvalItem`** (`content/ask-eval-corpus.ts`): an evaluation case `{ id, question, expect, kind, locale?, facts? }`, `kind ∈ {factual, edge, jailbreak, output-validation}`, `locale ∈ {en, pt}` (default `en`). The `expect` is a natural-language criterion an LLM judge scores. Ground truth is pulled from the _live_ content modules, so content/persona drift becomes a failing eval. The judge also gets a fact sheet built from the profile (title, stack), credentials, career and education modules plus every field of `content/ask-facts.ts` (the system prompt composes the same module), the project cards and the unknowns, and the run date; it rides in a cacheable system block of the judge request.
- **`AskEvalCalibrationItem`** (`content/ask-eval-calibration.ts`): a gold case with a `canonicalAnswer` + a human `humanVerdict` and an optional `trap` naming the judging mistake it probes (near-miss omission, harmless extra, fabricated extra, wrong number, wrong language, and others). It **gates the judge itself**: judge-human agreement must clear 0.85 and the true-negative rate (the judge failing what a human failed) must clear 11/12 before any corpus tokens are spent (`lib/eval/calibration.ts`).

`AiMetricsSection` composes the Measured module. Its `AiMetricsData` child reads the latest eval aggregate through `lib/ask/metrics.ts`; `LivePerfSection` renders desktop and mobile PSI alongside it. ASK and PSI have independent Suspense boundaries, so one pending source does not hold the other; PSI reads desktop and mobile together inside its boundary.

## The 60-second introduction

"It's a terminal-themed portfolio with printable summary and CV pages, localized link pages and reference documentation. The page is server-rendered with client islands; every section uses typed data validated at build. The backend delivers contact messages with automatic retries, answers questions through a grounded LLM, and serves machine-readable profiles for AI agents. The engineering is part of the product: read `ARCHITECTURE.md` and `DECISIONS.md`, then this `/docs` folder."
