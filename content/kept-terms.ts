import { education } from './education';

const lines = (block: string): string[] =>
  block
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const KEPT_TERMS = {
  technology: lines(`
    TypeScript
    JavaScript
    ES6+
    React
    React Native
    React Google Maps API
    Next.js
    TanStack
    Tailwind CSS
    Tailwind
    Node.js
    Python
    PostgreSQL
    Postgres
    MongoDB
    Mongo
    Angular
    AWS
    LangChain
    LangGraph
    LangSmith
    Langfuse
    LLM
    LLM-as-judge
    RAG
    MCP
    PyTorch
    Evals
    EVALS
    HTML
    CSS
    SCSS
    Redux
    Electron
    Vue.js
    NgRx
    RxJS
    Radix
    Styled-Components
    Storybook
    SSR
    SSG
    ISR
    Web Components
    Stencil
    Micro-Frontends
    micro-frontends
    Nx
    Core Web Vitals
    WCAG
    AA
    I18N
    a11y
    PWA
    Webpack
    Fastify
    Express
    REST
    JSON:API
    Webhooks
    WebSocket
    JWT
    TypeORM
    Sequelize
    FCM
    Resend
    Redis
    MS SQL Server
    SQL Server
    RDS
    S3
    EC2
    CloudFront
    Docker
    Nginx
    GitHub Actions
    Jenkins
    CI
    CI_CD
    CodeQL
    Semgrep
    Gitleaks
    commitlint
    Husky
    pnpm
    ESLint
    Biome
    Karma
    Jasmine
    Jest
    Vitest
    Playwright
    RTL
    MSW
    WireMock
    Axe
    Lighthouse CI
    Chromatic
    Argos
    Stryker
    Detox
    Sinon
    Spectron
    Sentry
    OpenTelemetry
    Vercel
    SSH
    StencilJS
    API
    SEO
    LCP
    DS
    MFE
    ARCH
    5G
    AI-native
    open-source
    design systems
    context engineering
    workflows
    kill switches
    mutation testing
    lazy loading
    time to interactive
    layout shift
    prompt injection
    MASTER
    2-BUSS
    STEREO OUT
    CH
    GTR
    FOH
    IEM
    FX
    EQ
    AMP
    IR
    COMP
    GATE
    LIMIT
    LIMITER
    METER
    PLATE
    ROOM
    REV
    BOOST
    TAPE DLY
    TAPE SAT
    SSL BUSS
    PULTEC
    OD KLON
    Bash
    HX Stomp XL
    Vercel AI SDK
    SQLite
    React Testing Library
    tracing
    open banking
    lazy load
    call for papers
    eval
    X-Request-Id
    ask:eval:latest
  `),
  'company or person': [
    ...education.en.map((entry) => entry.institution),
    ...lines(`
    Erik Cunha
    Erik
    Erik Na Gringa
    Raylu
    Venturus
    Betsson Group
    Betsson
    MB Labs
    MB_LABS
    Grupo SBF
    GRUPO_SBF
    BETSSON_GROUP
    ZUP_INNOVATION
    Zup Innovation
    Itaú Unibanco
    Nike
    Centauro
    Encora
    Anthropic
    Claude
    Codex
    AI Engineering · Chip Huyen
    Gretsch
    G5655TG
    Bigsby
    Martin
    John Mayer
    Mateus Asato
    Jimmy Page
    John Frusciante
    SACRED + SWORN
    GitHub
    LinkedIn
    TikTok
    YouTube
    Google
    Instagram
    certificates.dev
    World Education Services
    WES
    IELTS General Training
    IELTS_GENERAL_TRAINING
    Cornerstone International Community College of Canada
    CICCC
    Centro Universitário Salesiano de São Paulo
    UNISAL
    Campinas
    São Paulo
    Vancouver
    Malta
    BR
    CA
    LedgerLens
    VisionLens
    REACT_GOOGLE_MAPS_API
    VAULT_OF_LOCI
    PSI
    São
    Erik Henrique Alves Cunha
    DEVOPSDAYS_CAMPINAS
    DevOpsDays Campinas
    gringa
    erikunha
    DEV_OS
    Test Drives
    open mic
    Angular Developer Certification
    Verified International Academic Qualifications
  `),
  ],
  command: lines(`
    help
    whois
    whoami
    Whoami
    clear
    contact
    privacy
    forget
    ask
    cat
    ls
    git
    log
    git log
    npm list
    netstat
    sudo
    run
    qrencode
    shutdown
    now
    history
    date
    tail
    SUDO CONTACT
    DATE
    INTERACTIVE_SHELL
    BIN
    SH
    bash
    zsh
    ZSH
    CAT
    LS
    NPM LIST
    NETSTAT
    PERF_RECEIPTS
    GIT LOG
    TAIL
    SIGNAL_CHAIN
    HEAD
    main
    tag
    root-commit
    cert
    edu
    community
    GUITAR_RIG
    MIX
    tcp
    ESTABLISHED
    LISTEN
    Proto
    kernel
    systemd
  `),
  'job title': lines(`
    Forward Deployed Engineer
  `),
  unit: lines(`
    dB
    kHz
    Hz
    ms
    s
    min
    k
    M
    BPM
    LUFS
    PK
    bp
    UTC
    h
    d
  `),
  'same word in Portuguese': lines(`
    PAN
    solo
    fader
    FADER
    R
    S
    MENU
    SHELL
    LINKS
    Links
    Stack
    STACK
    STATUS
    LOG
    BACKEND
    FRONTEND
    backend
    frontend
    email
    e-mail
    CV
    ID
    OK
    EN
    PT
    Português
    English
    playlists
    downloads
    online
    INTL
    FR
    A2
    C1
    X
    LK
    B1
    desktop
    ok
    stack
    id
    DESIGN_SYSTEM
    esc
    ref
    host
    perf
  `),
} satisfies Record<string, string[]>;

const escapePattern = (term: string): string => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const UNITS = new Set<string>(KEPT_TERMS.unit);
const NAMES = new Set<string>([
  ...KEPT_TERMS.technology,
  ...KEPT_TERMS['company or person'],
  ...KEPT_TERMS['job title'],
]);

const termPattern = (term: string): RegExp => {
  const before = UNITS.has(term) ? '(?<!\\p{L})' : '(?<![\\p{L}\\p{N}])';
  const flags = NAMES.has(term) ? 'giu' : 'gu';
  return new RegExp(`${before}${escapePattern(term)}(?![\\p{L}\\p{N}])`, flags);
};

const TERM_PATTERNS: readonly RegExp[] = Object.values(KEPT_TERMS)
  .flat()
  .sort((a, b) => b.length - a.length)
  .map(termPattern);

const WRITTEN_SYNTAX: readonly RegExp[] = [
  /https?:\/\/\S+/g,
  /[\p{L}\p{N}._+-]*@[\p{L}\p{N}._-]*/gu,
  /(?:[\w.-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:ts|md|json|als|exe|png|sh|o|dev|com|org|daemon|service)\b(?:\/[\w.-]*)*/gi,
  /(?<![\p{L}\p{N}])(?:~|\.)?\/[\w./*-]*/gu,
  /(?<![\p{L}\p{N}])--?[A-Za-z][\w-]*/gu,
  /(?<![\p{L}\p{N}])[d-](?:[r-][w-][x-]){3}(?![\p{L}\p{N}])/gu,
  /\b0x[0-9A-F]+\b/g,
  /\b(?=[0-9a-f]*\d)[0-9a-f]{7}\b/g,
  /\bv\d+(?:\.\d+)*\b/g,
];

export function withoutKeptTerms(text: string): string {
  return [...WRITTEN_SYNTAX, ...TERM_PATTERNS].reduce(
    (rest, pattern) => rest.replace(pattern, (kept) => ' '.repeat(kept.length)),
    text,
  );
}

export const isKeptAsWritten = (text: string): boolean => !/\p{L}/u.test(withoutKeptTerms(text));

export function isKeptWithin(part: string, whole: string): boolean {
  const rest = withoutKeptTerms(whole);
  const found = [...whole.matchAll(new RegExp(escapePattern(part), 'g'))];
  return (
    found.length > 0 &&
    found.every(({ index }) => !/\p{L}/u.test(rest.slice(index, index + part.length)))
  );
}
