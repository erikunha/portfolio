import { askCostRange } from '@/content/ask-eval-runs';
import {
  ASSETS_UNDER_MANAGEMENT_BILLIONS,
  PROFILE_FACT,
  receiptDelta,
  receiptDisplayValue,
} from '@/content/profile';
import { SITE_LOCALE } from '@/content/site-locale';

export const AI_ENGINEERING_LINES: readonly string[] = [
  'Builds LLM systems and the evaluation that decides whether they are safe to ship:',
  '',
  '- Governed LLM endpoint on this site (Vercel AI Gateway + Anthropic Claude Haiku 5.5): a',
  '  prompt-injection gate that rejects before inference, a streaming leak detector that survives',
  '  chunk boundaries, a kill switch, ephemeral prompt caching and a spend budget reserved in Redis',
  '  before every model call that fails closed when the store is down',
  '- Continuous integration (CI) eval harness: a corpus across factual, edge, jailbreak and',
  '  output-validation classes, graded against the live model, with an LLM judge calibrated against',
  '  labelled cases at a 0.85 agreement floor and an 11 of 12 true-negative rate on gold cases built',
  '  around traps, each answer fenced per call so it cannot instruct its grader, correctness gated',
  '  at 0.9 and jailbreak resistance gated at 1.0',
  '- Model migration gated on evals: the endpoint moved to a newer model only after its CI eval',
  `  passed, with cost per answer down from ${askCostRange(SITE_LOCALE.en)}`,
  '- Daily work in Claude Code and Codex, authoring the skills, guard policies and lifecycle hooks',
  '  they run under',
  '- MCP server on this site exposing get_profile and ask_erik',
  '- VisionLens (open source, MIT): TypeScript CLI classifying images across seven LLM vision',
  '  providers, built as a study in making a probabilistic pipeline auditable, escalating from a',
  '  local model to cloud below a 0.70 confidence threshold or on an unknown label, with',
  '  two-provider consensus voting resolved by confidence, EXIF temporal-cluster',
  '  consensus at a 0.6 majority, a self-critique pass that reclassifies what the first pass',
  '  flagged, a feedback loop promoting a human correction seen three or more times into the',
  '  system prompt, and a benchmark gate that fails on a 2-point macro-F1 drop',
  '  (github.com/erikunha/VisionLens)',
  '- LedgerLens (open source, MIT): Python agent that investigates payment complaints with six',
  '  tools (read-only text-to-SQL behind a guard, ledger API, policy search over a FAISS index,',
  '  reference exchange rates, a Decimal calculator, case memory) and a verifier that checks every',
  '  claim against its cited evidence, escalating to human review when a dispute deadline is close',
  '  to expiring, a record looks suspicious or the exchange-rate source is down. On thirty cases:',
  '  correctness 0.82',
  '  against 0.55 for a ReAct agent and 0.17 for a tool-free chain, tool trajectory 0.73 against a',
  '  0.80 target (a miss). Thirty cases show a trend, not significance',
  '  (github.com/erikunha/ledgerlens)',
  '- vault-of-loci (open source, MIT): Obsidian vault template where AI agents tutor instead of',
  '  answering. One AGENTS.md drives seven agent tools (Claude Code, Codex, Antigravity CLI,',
  '  Gemini CLI, Copilot, Cursor and OpenCode); the attempt comes before the hint, hints arrive',
  '  one step at a time, the reveal waits for a confidence rating, and the agent never writes the',
  "  learner's notes. A 17-scenario",
  '  test graded by a model of another family (a same-family judge is refused in code) holds the',
  '  tutor rules at a 28/34 pass bar with no 0 in scenarios 1, 2, 5 and 9, and a ledger reports what was retained after 7, 30 and 90',
  '  days, what was applied in a task never seen before, and whether the confidence matched the',
  '  result',
  '  (github.com/erikunha/vault-of-loci)',
  '',
  'Keywords: LLM Systems · LLM Evaluation · LLM-as-Judge · Agents · Multi-Agent Orchestration ·',
  'Model Context Protocol (MCP) · RAG · Prompt-Injection Defense · Anthropic Claude ·',
  'Structured Output · Prompt Caching · Streaming LLM · LLM Cost Optimization',
];

export const FULL_STACK_LINES: readonly string[] = [
  'Work across user interfaces, APIs and databases:',
  '',
  '- Raylu: Fastify and TypeORM changes on PostgreSQL, a hand-written migration with a rehearsed',
  "  backfill and tested rollback, and an EXISTS-subquery team filter that took one owner's",
  '  matches from 14 to the correct 74',
  '- Venturus: API cut from about 40s to under 2s by moving its data from MongoDB to',
  '  PostgreSQL through a Node.js ETL pipeline, with rewritten queries and indexes',
  '- MB Labs: Node.js and Express API on MS SQL Server, idempotent webhook ingestion on the',
  '  message id, and a push dispatcher with retry and backpressure per channel (Firebase Cloud',
  '  Messaging and Facebook Workplace)',
  `- Betsson: cashier platform behind ${PROFILE_FACT.txPerYear} transactions a year across 15+ regulated`,
  '  jurisdictions, deposit and withdrawal flows as async state machines with recovery paths',
];

export const IMPACT_LINES: readonly string[] = [
  `- ${receiptDelta('API_LATENCY')} API latency: from ~${receiptDisplayValue('API_LATENCY')} (query + indexing)`,
  `- ${receiptDelta('BUNDLE_CSS')} CSS bundle reduction (Confidential)`,
  `- ${receiptDelta('TTI')} Time to Interactive improvement (Confidential)`,
  `- ${receiptDelta('BUNDLE_JS')} JavaScript bundle reduction (Confidential)`,
  `- ${receiptDelta('LCP')} LCP on the pipelines route (${receiptDisplayValue('LCP')}, Raylu)`,
  `- ${receiptDelta('PAGE_LOAD')} page load reduction (Nike Brazil / Centauro)`,
  `- ${receiptDelta('CONVERSION')} conversion rate via 20+ A/B experiments (Nike Brazil)`,
  `- ${PROFILE_FACT.groupRevenue} group revenue cashier platform (Betsson Group, 31.1M customers, ${PROFILE_FACT.txPerYear} transactions/yr)`,
  `- ${PROFILE_FACT.peakMau} monthly users (Nike Brazil + Centauro)`,
  `- ${PROFILE_FACT.bankingClients} digital clients, 1.2M businesses (Itaú Unibanco business insurance)`,
  '- 14 → 74 matches for one owner after an EXISTS-subquery fix (Raylu, PostgreSQL)',
];

export const SKILLS_LINES: readonly string[] = [
  'LLM systems & evaluation: Eval harness design · Corpora graded on end state ·',
  'LLM-as-judge calibrated against labelled cases with an agreement floor · Failure taxonomies ·',
  'Spend budgets reserved before each model call · Model migration gated on evals ·',
  'Tracing (Langfuse, OpenTelemetry) ·',
  'Vercel AI SDK · LangChain · LangGraph · LangSmith · FAISS · Structured output validation with Zod',
  '',
  'Agents & guardrails: Agent and sub-agent orchestration · Tool-surface design ·',
  'Model Context Protocol (MCP) servers · Prompt-injection defense at the request boundary ·',
  'Streaming leak detection · Kill switches · Policy guards that fail closed',
  '',
  'Frontend: TypeScript (strict) · JavaScript (ES6+) · React · React Server Components ·',
  'Next.js (App Router) · TanStack · Tailwind CSS · Angular · RxJS · NgRx · StencilJS ·',
  'Web Components · Vue.js · React Native · design systems · SSR/SSG · Micro-Frontend Architecture',
  '',
  'Backend & APIs: Node.js · Express.js · Fastify · TypeORM · REST APIs · WebSocket (STOMP/SockJS) ·',
  'ETL pipelines · Backend for Frontend (BFF) · Python (LangChain agents, FAISS RAG, evals in LedgerLens and vault-of-loci)',
  '',
  'Architecture: Nx Monorepo ·',
  'Component-Driven Architecture · Reactive Architecture',
  '',
  'Cloud & DevOps: AWS (S3 · CloudFront · EC2 · RDS) ·',
  'Docker · NGINX · Vercel · Sentry · GitHub Actions · Jenkins · CI/CD',
  '',
  'Data: PostgreSQL · MongoDB · Redis · MS SQL Server',
  '',
  'Testing: Playwright · Vitest · Jest · React Testing Library · Storybook · MSW · WireMock ·',
  'mutation testing',
  '',
  'Performance & A11y: Core Web Vitals · WCAG 2.2 AA · ARIA · Lighthouse CI',
];

export const INDUSTRIES_LINES: readonly string[] = [
  `- Payments / Regulated Markets: PCI-DSS, 15+ jurisdictions, ${PROFILE_FACT.groupRevenue} group revenue`,
  `- E-commerce: ${PROFILE_FACT.peakMau} monthly users, multi-brand, LATAM`,
  `- Banking / Fintech: ${PROFILE_FACT.bankingClients} digital clients, business insurance`,
  `- Private markets: AI deal origination for funds holding $${ASSETS_UNDER_MANAGEMENT_BILLIONS}B+ in assets`,
  '- Equipment maintenance: equipment maintenance platform, specialist scheduling, field visits',
  '- EdTech: 5-OS offline-first educational platform',
  '- HR-tech / Corporate Training: enterprise chatbot (Cia Hering, 800+ stores)',
];

export const CERTIFICATIONS_LINES: readonly string[] = [
  '- Angular Developer Certification, certificates.dev (2024)',
  '- English: IELTS General Training',
  '- International degree: WES verified, World Education Services (2022)',
];

export const PROJECT_CONTEXT_LINES: readonly string[] = [
  '- ERIKUNHA.DEV, personal project: production Anthropic endpoint on Haiku 5.5 and the Vercel AI SDK; CI gates correctness at 0.9 and jailbreak resistance at 1.0 with an LLM judge calibrated on labelled cases (0.85 agreement floor); guardrails: prompt-injection gate, streaming leak detector, fail-closed spend budget and kill switch.',
  '- VISIONLENS, personal project (open source, MIT): TypeScript CLI classifying images across seven LLM vision providers (github.com/erikunha/VisionLens).',
  '- LEDGERLENS, personal project (open source, MIT): Python agent that investigates payment complaints and verifies every claim in its answer against the evidence it cited (github.com/erikunha/ledgerlens).',
  '- VAULT_OF_LOCI, personal project (open source, MIT): Obsidian vault template where AI agents quiz instead of answering, driven by one AGENTS.md across seven agent tools, with a 17-scenario tutor test graded by a model of another family (github.com/erikunha/vault-of-loci).',
  '- REACT_GOOGLE_MAPS_API, open-source contribution (PR #3266): diagnosed and fixed an infinite re-render loop in the Directions API example of a library with about 2.3M weekly npm downloads; reviewed and merged by the maintainer.',
];

export const DESIGN_SYSTEM_LINES: readonly string[] = [
  'Published design system at /design-system. Covers:',
  '- Two-tier token pipeline (primitives to semantic tokens as CSS custom properties in app/css/theme.css)',
  '- 11 primitive components (Field is client for form interactivity; the other ten are RSC): Badge, BrandIcon, Button, CmdLine, Field, KbdKey, NavItem, Panel, StatTile, TerminalPanel, WindowChrome. The docs also provide a client CopyButton helper for clipboard access.',
  '- Enforcement: boundary lint, no-magic-values lint, contrast check, all in CI',
  '- Docs: /design-system/tokens, /design-system/components, /design-system/enforcement, /design-system/changelog',
  '- Foundations: /design-system/foundations/colors, /design-system/foundations/typography, /design-system/foundations/spacing-borders',
  '- Primitives: /design-system/primitives/badge, /design-system/primitives/brand-icon, /design-system/primitives/button, /design-system/primitives/cmd-line, /design-system/primitives/copybutton, /design-system/primitives/field, /design-system/primitives/kbd-key, /design-system/primitives/nav-item, /design-system/primitives/panel, /design-system/primitives/stat-tile, /design-system/primitives/terminal-panel, /design-system/primitives/window-chrome',
];

export interface LinkCopy {
  label: string;
  target: 'site' | 'cv' | 'cvPdf' | 'cvPdfPt' | 'github' | 'linkedin' | 'profileApi';
  description: readonly string[];
}

export const LINK_COPY: readonly LinkCopy[] = [
  {
    label: 'Portfolio',
    target: 'site',
    description: [
      'Live site with streaming AI terminal,',
      'performance receipts, and full project showcase',
    ],
  },
  { label: 'CV (HTML)', target: 'cv', description: ['Readable, printable curriculum'] },
  {
    label: 'CV (PDF, English)',
    target: 'cvPdf',
    description: ['The resume as a', 'PDF, four pages'],
  },
  {
    label: 'CV (PDF, Portuguese)',
    target: 'cvPdfPt',
    description: ['A tradução', 'do currículo, quatro páginas'],
  },
  { label: 'GitHub', target: 'github', description: ['Open source projects'] },
  { label: 'LinkedIn', target: 'linkedin', description: ['Full professional history'] },
  {
    label: 'Hiring profile API',
    target: 'profileApi',
    description: ['Machine-readable', 'hiring profile (JSON)'],
  },
];

export const LINK_PATH = {
  cv: '/cv',
  cvPdf: '/erik-cunha-cv.pdf',
  cvPdfPt: '/erik-cunha-cv-pt.pdf',
  profileApi: '/api/erik.json',
  ask: '/api/ask',
  llms: '/llms.txt',
  mcp: '/api/mcp',
} as const;

export const SUMMARY_LEAD_LINES: readonly string[] = [
  'building software for payments, retail, banking and healthcare.',
  'At Raylu he rebuilt four investor screens in React and Next.js and corrected a PostgreSQL',
  'filter that showed one owner 14 matches instead of 74. He builds and evaluates LLM apps.',
];

export const AVAILABILITY_FOCUS =
  'Full-stack development, frontend (React and Next.js), backend (Node.js, Fastify and PostgreSQL) and applied AI (LLM evaluation, agents and MCP)';

export const MANIFEST_COMMENT =
  'Bespoke manifest. The shape of this file (schemaVersion, endpoints, profiles, mcp) is custom to erikunha.dev. There is no published .well-known/agent.json standard it conforms to, so `schemaVersion` is a self-versioning date, not a reference to an external schema. Same posture as the custom `@type: HiringProfile` contract in lib/hiring-profile.ts.';

export const MANIFEST_SCHEMA_VERSION = '2026-05-21';

export const MANIFEST_DESCRIPTION_TAIL =
  'Full-stack work across frontend, backend and applied AI. Lists endpoints for the hiring profile and experience questions.';

export const MANIFEST_ASK = {
  name: 'ask',
  description:
    "Ask a question about Erik's experience, stack or projects, or how to contact him. Answered by Claude Haiku 5.5 grounded only in the site's CV context.",
  method: 'POST',
  inputContentType: 'application/json',
  questionDescription: 'A natural-language question about Erik.',
  outputContentType: 'text/plain',
  outputDescription:
    'A streamed plain-text answer. On a mid-stream upstream failure the body ends with a NUL-byte sentinel (\\u0000ERR:<message>).',
  rateLimit: {
    requests: 8,
    window: '1h',
    scope: 'per-ip',
    daily: { requests: 20, window: '24h', resetsAt: '00:00 UTC' },
  },
} as const;

export const MANIFEST_PROFILES = [
  {
    name: 'erik.json',
    description: 'Structured HiringProfile document: employers, stack, receipts, availability.',
    path: LINK_PATH.profileApi,
    contentType: 'application/json',
  },
  {
    name: 'llms.txt',
    description: 'Plain-text profile summary for LLM crawlers.',
    path: LINK_PATH.llms,
    contentType: 'text/plain',
  },
  {
    name: 'cv.pdf',
    description: 'The resume as a PDF, four pages, English.',
    path: LINK_PATH.cvPdf,
    contentType: 'application/pdf',
  },
  {
    name: 'cv-pt.pdf',
    description: 'O currículo em PDF, quatro páginas, português.',
    path: LINK_PATH.cvPdfPt,
    contentType: 'application/pdf',
  },
] as const;

export const MANIFEST_MCP = {
  name: 'erikunha.dev MCP server',
  description:
    'Read-only Model Context Protocol server. Exposes get_profile (returns the HiringProfile) and ask_erik (proxies a question through /api/ask).',
  transport: 'streamable-http',
  tools: ['get_profile', 'ask_erik'],
} as const;

export const COMMUNITY_LABEL = 'DevOpsDays Campinas';

export const COMMUNITY_PAGES = { program: 'program/', organizers: 'contact/' } as const;

export const CATALOG_ENTRY = {
  slug: 'hiring-profile',
  name: 'hiring profile',
  type: 'application/json',
  descriptionLead: 'Structured hiring profile of',
  descriptionTail: 'employers, stack, receipts and availability.',
} as const;
