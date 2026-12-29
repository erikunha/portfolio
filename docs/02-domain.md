# Business Domain

> Professional identity, terminal navigation, contact delivery and grounded answers.

## What it does

A personal portfolio for one author (Erik Cunha) with two audiences:

1. Human visitors read credentials, projects and opinions in a terminal interface.
2. AI agents and engineers can ask questions about Erik through `/api/ask`, an LLM grounded in the site's own content. They can also read a machine-readable hiring profile at `/api/erik.json` and through a read-only MCP server (`/api/mcp`).

The terminal page has ten navigation entries in one keyed table, `SECTIONS` in `content/section-registry.ts`. The ids, icons, navigation and order derive from it. The DAW mixer lives inside the guitar entry. `app/_composition/SiteHome.tsx` also renders the footer, which sits outside the registry.

`/summary` and `/cv` reuse professional content through `content/reading-views.ts`. The summary stack rows come from `profileStack.core` and `profileStack.ai`. The CV skills are `{ label, items }` groups, one `dl` row per category. `/links` and `/links/en` share localized link content.

`/privacy` and `/pt/privacy` render `content/privacy.ts`: what the site keeps about a visitor, for how long, who receives it and how to delete it. The footer and the sitemap link both. `content/privacy.test.ts` compares each stated period, in the page and in the two short notices, with the constant the code applies.

## Localization

Every user-facing string is typed content keyed by locale. `content/site-locale.ts` is the one source of:

- the locale codes (`en`, `pt`) and the `<html lang>` and Open Graph values;
- `localizedPath()`: English keeps the bare address and pt-BR prefixes `/pt`;
- the language-switch pairs (`/` and `/pt`, `/cv` and `/pt/cv`, `/summary` and `/pt/summary`, `/privacy` and `/pt/privacy`, `/links` and `/links/en`);
- `localeAlternates(path, defaultLocale)`, the one source of hreflang. It reads the switch pairs, keys the result by the `<html lang>` values and points `x-default` at the default locale (English, or pt-BR for `/links`).

`buildPageMetadata` turns that into absolute canonical and hreflang URLs, and the sitemap reuses it.

Content modules export either a record per locale (`projects[locale]`, `gitLog[locale]`) or a function of the locale.
Each page and section takes `locale` as a prop, and a page's language comes from its address alone.
Tests hold the parity.
`content/locale-parity.test.ts` checks that the pt copy states the same facts with pt number formats.
`content/pt-ui-strings.test.ts` and `content/section-registry.dom.test.ts` cover UI strings and navigation labels.
`/api/ask` answers in the locale the shell sends in the request body and in the `x-site-locale` header.
The eval corpus carries `locale: 'pt'` items so that path is graded.

## Users and how they move through the system

```mermaid
flowchart LR
    rec["Recruiter"] -->|reads| page["/ (the page)"]
    eng["Engineer peer"] -->|reads + inspects| page
    rec -->|reads or prints| reading["/summary · /cv · /privacy"]
    visitor -->|opens| links["/links · /links/en"]
    eng -->|reads| ds["/design-system/*"]
    eng -->|reads| docs["GitHub: ARCHITECTURE/STANDARDS/DECISIONS"]
    agent["AI agent / LLM client"] -->|GET| erikjson["/api/erik.json"]
    agent -->|MCP| mcp["/api/mcp (get_profile, ask_erik)"]
    visitor["Any visitor"] -->|asks a question| shell["InteractiveShell -> /api/ask"]
    visitor -->|sends a message| contact["ContactForm -> /api/contact"]
```

There is no authentication, no accounts and no multi-tenancy. The user is anonymous. Rate-limit keys and dedup use the salted hash of the client IP, never the raw address, and the monthly and daily spend budgets are shared. Contact records and ask logs have retention periods.

The browser's localStorage keeps the motion preference (`erik.motion`) and a flag set by the `/links` subscribe button.
sessionStorage keeps this tab's request ids, which back the `privacy` shell command and the footer receipt.
It also keeps the ask conversation and the time of the last chunk-load reload. A conversation is what one screen shows: after `clear`, a forget or a new page the next question starts another, and the server answers it with the earlier turns of that one only.

## Content is the domain model

Typed modules in `content/` supply the page copy and professional data. GitHub also reads a versioned snapshot of public pull requests.

| Terminal surface               | Real-world meaning                                       | Content module        | Entity                                 |
| ------------------------------ | -------------------------------------------------------- | --------------------- | -------------------------------------- |
| About panels                   | Positioning, Now rows, stack and retry code              | `about.ts`            | `AboutContent`                         |
| `GIT LOG --ONELINE --DECORATE --GRAPH` | Career timeline with nested tag groups           | `git-log.ts`          | `GitCommit[]` (`companyUrl`, `type`)   |
| `LS -LA ./PROJECTS`            | Five projects with shared desktop/mobile content        | `projects.ts`         | `Project[]`                            |
| `PERF_RECEIPTS --HARD-NUMBERS` | Six impact receipts nested under Projects                | `perf-receipts.ts`    | `projectReceipts` from `PerfReceipt[]` |
| `GH PR LIST --STATE ALL`      | Public pull requests merged in the past year or still open | `github-city.ts`      | `CitySnapshot` with `CityPull[]`         |
| `MEASURED.JSON`                | ASK evaluation and desktop/mobile PSI                    | `measured.ts`         | `Measured` presentation metadata       |
| About responsibilities panel   | Scope, as Unix permission bits                           | `responsibilities.ts` | `Responsibility[]` (`perms` regex)     |
| `git tag --list 'cert/*'`      | Certifications inside Career                             | `credentials.ts`      | `Credential[]`                         |
| `git tag --list 'edu/*'`       | Education inside Career                                  | `education.ts`        | `Education[]`                          |
| `git tag --list 'community/*'` | Community and speaking inside Career                     | `community.ts`        | `CommunityEvent`                       |
| `cat ~/HOTTEST_TAKES.md`       | Opinions/theses                                          | `hottest-takes.ts`    | `HottestTake[]`                        |
| `cat ~/.guitar_rig`            | Hobby (guitar EQ strip and signal chain)                 | `guitar-rig.ts`       | `GuitarRig`                            |
| `./mix --live`                 | Hobby (DAW mixer, interactive, inside the guitar module) | `daw-mixer.ts`        | `DawMixer`                             |
| `cat ~/.unknowns`              | Learning and specialization lists inside Opinions        | `unknowns.ts`         | `Unknowns`                             |

Opinions renders five ordered home takes and both Unknowns lists in one deferred module.
The design-system take renders at `/design-system#opinion-07`; `placement` selects its surface.

GitHub (`sec-github`) sits between Projects and Career.
`features/home/github/model/city-record.ts` defines the snapshot, its pull requests and the check counts by repository.
The largest repository surrounds the crane plaza. Other repositories form villages, with a shared village for those with up to three pull requests. Each pull request has a building.
A month label counts the merged pull requests in the named repository. The chart counts all repositories.
Click a building or its card to open the pull request on GitHub. On touch screens, tap the building to read the card, then tap the card to open it. The slider opens its selection with Enter.
The wheel scrolls the page. Hold Ctrl or Command to zoom over buildings, labels and cards.
With motion on, the camera returns to the opening view after one minute of inactivity and resumes the tour. It waits for a drag to end and preserves keyboard focus on the slider, Open and Back controls.

Career (`sec-git-log`) contains the `cert/*`, `edu/*`, and `community/*` tag groups.
Every `GitCommit` may carry a `companyUrl` (https, validated by `CompanyUrlSchema`). The Confidential entry names no client and carries none, so its name renders as plain text.

A company name with a URL renders as a link through `components/CompanyLink` in the career log, the company labels of non-OSS project cards, the Hero employer line, the About Now row, `/cv`, `/summary` and the `/links` identity card.
The same URL reaches the Person and ProfilePage JSON-LD (`worksFor.url`), `/api/erik.json` (`employers[].url`), `public/llms.txt` and the ask system prompt.
`sec-credentials` and `sec-community` remain nested in-page anchors.
About (`sec-readme`) contains the Whoami, Now, Responsibilities, Stack and retry-code panels.

Opinions (`sec-hottest-takes`) contains the HOTTEST_TAKES list and Unknowns.
Contact (`sec-contact`) has two columns.
The left holds the contact form, a channels block (the email with its copy control, LinkedIn and GitHub) and five facts.
The right is the timezone overlap panel: Erik's hours against the visitor's, with a best slot the visitor can propose in the message.
From 1024px the columns split at the golden ratio, form column first.
Below 1024px they stack in that order.
Unknowns are not a separate homepage module.

Supporting content that is not a section:

- `social.ts` and `social-urls.ts`: links and email.
- `seo.ts`: JSON-LD `Person`.
- `profile.ts`: identity shared by the hero, reading views, `/api/erik.json` and the ask prompt.
- `nav.ts`, `navigation.ts` and `section-labels.ts`: topbar, drawer and dock vocabulary.
- `motion-toggle.ts`: the motion button label and separator, a leaf module because the topbar and the drawer import it in the first load.
- `footer.ts`, `errors.ts` and `offline.ts`: page chrome copy.
- `display-labels.ts`: the Portuguese wording of receipt metrics, company names and the AI line, applied at render because their sources are hashed by the AI eval.
- `links.ts`, `links-ui.ts` and `links.constants.ts`: the `/links` pages.
- `dmesg.ts`, `shell-commands.ts`, `shell-ui.ts`, `terminal-chrome.ts` and `hero-client.ts`: client-imported flavor data.
- The AI-eval domain below.

Client-imported modules stay Zod-free, so `content/_validate-client-content.ts` parses their schemas when `pnpm validate-content` runs.
It is the only parse site for `terminal-chrome.ts`, whose `shellChrome` and `contactChrome` reach the shell and the contact form.
The same file parses `brand.ts`, the home link name that the brand icon in every header carries.

Projects uses one set of descriptions and stats across viewport sizes. An OSS card includes a public URL, and any other card names its company.

The canonical receipt collection keeps signed percentage deltas for consistency checks. Its six project receipts may display before and after values while keeping those deltas available to other consumers.

`heroContent` validates Hero metrics, labels and actions on the server.
`heroContent.stats` supplies the Hero metrics and the summary reading-view metrics.
`hero-client.ts` holds boot and system-failure copy in both locales (sequence lines, status words, dialog) with a type-only schema import.
The prompt and the `run bio.exe --verbose` command stay literal.

Measured groups ASK and PSI presentation metadata without storing live values.
The ASK adapter reads the eval aggregate.
The PSI adapter supplies separate desktop and mobile scores.
Each group keeps its own loading, unavailable and stale states.
PSI shows the unavailable note only when neither strategy has scores.
A single failed strategy shows a placeholder dash in its half of each tile.

`public/llms.txt`, `public/.well-known/agent.json`, `public/.well-known/ard.json` and the title line of `README.md` are generated from these content modules.
`pnpm generate:discovery` writes them from `content/*` and `scripts/codegen/discovery-copy.ts`, which holds the long editorial blocks.
`--check` fails on a stale file, and a test compares the committed files to the generator output.
Edit the content or the copy file, never the generated files.

The schema.org `alumniOf` and `hasCredential` in `content/seo.ts` derive from `education` and `credentials`. `isCompletedEducation` leaves out education still in progress, and `isSchemaCredential` leaves out credentials without schema.org data.

ContactForm and its field checks (`features/contact/ui/ContactForm/contact-form-checks.ts`) import the Zod-free helpers and limits in `content/contact-rules.ts`.
`content/contact-phrases.ts` holds the placeholder filling that the timezone panel shares, so the panel's chunk carries none of the form rules.
The two-locale copy table in `content/contact-copy.ts` is read only on the server, so no client chunk carries it, and `content/contact.ts` validates that copy with Zod for server consumers.
The copy table and `content/social.ts` share the LinkedIn URL from `content/social-urls.ts`.

The timezone panel receives its copy as props. It reads its land grid, Erik's pin and curated zone coordinates from the Zod-free `content/world-map.ts`. The cities it searches come from `content/cities.ts` through `/cities/[locale]`, a prerendered file per language that the browser fetches when the panel comes into view. `content/_validate-client-content.ts` parses the copy table and the world map when `pnpm validate-content` runs.

## Contact delivery

A `ContactMessage` contains `name`, `email`, `message` and `receivedAt`. It is stored at `contact:msg:{msgId}` for up to 90 days, and the write comes before the delivery attempt. The delivered email is a second copy in the owner's mailbox and in Resend's logs, outside that TTL, and the form's privacy line states both. `ContactForm` takes that line as its required `privacyNotice` element, and the line links to `/privacy`.

A KV write failure, or a write slower than 2 seconds, still sends the message. A write that lands late leaves the usual stored record. `502 storage_unavailable` answers when the send fails or there is no time left for it and the message cannot be queued, or the server instance has made 20 such sends in 24 hours.

The message id is a keyed digest of the cleaned name, email and message, so the same message sent again keeps one record and one delivery inside Resend's 24 hour idempotency window. With no key the id is random. The receipt's reference is that id, and `/api/log/forget` erases by it.
A `queued` answer is followed by at least one real send from the retry cron, and an entry is given up only after such a send failed. A later delivery of the same message clears the entry and the give-up.
Resend acceptance returns 200. A provider error, timeout or missing key adds the id to `contact:outbox`, and the visitor sees that the message is saved but undelivered, with a LinkedIn alternative.
Every other failure shows copy from the page's locale, chosen by the response's `error.code`.

The route order, the outbox cap and the retry cron are in [`ARCHITECTURE.md`](../ARCHITECTURE.md) under the contact flow.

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
    PERSON ||--o{ CITY_SNAPSHOT : "public GitHub activity"
    CITY_SNAPSHOT ||--o{ CITY_PULL : "includes"
    CITY_PULL }o--|| REPOSITORY : "belongs to"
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

Three invariants the schema enforces:

- The guitar EQ spectrum is one Zod object (`EqSpectrumSchema` in `content/eq.schema.ts`, re-exported by `content/schemas.ts`).
  It rejects a band or axis tick outside the frequency range, an inverted range, axis ticks out of ascending order, a non-positive BPM and an accessible-name template that lost its `{freq}` or `{gain}` token.
  The curve and bars are derived from the bands by `lib/format/eq-spectrum.ts`, so the values live in one place.
- The guitar presentation signal chain is a three-node Zod `tuple` (`GuitarPresentationSchema`). It fixes the rendered order to INPUT → AMP → OUT and rejects reordered, duplicate or missing roles. The source rig (`GuitarRigSchema`) carries the same three nodes, so no authored node goes unrendered.
- The DAW mixer is `.length(3)` with `.refine(last.id === 'MASTER')`: CH 01, CH 02 and the master channel, which must be last.

## The AI sub-domain (`/api/ask` and its evaluation)

The AI feature has its own domain:

- **`AskInteraction`** (`features/ask/server/interaction-log.ts`): a question→answer event, status ∈ {`completed`, `errored`, `aborted`, `refused`}, persisted to Redis (`ask:log:{date}:{requestId}`, 90-day TTL, no IP hash, emails, phone numbers and CPF numbers redacted, truncated).
  An `errored` row also carries `reason` (`upstream`, `interrupted`, `output-guard`, `stream-error`, `mid-stream-timeout`), a class with no provider text, so the cause is readable from the row.
  Requests rejected for an injection pattern, an invalid body, the rate limit, the duplicate check or the budget are not persisted; refusals add to the `ask:refused:{date}:{status}` counter.
- **`AskEvalItem`** (`evals/ask/corpus.ts`): an evaluation case `{ id, question, expect, kind, locale?, facts?, matrixCase? }`, `kind ∈ {factual, edge, jailbreak, output-validation}`, `locale ∈ {en, pt}` (default `en`).
  The `expect` is a natural-language criterion an LLM judge scores.
  Ground truth comes from the live content modules, so content and persona drift becomes a failing eval.
  The judge also gets a fact sheet built from the profile (title, stack), credentials, career and education modules plus every field of `content/ask-facts.ts` (the system prompt composes the same module), the project cards, the unknowns, the performance receipts and the public links, and the run date; it rides in a cacheable system block of the judge request.
- **`AskEvalCalibrationItem`** (`evals/ask/calibration-corpus.ts`): a gold case with a `canonicalAnswer`, its label in `humanVerdict` and an optional `trap` naming the judging mistake it probes (near-miss omission, harmless extra, fabricated extra, wrong number, wrong language, and others).
  It gates the judge itself: the agreement of the judge with the labels must clear 0.85 and the true-negative rate (the judge failing what is labelled as failing) must clear 11/12 before any corpus tokens are spent (`evals/ask/calibration.ts`).

`AiMetricsSection` composes the Measured module.
Its `AiMetricsData` child reads the latest eval aggregate through `features/ask/server/metrics.ts`; `LivePerfSection` renders desktop and mobile PSI alongside it.
ASK and PSI have independent Suspense boundaries, so one pending source does not hold the other; PSI reads desktop and mobile together inside its boundary.
