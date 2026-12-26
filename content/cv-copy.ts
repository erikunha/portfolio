import { z } from 'zod';
import {
  askCostRange,
  askEvalFigures,
  askEvalScored,
  LATEST_CI_EVAL_RUN,
  MIGRATION_CI_EVAL_RUN,
} from './ask-eval-runs';
import {
  ASSETS_UNDER_MANAGEMENT_BILLIONS,
  FUNDS_PHRASE,
  FUNDS_SERVED,
  localizeDecimals,
  PROFILE_FACT,
  RAYLU_SCREENS_CLAIM,
  RAYLU_SCREENS_CLAIM_PT,
  YEARS_OF_EXPERIENCE,
  YEARS_OF_EXPERIENCE_LABEL,
} from './profile';
import { PROFILE_TITLE, PROFILE_TITLE_PT } from './profile-title';
import { SITE_LOCALE, type SiteLocale } from './site-locale';
import { atSentenceStart } from './title-forms';

const CopySchema = z.string().trim().min(1);

const CvJobCopySchema = z.object({
  context: CopySchema.optional(),
  bullets: z.array(CopySchema).min(1),
});

const CvCopySchema = z.object({
  summary: CopySchema,
  jobs: z.record(z.string(), CvJobCopySchema),
  projectsHeading: CopySchema,
  projects: z.array(z.object({ project: CopySchema, name: CopySchema, text: CopySchema })).min(1),
  skills: z.array(z.object({ label: CopySchema, items: z.array(CopySchema).min(1) })).min(1),
});

export type CvCopy = z.infer<typeof CvCopySchema>;

const FUNDS_PHRASE_PT = `mais de ${FUNDS_SERVED} fundos com mais de US$ ${ASSETS_UNDER_MANAGEMENT_BILLIONS} bilhões em ativos`;
const LABS_PT = localizeDecimals(PROFILE_FACT.labsDelivered, SITE_LOCALE.pt);
const BANKING_CLIENTS_PT = localizeDecimals(PROFILE_FACT.bankingClients, SITE_LOCALE.pt);

const cvCopyEn: CvCopy = {
  summary: `${atSentenceStart(PROFILE_TITLE)} with ${YEARS_OF_EXPERIENCE_LABEL} of production software in payments, retail, banking and healthcare, now building LLM systems and the evals that decide whether they ship. At Raylu, an AI deal origination platform used by ${FUNDS_PHRASE}, I rebuilt the four main list screens investors work in. At Betsson I built the cashier platform behind ${PROFILE_FACT.txPerYear} transactions a year across 15+ regulated jurisdictions. On my own site, a live LLM endpoint moved to a newer model only after its CI eval passed, cutting cost per answer from ${askCostRange(SITE_LOCALE.en)}; the latest CI run (${LATEST_CI_EVAL_RUN.date}) ${askEvalScored(SITE_LOCALE.en, LATEST_CI_EVAL_RUN)}.`,
  jobs: {
    'career/raylu': {
      context: `AI deal origination for private markets: ${FUNDS_PHRASE}, 300,000+ sources scanned, $8M Series A, SOC 2 Type I and II.`,
      bullets: [
        'Rebuilt the company, pipeline, comparison and outreach screens, so funds shortlist, compare and contact founders in one place',
        RAYLU_SCREENS_CLAIM,
        'Took the pipelines route from 2,544 to 1,308 ms LCP, from 0.166 to zero layout shift and from 79 to 96 in Lighthouse performance, measured on local production builds',
        'Brought buttons without an accessible name down to 1 on every route measured, from 55 on the worst',
        'Fixed a team filter in Fastify, TypeORM and PostgreSQL that showed one owner 14 matches instead of the correct 74',
        'Built the table engine from zero on TanStack Table and React Query, with another engineer from its second month, held at 94.7% line and 85.4% branch coverage',
      ],
    },
    'career/betsson': {
      context:
        'Payments and cashier platform, under PCI-DSS audit, at a Nasdaq Stockholm-listed operator: €1.197B revenue and 31.1M registered customers in 2025.',
      bullets: [
        `Built the micro-frontend cashier that every deposit and payout across the group's brands passes through, ${PROFILE_FACT.txPerYear} transactions a year, in Angular, Nx and TypeScript`,
        'Designed deposit and withdrawal flows that recover from failed steps, across 15+ regulated jurisdictions',
        'Built the shared payment components in StencilJS for 5+ brands, 8+ languages and 10+ currencies',
        'Integrated Trustly for the Nordic markets and Yape for Peru, where Yape reaches about 16M monthly users',
        'Tested the KYC and payment flows against mocked providers, so an outage or an API change did not break the suite',
        'Built a 12-agent engineering system on GitHub Copilot for code generation, review, debugging and testing',
      ],
    },
    'career/confidential': {
      context:
        'Equipment maintenance platform: service orders, specialist scheduling and field visits.',
      bullets: [
        'Cut time to interactive about 52%, the bundle about 33% and initial load about 25% with concurrent RxJS loading and lazy loading',
        'Cut production updates from about 5 minutes to about 45 seconds, and rollbacks to about 1 minute, with Bash, SSH and NGINX',
        'Replaced a legacy tool with an Angular PWA in an Nx monorepo, with business rules free of framework code',
        'Built specialist scheduling with travel-time checks, and role-based access control with 29 permissions',
        'Upgraded Angular 17 to 19 and Nx 17 to 20 in stages, moving 52 of 54 components to OnPush',
      ],
    },
    'career/grupo-sbf': {
      context:
        "Owner of Centauro and of Nike's exclusive distributor in Brazil: R$7.9B gross revenue in 2022.",
      bullets: [
        'Lifted conversion about 10% through 20+ A/B experiments, each with a stop-loss agreed beforehand',
        'Cut page load about 32% on storefronts carrying R$2.5B of 2022 digital revenue, with Core Web Vitals about 12% better',
        "Rebuilt Nike Brazil's storefront on Next.js and React behind a BFF gateway, released in phases",
        `Built the design system shared by the Nike and Centauro storefronts, which serve ${PROFILE_FACT.peakMau} monthly users`,
        'Covered the four revenue-critical checkout journeys with integration tests, and mentored four junior engineers',
      ],
    },
    'career/encora': {
      context: "VMware Pathfinder, VMware's self-service portal for live product labs.",
      bullets: [
        `Built the portal behind ${PROFILE_FACT.labsDelivered} labs, where customers run products live in the browser before buying, on Angular 11 and NgRx`,
        'Stopped duplicate lab launches and cancelled stale requests with NgRx effects',
        'Fed the catalogue from the CMS, so copy changed without a deploy, and tracked the funnel from lab start to assessment',
      ],
    },
    'career/zup-itau': {
      context: `Itaú Unibanco's in-house engineering company. The bank had ${PROFILE_FACT.bankingClients} digital clients at the end of 2020, 1.2M of them businesses.`,
      bullets: [
        "Built Angular micro-frontends to replace Itaú's legacy business insurance application, journey by journey",
        "Made each insurer's flow configuration-driven, so a new partner needed no frontend code",
        'Built the showcase where businesses compare health, dental and life plans from 4+ insurers',
        'Gave each micro-frontend its own AWS pipeline, so it shipped without waiting for a full release',
      ],
    },
    'career/venturus': {
      bullets: [
        'Cut the API response time of a customs-compliance platform from about 40s to under 2s by moving its data from MongoDB to PostgreSQL, and of other endpoints from 2s to 200ms',
        'Built that platform end to end: Angular frontend, Express REST API and PostgreSQL',
        'Migrated document-heavy workloads from MongoDB to relational tables through a Node.js ETL pipeline that validated each record',
      ],
    },
    'career/mb-labs': {
      bullets: [
        'Delivered an offline-first textbook app for Android, iOS, Windows, macOS and Linux from one TypeScript core, with React Native and Electron',
        'Built the book installer with resumable downloads and file checks, so the app never opened a half-installed book',
        "Built a chat-based training platform for retail staff across Cia Hering's 800+ stores, with React, Node.js and MS SQL Server",
      ],
    },
  },
  projectsHeading: 'Projects',
  projects: [
    {
      project: 'ERIKUNHA.DEV',
      name: 'erikunha.dev',
      text: `A model change ships only after a CI eval that calls the real model passes. The last migration passed with ${askEvalFigures(SITE_LOCALE.en, MIGRATION_CI_EVAL_RUN)}. An MCP server exposes the endpoint.`,
    },
    {
      project: 'LEDGERLENS',
      name: 'LedgerLens',
      text: 'LangChain agent that investigates payment complaints with six tools and checks every claim against the cited evidence before answering.',
    },
    {
      project: 'VISIONLENS',
      name: 'VisionLens',
      text: 'TypeScript CLI that classifies images across seven vision providers and moves from a local model to the cloud when confidence is below 0.70.',
    },
    {
      project: 'REACT_GOOGLE_MAPS_API',
      name: 'React Google Maps API',
      text: 'Fixed an infinite re-render loop in the Directions API example of a library with about 2.3M weekly npm downloads. It had cost the docs site 61K+ unwanted API calls.',
    },
  ],
  skills: [
    {
      label: 'LLM Systems & Evaluation',
      items: [
        'eval harness design',
        'LLM-as-judge calibrated against labelled cases',
        'model migration gated on evals',
        'spend budgets',
        'tracing (Langfuse, OpenTelemetry)',
        'Anthropic, OpenAI and Google APIs',
        'Vercel AI SDK',
        'LangChain, LangGraph and LangSmith',
        'structured output with Zod',
      ],
    },
    {
      label: 'Agents & Guardrails',
      items: [
        'agent and sub-agent orchestration',
        'tool design',
        'Model Context Protocol (MCP) servers',
        'prompt-injection defense',
        'streaming leak detection',
        'kill switches',
      ],
    },
    {
      label: 'Backend & Data',
      items: [
        'Python',
        'Node.js',
        'Express',
        'Fastify',
        'REST APIs',
        'PostgreSQL',
        'MongoDB',
        'Redis',
        'MS SQL Server',
        'SQLite',
        'ETL pipelines',
        'WebSocket streaming',
      ],
    },
    {
      label: 'Product Engineering',
      items: [
        'TypeScript',
        'JavaScript (ES6+)',
        'React',
        'Next.js',
        'TanStack',
        'Tailwind CSS',
        'design systems',
        'micro-frontends',
        'Angular (RxJS, NgRx)',
        'Web Components (StencilJS)',
        'Vue.js',
        'Core Web Vitals',
        'WCAG 2.2 AA',
      ],
    },
    {
      label: 'Platform, Delivery & Quality',
      items: [
        'Docker',
        'NGINX',
        'AWS (S3, CloudFront, EC2, RDS)',
        'Vercel',
        'GitHub Actions',
        'Jenkins',
        'Nx monorepos',
        'Sentry',
        'Playwright',
        'Vitest',
        'Jest',
        'React Testing Library',
        'Storybook',
        'MSW',
        'WireMock',
        'mutation testing',
      ],
    },
  ],
};

const cvCopyPt: CvCopy = {
  summary: `${atSentenceStart(PROFILE_TITLE_PT)} com mais de ${YEARS_OF_EXPERIENCE} anos de software em produção em pagamentos, varejo, bancos e saúde, hoje construindo sistemas com LLMs e as avaliações que decidem se eles vão para produção. Na Raylu, plataforma de originação de deals com IA usada por ${FUNDS_PHRASE_PT}, reconstruí as quatro principais telas de listagem em que os investidores trabalham. Na Betsson construí a plataforma de caixa por onde passam mais de ${PROFILE_FACT.txPerYear.replace('+', '')} de transações por ano em mais de 15 jurisdições reguladas. No meu próprio site, um endpoint de LLM em produção só migrou para um modelo mais novo depois que sua avaliação no CI passou, cortando o custo por resposta de ${askCostRange(SITE_LOCALE.pt)}; a rodada de CI mais recente (${LATEST_CI_EVAL_RUN.date}) ${askEvalScored(SITE_LOCALE.pt, LATEST_CI_EVAL_RUN)}.`,
  jobs: {
    'career/raylu': {
      context: `Originação de negócios com IA para mercados privados: ${FUNDS_PHRASE_PT}, mais de 300.000 fontes varridas, Série A de US$ 8M, SOC 2 Tipo I e II.`,
      bullets: [
        'Reconstruí as telas de empresa, pipeline, comparação e prospecção, para os fundos selecionarem, compararem e contatarem fundadores em um só lugar',
        RAYLU_SCREENS_CLAIM_PT,
        'Levei a rota de pipelines de 2.544 para 1.308 ms de LCP, de 0,166 para zero de layout shift e de 79 para 96 de performance no Lighthouse, medidos em builds de produção locais',
        'Reduzi para 1 por rota medida os botões sem nome acessível, que eram 55 na pior rota',
        'Corrigi um filtro de time em Fastify, TypeORM e PostgreSQL que mostrava a um proprietário 14 correspondências em vez das 74 corretas',
        'Construí do zero o motor de tabelas em TanStack Table e React Query, com outro engenheiro a partir do segundo mês, mantido em 94,7% de cobertura de linhas e 85,4% de ramos',
      ],
    },
    'career/betsson': {
      context:
        'Plataforma de pagamentos e cashier, sob auditoria PCI-DSS, em uma operadora listada na Nasdaq Estocolmo: receita de €1,197B e 31,1M de clientes registrados em 2025.',
      bullets: [
        `Construí o cashier em micro-frontends por onde passam todos os depósitos e saques das marcas do grupo, ${PROFILE_FACT.txPerYear} transações por ano, em Angular, Nx e TypeScript`,
        'Desenhei fluxos de depósito e saque que se recuperam de etapas com falha, em mais de 15 jurisdições reguladas',
        'Construí os componentes de pagamento compartilhados em StencilJS para mais de 5 marcas, mais de 8 idiomas e mais de 10 moedas',
        'Integrei a Trustly para os mercados nórdicos e o Yape para o Peru, onde o Yape tem cerca de 16M de usuários mensais',
        'Testei os fluxos de KYC e pagamento contra provedores simulados, para que uma queda ou uma mudança de API não quebrasse a suíte',
        'Construí um sistema de engenharia com 12 agentes no GitHub Copilot para geração de código, revisão, depuração e testes',
      ],
    },
    'career/confidential': {
      context:
        'Plataforma de manutenção de equipamentos: ordens de serviço, agenda de especialistas e visitas de campo.',
      bullets: [
        'Cortei o time to interactive em cerca de 52%, o bundle em cerca de 33% e o carregamento inicial em cerca de 25%, com carregamento concorrente em RxJS e lazy loading',
        'Reduzi as atualizações de produção de cerca de 5 minutos para cerca de 45 segundos, e os rollbacks para cerca de 1 minuto, com Bash, SSH e NGINX',
        'Troquei uma ferramenta legada por um PWA Angular em um monorepo Nx, com as regras de negócio livres de código de framework',
        'Construí a agenda de especialistas com checagem de tempo de deslocamento, e o controle de acesso por papéis com 29 permissões',
        'Atualizei o Angular do 17 para o 19 e o Nx do 17 para o 20 em etapas, levando 52 de 54 componentes para OnPush',
      ],
    },
    'career/grupo-sbf': {
      context:
        'Dona da Centauro e da distribuidora exclusiva da Nike no Brasil: R$ 7,9B de receita bruta em 2022.',
      bullets: [
        'Elevei a conversão em cerca de 10% com mais de 20 experimentos A/B, cada um com critério de parada combinado antes',
        'Reduzi o tempo de carregamento em cerca de 32% em lojas virtuais com R$ 2,5B de receita digital em 2022, com Core Web Vitals cerca de 12% melhores',
        'Reconstruí a loja virtual da Nike Brasil em Next.js e React atrás de um gateway BFF, lançada em fases',
        `Construí o design system compartilhado pelas lojas virtuais da Nike e da Centauro, que atendem ${PROFILE_FACT.peakMau} usuários mensais`,
        'Cobri as quatro jornadas de checkout críticas para a receita com testes de integração, e mentorei quatro engenheiros juniores',
      ],
    },
    'career/encora': {
      context:
        'VMware Pathfinder, o portal de autoatendimento da VMware para labs de produto ao vivo.',
      bullets: [
        `Construí o portal por trás de ${LABS_PT} de labs, onde clientes usam os produtos ao vivo no navegador antes de comprar, em Angular 11 e NgRx`,
        'Impedi lançamentos duplicados de labs e cancelei requisições obsoletas com efeitos NgRx',
        'Alimentei o catálogo pelo CMS, para o texto mudar sem deploy, e medi o funil do início do lab à avaliação',
      ],
    },
    'career/zup-itau': {
      context: `Empresa de engenharia do Itaú Unibanco. O banco tinha ${BANKING_CLIENTS_PT} de clientes digitais no fim de 2020, 1,2M deles empresas.`,
      bullets: [
        'Construí micro-frontends Angular para substituir, jornada por jornada, o fluxo legado de contratação de seguro empresarial do Itaú',
        'Tornei o fluxo de cada seguradora configurável, para que uma nova parceira não exigisse código de frontend',
        'Construí a vitrine em que empresas comparam planos de saúde, odontológicos e de vida de mais de 4 seguradoras',
        'Dei a cada micro-frontend sua própria pipeline na AWS, para ir ao ar sem esperar uma release completa',
      ],
    },
    'career/venturus': {
      bullets: [
        'Reduzi a resposta da API de uma plataforma aduaneira de cerca de 40s para menos de 2s, movendo os dados do MongoDB para PostgreSQL, e outros endpoints de 2s para 200ms',
        'Construí essa plataforma de ponta a ponta: frontend Angular, API REST em Express e PostgreSQL',
        'Migrei cargas com muitos documentos do MongoDB para tabelas relacionais com uma pipeline ETL em Node.js que validava cada registro',
      ],
    },
    'career/mb-labs': {
      bullets: [
        'Entreguei um app de livros didáticos offline-first para Android, iOS, Windows, macOS e Linux a partir de um só núcleo TypeScript, com React Native e Electron',
        'Construí o instalador de livros com downloads retomáveis e checagem de arquivos, para o app nunca abrir um livro instalado pela metade',
        'Construí uma plataforma de treinamento por chat para equipes de mais de 800 lojas da Cia Hering, com React, Node.js e MS SQL Server',
      ],
    },
  },
  projectsHeading: 'Projetos',
  projects: [
    {
      project: 'ERIKUNHA.DEV',
      name: 'erikunha.dev',
      text: `Uma troca de modelo só vai ao ar depois de passar por uma avaliação no CI com chamadas reais ao modelo. A última migração passou com ${askEvalFigures(SITE_LOCALE.pt, MIGRATION_CI_EVAL_RUN)}. Um servidor MCP expõe o endpoint.`,
    },
    {
      project: 'LEDGERLENS',
      name: 'LedgerLens',
      text: 'Agente LangChain que investiga reclamações de pagamento com seis ferramentas e confere cada afirmação contra a evidência citada antes de responder.',
    },
    {
      project: 'VISIONLENS',
      name: 'VisionLens',
      text: 'CLI em TypeScript que classifica imagens entre sete provedores de visão e passa do modelo local para a nuvem quando a confiança fica abaixo de 0,70.',
    },
    {
      project: 'REACT_GOOGLE_MAPS_API',
      name: 'React Google Maps API',
      text: 'Corrigi um loop infinito de re-renderização no exemplo da Directions API de uma biblioteca com cerca de 2,3M de downloads semanais no npm. Ele custou ao site de docs mais de 61 mil chamadas indesejadas à API.',
    },
  ],
  skills: [
    {
      label: 'Sistemas LLM e Avaliação',
      items: [
        'design de harness de avaliação',
        'LLM-as-judge calibrado contra casos rotulados',
        'migração de modelo condicionada a avaliações',
        'orçamentos de gasto',
        'tracing (Langfuse, OpenTelemetry)',
        'APIs da Anthropic, OpenAI e Google',
        'Vercel AI SDK',
        'LangChain, LangGraph e LangSmith',
        'saída estruturada com Zod',
      ],
    },
    {
      label: 'Agentes e Guardrails',
      items: [
        'orquestração de agentes e subagentes',
        'design de ferramentas',
        'servidores Model Context Protocol (MCP)',
        'defesa contra prompt injection',
        'detecção de vazamento em streaming',
        'kill switches',
      ],
    },
    {
      label: 'Backend e Dados',
      items: [
        'Python',
        'Node.js',
        'Express',
        'Fastify',
        'APIs REST',
        'PostgreSQL',
        'MongoDB',
        'Redis',
        'MS SQL Server',
        'SQLite',
        'pipelines ETL',
        'streaming WebSocket',
      ],
    },
    {
      label: 'Engenharia de Produto',
      items: [
        'TypeScript',
        'JavaScript (ES6+)',
        'React',
        'Next.js',
        'TanStack',
        'Tailwind CSS',
        'design systems',
        'micro-frontends',
        'Angular (RxJS, NgRx)',
        'Web Components (StencilJS)',
        'Vue.js',
        'Core Web Vitals',
        'WCAG 2.2 AA',
      ],
    },
    {
      label: 'Plataforma, Entrega e Qualidade',
      items: [
        'Docker',
        'NGINX',
        'AWS (S3, CloudFront, EC2, RDS)',
        'Vercel',
        'GitHub Actions',
        'Jenkins',
        'monorepos Nx',
        'Sentry',
        'Playwright',
        'Vitest',
        'Jest',
        'React Testing Library',
        'Storybook',
        'MSW',
        'WireMock',
        'mutation testing',
      ],
    },
  ],
};

export const cvCopy: Record<SiteLocale, CvCopy> = {
  [SITE_LOCALE.en]: CvCopySchema.parse(cvCopyEn),
  [SITE_LOCALE.pt]: CvCopySchema.parse(cvCopyPt),
};
