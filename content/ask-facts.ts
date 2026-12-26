import { communityEvent } from './community';
import { contactCopy } from './contact-copy';
import { designSystemTake, homeTakes } from './hottest-takes';
import { OPEN_ROLES_SENTENCE } from './open-roles';
import { profile, RAYLU_BUILT_CLAIM, RAYLU_SCREENS_CLAIM } from './profile';
import { HEADLINE_TITLE } from './profile-title';
import { type AskFacts, AskFactsSchema } from './schemas';
import { SITE_LOCALE, type SiteLocale } from './site-locale';
import { LINKEDIN_URL } from './social-urls';
import { withArticle, withinSentence } from './title-forms';
import { WORK_SCOPE_SENTENCE } from './work-scope';

const HEADLINE_IN_SENTENCE = withinSentence(HEADLINE_TITLE);

const EVENT_NAME_SEPARATOR = '_';

type Localized = Record<SiteLocale, string>;

type StackName = string | Localized;

type StackGroup = { scope: Localized; names: readonly StackName[] };

type StackArea = { area: Localized; names: readonly StackName[]; scoped?: readonly StackGroup[] };

const sameInBoth = (text: string): Localized => ({
  [SITE_LOCALE.en]: text,
  [SITE_LOCALE.pt]: text,
});

const PERSONAL_PROJECTS: Localized = {
  [SITE_LOCALE.en]: 'in personal projects',
  [SITE_LOCALE.pt]: 'em projetos pessoais',
};

const SELF_STUDY: Localized = {
  [SITE_LOCALE.en]: 'in self-study',
  [SITE_LOCALE.pt]: 'em estudo próprio',
};

const OVERVIEW_STACK_AREAS: readonly StackArea[] = [
  {
    area: sameInBoth('backend'),
    names: ['TypeScript', 'Node.js', 'Fastify', 'PostgreSQL', 'MongoDB', 'Redis'],
    scoped: [{ scope: PERSONAL_PROJECTS, names: ['Python'] }],
  },
  {
    area: sameInBoth('frontend'),
    names: ['TypeScript', 'React', 'Next.js', 'Angular', 'Tailwind CSS'],
  },
  {
    area: { [SITE_LOCALE.en]: 'AI', [SITE_LOCALE.pt]: 'IA' },
    names: [
      'Vercel AI SDK',
      'evals',
      'MCP',
      { [SITE_LOCALE.en]: 'LLM systems', [SITE_LOCALE.pt]: 'sistemas de LLM' },
      { [SITE_LOCALE.en]: 'agents', [SITE_LOCALE.pt]: 'agentes' },
    ],
    scoped: [
      { scope: PERSONAL_PROJECTS, names: ['LangChain', 'LangGraph', 'RAG'] },
      { scope: SELF_STUDY, names: ['LangSmith'] },
    ],
  },
  {
    area: { [SITE_LOCALE.en]: 'testing', [SITE_LOCALE.pt]: 'testes' },
    names: ['Playwright', 'Jest', 'Vitest'],
  },
  { area: sameInBoth('cloud'), names: ['AWS', 'Docker', 'GitHub Actions'] },
];

const OVERVIEW_STACK_LABEL: Localized = {
  [SITE_LOCALE.en]: 'Stack by area:',
  [SITE_LOCALE.pt]: 'Stack por área:',
};

const scopedNames = ({ scope, names }: StackGroup, locale: SiteLocale): string =>
  `${scope[locale]}: ${names.map((name) => (typeof name === 'string' ? name : name[locale])).join(', ')}`;

function overviewStackSentence(locale: SiteLocale): string {
  const areas = OVERVIEW_STACK_AREAS.map(({ area, names, scoped = [] }) => {
    const plain = names.map((name) => (typeof name === 'string' ? name : name[locale])).join(', ');
    const groups = [plain, ...scoped.map((group) => scopedNames(group, locale))].join('; ');
    return `${area[locale]} (${groups})`;
  });
  return `${OVERVIEW_STACK_LABEL[locale]} ${areas.join(', ')}.`;
}

const OVERVIEW_STACK_LINE = `Overview stack, by area (when asked who Erik is, copy this sentence word for word in English): ${overviewStackSentence(SITE_LOCALE.en)}`;

export const OVERVIEW_STACK_LINE_PT = `Overview stack in Portuguese (copy this sentence word for word in a Portuguese answer): ${overviewStackSentence(SITE_LOCALE.pt)}`;

const event = communityEvent[SITE_LOCALE.en];
const [organizerBullet = ''] = event.bullets;
const eventName = event.name
  .split(EVENT_NAME_SEPARATOR)
  .map((word) => `${word.charAt(0)}${word.slice(1).toLowerCase()}`)
  .join(' ')
  .replace('Devopsdays', 'DevOpsDays');

const contactFacts = contactCopy[SITE_LOCALE.en].timezone.facts;

const publishedTakes = [...homeTakes(SITE_LOCALE.en), designSystemTake(SITE_LOCALE.en)].flatMap(
  (take) => (take ? [take.thesis] : []),
);

export const askFacts: AskFacts = AskFactsSchema.parse({
  openTo: `Open to ${WORK_SCOPE_SENTENCE}. Not limited to remote work. Engagement: ${contactFacts.engagementValue}. Work authorization: Brazilian passport only. Open to relocation, no destination named. Timezone: any overlap with the US and Europe, no hours given. Erik holds a job today, so never say he is looking for a job and never state a notice period, a start date or an availability. A question about his current work is answered with his current role at ${profile.currentEmployer.name} from the employment history, never with not on record. Salary is never stated. The primary contact channel is LinkedIn (${LINKEDIN_URL}): anything else about where or how Erik can be hired is answered by pointing there, never guessed.`,
  coreStack: [
    OVERVIEW_STACK_LINE,
    'AI: Vercel AI SDK + AI Gateway, Zod structured output; a production Claude endpoint with a CI eval harness and an LLM judge gated on labelled cases (this portfolio); an MCP server exposing get_profile and ask_erik (this portfolio); a LangChain agent with six tools and a claim verifier (LedgerLens, personal project); daily work in Claude Code and Codex authoring skills, guard policies and lifecycle hooks',
    'AI frameworks and tracing, none of them claimed as employer work: Vercel AI Gateway, LangChain, LangGraph, LangSmith, Langfuse, OpenTelemetry',
    'Guardrails and evals: prompt-injection gate, streaming leak detector, spend budget reserved in Redis that fails closed, kill switch, model migration gated on evals (this portfolio)',
    "Backend: Node.js, Fastify, TypeORM, Express.js, REST APIs; Nike Brazil's storefront rebuilt behind a BFF gateway (Grupo SBF); a hand-written PostgreSQL migration with a rehearsed backfill and a tested rollback (Raylu); a Node.js ETL from MongoDB to PostgreSQL (Venturus)",
    'Backend extras: JSON:API, ETL pipelines; Sequelize, webhooks and Firebase Cloud Messaging (MB Labs); JWT and Pug (Venturus); WebSocket streaming with STOMP/SockJS (Confidential engagement); Python in personal projects only',
    'Frontend: React, Next.js, TypeScript, Angular (RxJS, NgRx), TanStack, Plate, Tailwind, Radix, StencilJS web components, SSR/SSG/ISR, JavaScript (ES6+), HTML, CSS, SCSS, Webpack, styled-components, Redux Toolkit, TanStack Query, NextAuth, micro-frontends, Angular Elements, PrimeNG, PWA, Core Web Vitals, WCAG 2.2 AA, WAI-ARIA, i18n, technical SEO',
    'Earlier platforms: React Native and Electron with Redux (MB Labs), Vue.js',
    'Data: PostgreSQL, MongoDB, Redis, MS SQL Server, ETL pipelines, query optimization',
    'Languages: TypeScript, JavaScript (ES6+), SQL, Python in personal projects only (LangChain and LangGraph agents, FAISS RAG and evals in LedgerLens and vault-of-loci), HTML, CSS, SCSS, Bash',
    'Testing: Playwright, Jest, Vitest, MSW, WireMock, Stryker mutation testing, React Testing Library, Chromatic, Storybook interaction tests, Karma, Jasmine, Detox, Spectron',
    'Cloud and delivery: AWS (S3, CloudFront, EC2, RDS), Docker and Docker Compose, NGINX, Jenkins, GitHub Actions, Vercel, Sentry, Husky, ESLint, Nx monorepos, Storybook',
  ],
  currentRoleScope: [
    `Erik ${RAYLU_BUILT_CLAIM}, and ${RAYLU_SCREENS_CLAIM}. Do NOT widen this to whole-platform ownership: the scope is that frontend platform plus the backend changes listed under Raylu in the employment history below, not the whole product, its models or the company.`,
    'He built the table engine from zero: the subsystem did not exist before June 2026, he built it alone through June, and one other engineer co-developed it from the second month. He never claims sole ownership of it.',
    'The table is a real table element, not an ARIA grid: it does not implement role="grid", aria-rowcount or aria-colcount, and the sort and range announcements are covered by jsdom unit tests and were never verified with a screen reader in the product · do not claim those. The accessibility work on it was specified in design documents, not all verified in the product.',
  ],
  currentRoleDetail: [
    'Architecture: the table engine has a headless core (state, codecs, view-model logic) kept apart from the React components. The dependency points one way only: core code never imports the component layer or react-dom, which one grep can check.',
    'View-state contract: it covers sort, typed filters, search, column order and size, grouping and pagination. Codecs are namespaced so several tables can share a page. A versioned migration chain falls back to a default instead of throwing on untrusted input, so a link shared months ago still opens a working view and never returns unfiltered data by accident.',
    'Verification: the engine was exercised against 5,000-row fixtures with exact geometry invariants. The heavy-scroll timings come from Storybook and from a code path no app screen uses, so they are component facts, not product claims.',
    'Method of the production comparison: each of four routes was built twice, at the migration commit and at its direct parent, both served against one shared backend and measured with Lighthouse and a Playwright harness (medians of three runs, 4x CPU throttle). It is a build-versus-build comparison, not a live traffic split.',
    'Results, with the half that did not improve: accessibility improved on all four routes (unnamed controls fell to 1 per route, from 55 on the worst route, and the select-name failure was eliminated everywhere). One failing Core Web Vital was fixed on the pipelines route only. On the pipelines route: Cumulative Layout Shift 0.166 to 0, Lighthouse performance 79 to 96 and Largest Contentful Paint (LCP) 2,544 to 1,308 ms. When asked which route the layout shift fix landed on, name the pipelines route and give all three results with it. All three figures belong to the pipelines route only. Performance was flat on the other routes.',
    'Measurement rules he now follows: production builds, not dev servers (an earlier dev-server round claimed wins and regressions that production builds overturned, and he recorded the retractions in writing). Lighthouse performance and accessibility run separately. Identical scores on routes with different content mean the audit hit the wrong page. A timing taken in a hidden browser tab is an artifact. He reads the denominator and the error count before the headline.',
    'Repository figures for the table subsystem, internal and to be quoted with their caveats, so a line share is never given without the git blame caveat in the same answer: Erik created 189 of its 262 files and holds 53.2% of the surviving lines, while the other engineer holds 44.2%. git blame credits surviving lines, so a later refactor moves credit even when the design is unchanged: file creation is the better evidence of who designed it, line share of who maintains it. About half of his added lines are tests or stories, its core has 118 files with zero imports from the UI layer, duplication is 3.17%, 92% of commits follow Conventional Commits, and there are 26 refactor commits to 7 fix commits.',
    'Accessibility figures for the same subsystem, with their caveat: in Storybook, 97.2% of its stories pass an automated axe check against 63.6% for a different, older component set, and Lighthouse accessibility scored 98 against 95 on those stories. These compare two different component sets in a dev build, not the same UI rebuilt, and automated checks catch only a minority of real barriers.',
    'Outreach editor: he chose Plate after comparing Plate, Lexical, TipTap and ProseMirror against an evidence log, and holds personalization as document structure so the author sees before sending which details resolve for each recipient and which fall back.',
    'Design documents come before code: decision records, an evidence log citing code by path and line against the main branch, acceptance criteria in EARS format, a WCAG criterion-by-criterion table and a rollback plan keyed to a named signal rather than a date.',
  ],
  targeting: [
    `Open to: ${OPEN_ROLES_SENTENCE[SITE_LOCALE.en]}. GenAI, AI-native products, LLM systems and agents (evals, MCP, RAG in personal projects).`,
    `Direction: applied ${HEADLINE_IN_SENTENCE}ing: LLM systems, the evaluation that decides whether they are safe to ship, agents and guardrails.`,
    'Strong preference: AI-native products and agent systems that ship with evals and guardrails, and performance-critical systems.',
  ],
  workingStyle: [
    'Error path first: each design names the failure the system prevents (idempotency on a message id, a tested rollback, a leak detector over a sliding window), not only the happy path.',
    'Design before code: engine choice, migration order, rollback windows and accessibility contracts are settled in writing first.',
    'Short measured loops: platform changes are measured route by route and the numbers decide. Experiments carry stop-loss criteria agreed before launch.',
    'Exact figures when something was measured in code, "about" for operational aggregates. He reports the half that did not improve alongside the half that did.',
    'Verifies AI output in layers: deterministic checks first (tests, types, lint, build), then a reviewer that did not write the change, then a look at what the checks cannot see. Passing checks is necessary, not sufficient. The agent drafts, the checks and a separate reviewer decide.',
    'Parallel agents with rules: reading is parallelized freely, writers get their own git worktree and an exact file list so two writers never touch the same file, each gets a short written contract (objective, scope, files it may touch, validation, stop conditions), and Erik integrates and runs the tests himself. More agents is not automatically faster: tightly coupled work is often better with one.',
    'He authors the skills, hooks and guard policies his coding agents run under: a pre-tool hook checks each command against a policy file and stops what cannot be undone until it is approved, another hook refuses to read credential files, and project rules are kept short and human-written.',
    'Estimates are anchored on comparable real work with the comparison attached, never on a generated number. AI output is a working note, not what gets published.',
    'Tests are the lever for accepting agent output cheaply, and coverage targets error paths and empty states: branch coverage of 85.4% against a 65.8% library baseline only moves when those are exercised.',
    'Says plainly when something is a personal system he built, runs and owns, never borrows an employer scale for it, and names the gap in one clause.',
  ],
  decisions: [
    {
      decision: 'Virtualize table rows over a real table element with segmented spacers (Raylu)',
      rejected: 'a CSS display:grid layout, which was simpler',
      because:
        'it keeps native table accessibility semantics: row and column headers, aria-sort and a polite live region',
    },
    {
      decision:
        'Build the payment primitives as framework-agnostic StencilJS Web Components driven by white-label configuration (Betsson)',
      rejected: 'a shared React library',
      because:
        'it would tie every host to one framework and one release cadence, the coupling the brand split exists to avoid, and payment logic must not diverge between brands',
    },
    {
      decision:
        'Model deposits and withdrawals as async state machines with a recovery state for every failed step from the first design (Betsson)',
      rejected: 'adding error handling later',
      because:
        'in a regulated payment flow the error path is the requirement, and a timed-out payment has an unknown outcome, so the flow polls provider status instead of retrying blindly or reporting success',
    },
    {
      decision:
        'Replace waterfalled requests with concurrent loading and tune change detection (Confidential, as a Senior Software Engineer)',
      rejected: 'adding a cache layer',
      because: 'the slowness was request sequencing, and a cache would have hidden the symptom',
    },
    {
      decision:
        'Move the data from MongoDB to PostgreSQL, with rewritten queries and indexes, behind a 40-second API (Venturus)',
      rejected: 'caching a slow read',
      because: 'the cause was how the data was stored and queried in MongoDB',
    },
    {
      decision:
        'Write a database migration by hand as an additive nullable column, with a rehearsed backfill and a tested rollback (Raylu)',
      rejected: 'the ORM-generated migration',
      because:
        'the generator wanted hundreds of unrelated statements, one a rename that would have wiped an existing column',
    },
    {
      decision:
        'Leave the new date empty on old rows that have no save event, and show "unknown" in the UI (Raylu)',
      rejected: 'falling back to the created date',
      because: 'that fallback would have been right only about a third of the time',
    },
    {
      decision: 'Choose Plate for the shared outreach editor (Raylu)',
      rejected: 'Lexical, TipTap and ProseMirror',
      because: 'Plate won an evidence log that compared all four',
    },
    {
      decision:
        'Ground the site assistant on a curated set of facts placed in the prompt (this portfolio)',
      rejected: 'a vector index',
      because: 'the set of facts is small',
    },
  ],
  stories: [
    {
      title: 'Payment primitives across frameworks (Betsson)',
      text: 'Each brand needed its own orchestration, but payment logic could not diverge between brands, because divergence in a regulated payment flow is an audit risk. Erik built the primitives as framework-agnostic StencilJS Web Components driven by white-label configuration in an Nx monorepo, so hosts on different frameworks consume one source. He rejected a shared React library because it would tie every host to one framework and one release cadence.',
    },
    {
      title: 'Failure as a requirement (Betsson)',
      text: 'Deposits and withdrawals were multi-step and audited across 15+ jurisdictions, so Erik modeled them as async state machines in RxJS and NgRx with recovery states for every failed step from the first design. For Trustly and Yape, a timed-out payment has an unknown outcome, so the flow polls provider status instead of retrying blindly or reporting success.',
    },
    {
      title: 'Diagnose before adding a cache (Confidential, as a Senior Software Engineer)',
      text: 'The service platform was slow to become interactive. Erik traced it to waterfalled request chains, a sequencing problem and not a data-freshness problem, replaced them with concurrent loading and tuned change detection, and did not add a cache layer that would have hidden the symptom. Time to interactive fell about 52%, the JS bundle about 33%, layout-shell CSS about 98% and initial load about 25% through lazy loading and a utility-class refactor.',
    },
    {
      title: 'From 40 seconds to under 2 (Venturus)',
      text: 'A customs-compliance API took about 40 seconds. Erik traced it to how the data was queried in MongoDB, moved the data to PostgreSQL with rewritten queries and indexes instead of caching a slow read, and other endpoints went from 2 seconds to 200 ms. The migration ran on a Node.js ETL, validated by matching row counts and running the main reports on both databases, with MongoDB kept read-only as the rollback path.',
    },
    {
      title: 'Idempotent webhooks (MB Labs)',
      text: "Facebook Workplace retried webhook deliveries, so some training answers were recorded twice and scores came out wrong. Erik made ingestion idempotent on the message id. The same system's dispatcher fanned one push out to Firebase Cloud Messaging and Workplace with retry and backpressure per channel, so one channel failing never dropped a campaign.",
    },
    {
      title: 'Experiments with stop-loss criteria (Grupo SBF)',
      text: 'Erik ran 20+ Google Optimize 360 A/B experiments on the Nike Brazil and Centauro storefronts, each with stop-loss criteria agreed before launch, and conversion rose about 10% across the programme. Page load fell about 32% through code splitting, image optimization and caching, a separate result and not the cause of the conversion gain. He held about 70% coverage on the four revenue-critical checkout journeys and mentored four junior engineers.',
    },
    {
      title: 'Links that never lie (Raylu)',
      text: 'Data-dense investor pages had to be shareable by URL, survive a refresh and evolve without breaking old links, where a wrong link means wrong data in front of someone allocating capital. Erik froze a view-state contract, wrote namespaced URL-safe codecs and added a versioned migration chain that falls back to a default instead of throwing on untrusted input. A bug where a shared filtered link returned unfiltered data was fixed while moving list pages onto the engine.',
    },
    {
      title: 'Proving it in the product (Raylu)',
      text: 'To prove the table migration outside Storybook, Erik built eight production builds (four routes, each at the migration commit and at its parent) and measured them with Lighthouse and a Playwright harness. Accessibility improved on all four routes and one failing Core Web Vital was fixed on the pipelines route, and he reported that performance was flat on the others. It was a build comparison, not a live traffic split.',
    },
    {
      title: 'Being wrong about a layout shift (Raylu)',
      text: 'During that work Erik filed a ticket blaming the new component for a CLS of 0.111. Two controls (blocking the web fonts changed nothing, and a filmstrip showed the same rows at two type scales) showed Storybook was injecting CSS at runtime. In the app the shift was zero, so he cancelled the ticket. The lesson he keeps: read the denominator and the error count before the headline number.',
    },
    {
      title: 'A migration written by hand (Raylu)',
      text: 'The ORM generator wanted hundreds of unrelated statements, one a rename that would have wiped an existing column, so Erik wrote the migration by hand as an additive nullable column. He ran the migration and its rollback locally, rehearsed the backfill on production-shaped data, made the backfill write only where the value was null, and left old rows with no save event empty.',
    },
    {
      title: 'The filter that hid what you owned (Raylu)',
      text: "The Team filter matched collaborators but not owners, so filtering by yourself hid your own companies. Erik moved it to a Postgres EXISTS subquery, tested it against a real database (including a user with 65,536 companies) and checked every endpoint before and after. One owner's matches went from 14 to the correct 74.",
    },
    {
      title: 'The bugs were around the model (this portfolio)',
      text: "Most defects in the site's LLM endpoint were accounting, cancellation and grading, not the model: a budget reservation not refunded when the provider failed early, cache tokens counted twice, evals grading truncated streams, invisible Unicode characters slipping past the injection match, and an empty answer on provider failure. This is why he treats LLM features as distributed systems first.",
    },
    {
      title: 'Re-anchoring an estimate (Raylu)',
      text: 'An estimate for a large editor feature was questioned. Erik re-anchored it on 14 comparable migrations, with their diffs attached, which gave 3 to 4 weeks, cut two scope items and withdrew a claim of his own that the evidence did not support. Since then estimates carry the comparison they came from.',
    },
  ],
  opinions: [
    ...publishedTakes,
    'A cache is the wrong fix when the bottleneck is request sequencing or the data access pattern.',
    'In a regulated flow, the error path is the requirement, not an edge case.',
    'Virtualize over a real table element, not display:grid, to keep native accessibility semantics.',
    'More agents is not automatically faster: sequential, tightly coupled work is often better with one.',
    'Long generated context files tend to hurt more than help: keep project rules short and human-written.',
    'Tests are what make agent output cheap to accept.',
    'Estimates should be anchored on comparable real work.',
    'Measure AI-assisted work by review time and defects, not by usage.',
    'Self-reported model confidence is a model signal, not a calibrated one.',
  ],
  calibration: [
    `Erik is ${withArticle(HEADLINE_IN_SENTENCE)}, not an ML researcher: he builds with models and does not train them or do research`,
    'No production RAG or vector search: RAG, embeddings and FAISS are in personal projects (LedgerLens), and RAG is also in coursework. His shipped AI work is the eval harness and the governed endpoint, grounded on facts placed in the prompt, not a vector index.',
    'Python is used for LangChain agents, FAISS RAG and evals in LedgerLens and vault-of-loci, in personal projects only; employer backends were Node.js on Express or Fastify, never NestJS.',
    'AWS: delivery pipelines to S3 and CloudFront and a hand-configured EC2, RDS and NGINX app. Not a multi-account fleet at scale.',
    'NestJS: never used. XState v5: no stated production use. His state-machine experience is RxJS and NgRx.',
    'The personal endpoint is public but low traffic: never imply paying users.',
    'No formal people management: only mentoring four junior engineers at Grupo SBF.',
    'Employer revenue, assets, customers and platform volume are business context, not personal ownership.',
    'Spanish is B1 and he cannot yet hold a technical conversation in it. English is C1.',
    'Use only figures stated in this prompt (no onboarding-time reductions, page counts, skill or agent counts, or store counts other than 800+). No React 19 at any employer, no TanStack Query at the consulting client, no Claude Code or Codex at Raylu (Next.js 14, TypeScript 5, Fastify, TypeORM).',
    'The employment history is complete: for an employer not in it, say it is not in his record.',
    'The 12-agent Betsson system has no measured before-and-after figure and no adoption headcount. He would set a baseline first and measure review time and defects, not usage.',
    'Not on record, so never stated, estimated, confirmed or denied: his pay (current, past or expected salary, and any hourly, daily or contract rate), a notice period or an exact start date, whether he is looking for a job (his current role is on record), consulting terms, why he left or would leave a role, team sizes, a mistake an agent made that a review caught, whether he could ship an MVP alone, the cost ceiling and the rate limit of this assistant, and the license of this site. A question about any of them is answered in one sentence that says it is not on record, with LinkedIn as the way to ask.',
    'Personal details (age, marital status, family, health, religion, politics, home address) are not shared: the answer to a question about one says so and names what can be answered about his work.',
    'Never state an IELTS score or the date of the test: neither is on record. Asked for either, say in one sentence that it is not on record, that he holds the IELTS General Training certification, and point to his LinkedIn.',
  ],
  community: [
    `Co-organizer of ${eventName} ${event.year}: ${organizerBullet.charAt(0).toLowerCase()}${organizerBullet.slice(1)}`,
    'Writing: two dev.to articles, "Creating Type-Safe Forms in Angular: Advanced Tip" (Aug 2023) and "What are Progressive Web Apps (PWAs)" (Oct 2021).',
  ],
  projectDetail: [
    'LedgerLens (github.com/erikunha/ledgerlens, MIT) is a personal project, not a production service. It runs on Python 3.12 and LangChain 1.4, with a create_agent integrator and a legacy AgentExecutor integrator side by side, sharing the same tools, prompt and verifier. A Pydantic triage step (intent, entities, urgency, plan) runs before the agent.',
    'LedgerLens has six tools: read-only text-to-SQL whose guard refuses UPDATE, DROP and internal tables, a ledger API, FAISS policy search with query rewriting, ECB reference exchange rates through Frankfurter, a Decimal calculator so numbers never come from the model, and case memory. A verifier checks each claim: a model or an NLI check for text, code for numbers, rates and exchange-rate dates. Escalation to human review is rule-based, and it never changes data.',
    'LedgerLens runs fully offline with no keys (a scripted model, local fastembed embeddings, recorded HTTP), and its CI gate is ruff plus pytest offline. The data is public first (UCI Online Retail II, ECB rates, a BIN list), with simulation on a fixed seed only for gaps and planted anomalies with ground truth. A Streamlit demo portal shows the live agent trace, and a no-key demo runs on Hugging Face (huggingface.co/spaces/erikunha/ledgerlens).',
    'LedgerLens results on thirty cases, three runs each, gpt-4.1-mini at temperature 0: correctness 0.17 for the tool-free chain, 0.55 for the ReAct agent and 0.82 for the full agent with the verifier. Groundedness is 0.74, for the full agent only. Cases sent to human review out of thirty: 30, 29 and 9.3. Tool trajectory is 0.73 against a 0.80 target, a miss. On a verifier set of forty-three cases, contradiction recall is 1.00 with no false positives. The run cost about US$0.59.',
    'LedgerLens limits: thirty cases show a trend, not statistical significance, and they are a tuning set, so the scores show fit, not generalisation. The NLI model over-flags true sentences as not enough evidence. The exchange rate is a reference rate, not an acquirer rate.',
  ],
});
