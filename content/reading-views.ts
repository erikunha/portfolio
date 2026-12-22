import { z } from 'zod';
import {
  askCostRange,
  askEvalFigures,
  askEvalScored,
  LATEST_CI_EVAL_RUN,
  MIGRATION_CI_EVAL_RUN,
} from './ask-eval-runs';
import { communityEvent } from './community';
import { credentials } from './credentials';
import { education } from './education';
import { gitLog, workModeLabel } from './git-log';
import { heroContent } from './hero';
import { HIRE_ACCESSIBLE_NAME, NAV_VOCABULARY } from './nav';
import {
  ASSETS_UNDER_MANAGEMENT_BILLIONS,
  FUNDS_PHRASE,
  FUNDS_SERVED,
  formatLanguages,
  PROFILE_FACT,
  profile,
  profilePresentation,
  profileStack,
  RAYLU_SCREENS_CLAIM,
  RAYLU_SCREENS_CLAIM_PT,
  YEARS_OF_EXPERIENCE,
  YEARS_OF_EXPERIENCE_LABEL,
} from './profile';
import { projects } from './projects';
import { READING_PATHS } from './reading-paths';
import {
  CvDocumentSchema,
  CvJsonLdSchema,
  type ReadingViews,
  ReadingViewsSchema,
  SummaryDocumentSchema,
} from './schemas';
import { OG_IMAGE_PATH, PERSON_ID, PERSON_SAME_AS } from './seo';
import { localizedPath, SITE_HTML_LANG, SITE_LOCALE, type SiteLocale } from './site-locale';
import { social } from './social';

export { READING_PATHS };

const SITE_ORIGIN_PATTERN = /^(https?:\/\/)www\./;
const PROTOCOL_PATTERN = /^https?:\/\//;
const TERMINAL_PUNCTUATION_PATTERN = /[.!?]$/;
const FRAGMENT_SEPARATOR_PATTERN = /;\s+/;
const STACK_SEPARATOR = ' · ';
const TITLE_SEPARATOR = ' · ';
const HOME_PATH = '/';
const SUMMARY_PROJECT_COUNT = 3;
const WORD_SEPARATOR = '_';

const pageTitleWith = (presentation: { title: string }, page: string) =>
  [profile.displayName, page, presentation.title].join(TITLE_SEPARATOR);

const sharedViewFor = (locale: SiteLocale): ReadingViews['shared'] => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    hire: {
      label: NAV_VOCABULARY[locale].hire,
      ariaLabel: HIRE_ACCESSIBLE_NAME[locale],
      href: social.linkedin,
    },
    newTabHint: pt ? '(abre em uma nova guia)' : '(opens in a new tab)',
    ogImage: { path: '/og.png', width: 1200, height: 630 },
  };
};

const cvHeadingsFor = (locale: SiteLocale): ReadingViews['cv']['headings'] => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    summary: pt ? 'Resumo' : 'Summary',
    experience: pt ? 'Experiência' : 'Experience',
    skills: pt ? 'Habilidades' : 'Skills',
    certifications: pt ? 'Certificações' : 'Certifications',
    community: pt ? 'Comunidade' : 'Community',
    education: pt ? 'Formação' : 'Education',
    contact: pt ? 'Contato' : 'Contact',
  };
};

const cvViewFor = (locale: SiteLocale): ReadingViews['cv'] => {
  const pt = locale === SITE_LOCALE.pt;
  const presentation = profilePresentation[locale];
  return {
    path: localizedPath(locale, READING_PATHS.cv),
    title: pageTitleWith(presentation, pt ? 'Currículo' : 'CV'),
    description: pt
      ? `${profile.displayName}, ${presentation.title}. Currículo legível e imprimível.`
      : `${profile.displayName}, ${profile.title}. Readable, printable CV.`,
    summaryLinkLabel: NAV_VOCABULARY[locale].summary,
    pdf: {
      href: pt ? '/erik-cunha-cv-pt.pdf' : '/erik-cunha-cv.pdf',
      label: pt ? 'BAIXAR CURRÍCULO (PDF)' : 'DOWNLOAD CV (PDF)',
    },
    headings: cvHeadingsFor(locale),
    credentialLabels: {
      ANGULAR_DEVELOPER: pt ? 'Desenvolvedor Angular' : 'Angular Developer',
      ENGLISH: pt ? 'Inglês' : 'English',
      INTL_DEGREE: pt ? 'Diploma internacional' : 'International degree',
    },
    credentialBadges: {
      ANGULAR_DEVELOPER: pt ? 'Certificado' : 'Certified',
      ENGLISH: 'IELTS General Training',
      INTL_DEGREE: pt ? 'Verificado pela WES' : 'WES verified',
    },
  };
};

const summaryViewFor = (locale: SiteLocale): ReadingViews['summary'] => {
  const pt = locale === SITE_LOCALE.pt;
  const presentation = profilePresentation[locale];
  return {
    path: localizedPath(locale, READING_PATHS.summary),
    title: pageTitleWith(presentation, pt ? 'Resumo de 30s' : '30s summary'),
    description: pt
      ? `${profile.displayName}, ${presentation.title}. Números, projetos, stack e contato em uma tela.`
      : `${profile.displayName}, ${profile.title}. Stats, projects, stack and contact on one screen.`,
    cvLinkLabel: pt ? 'VER_CV' : 'VIEW_CV',
    statsLabel: pt ? 'Números-chave' : 'Key numbers',
    experienceLabel: pt ? 'mais de 8 anos' : '8+ years',
    projectNames: projects[locale].slice(0, SUMMARY_PROJECT_COUNT).map((project) => project.name),
    stack: { core: profileStack.core, ai: profileStack.ai },
    stackLabels: {
      core: pt ? 'Stack principal' : 'Core stack',
      ai: pt ? 'Stack de IA' : 'AI stack',
    },
    headings: {
      projects: pt ? 'Projetos' : 'Projects',
      stack: pt ? 'Stack' : 'Tech stack',
      contact: pt ? 'Contato' : 'Contact',
    },
  };
};

const readingViewsFor = (locale: SiteLocale): ReadingViews => {
  return ReadingViewsSchema.parse({
    shared: sharedViewFor(locale),
    cv: cvViewFor(locale),
    summary: summaryViewFor(locale),
  });
};

export const readingViews: Record<SiteLocale, ReadingViews> = {
  [SITE_LOCALE.en]: readingViewsFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: readingViewsFor(SITE_LOCALE.pt),
};

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const toSentence = (fragment: string): string => {
  const sentence = capitalise(fragment.trim());
  return TERMINAL_PUNCTUATION_PATTERN.test(sentence) ? sentence : `${sentence}.`;
};

const spaced = (label: string) => label.replaceAll(WORD_SEPARATOR, ' ');

const siteLabel = social.site.replace(SITE_ORIGIN_PATTERN, '$1').replace(PROTOCOL_PATTERN, '');

const labelOf = (locale: SiteLocale, key: string): string => {
  const label = readingViews[locale].cv.credentialLabels[key];
  if (!label) throw new Error(`reading views: no CV label for credential "${key}"`);
  return label;
};

const badgeOf = (locale: SiteLocale, key: string): string => {
  const badge = readingViews[locale].cv.credentialBadges[key];
  if (!badge) throw new Error(`reading views: no CV badge for credential "${key}"`);
  return badge;
};

const RESUME_SUMMARY: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: `Software engineer with ${YEARS_OF_EXPERIENCE_LABEL} of production software in payments, retail and banking, from Node.js, Python, PostgreSQL and MongoDB backends to Next.js and Angular frontends, now building LLM systems and the evals that decide whether they ship. At Raylu, an AI deal origination platform used by ${FUNDS_PHRASE}, I ${RAYLU_SCREENS_CLAIM}; one filter fix took an owner's matches from 14 to the correct 75. At Betsson I built the cashier platform behind ${PROFILE_FACT.txPerYear} transactions a year across 15+ regulated jurisdictions, with recovery paths for failed steps. On my own site, a live LLM endpoint moved to a newer model only after its CI eval passed (${askEvalFigures(SITE_LOCALE.en, MIGRATION_CI_EVAL_RUN)}), which cut the cost per answer from ${askCostRange(SITE_LOCALE.en)}; the latest CI run (${LATEST_CI_EVAL_RUN.date}) ${askEvalScored(SITE_LOCALE.en, LATEST_CI_EVAL_RUN)}.`,
  [SITE_LOCALE.pt]: `Engenheiro de software com mais de ${YEARS_OF_EXPERIENCE} anos de software em produção em pagamentos, varejo e bancos, de backends em Node.js, Python, PostgreSQL e MongoDB a frontends em Next.js e Angular, hoje construindo sistemas com LLMs e as avaliações que decidem se eles vão para produção. Na Raylu, plataforma de originação de negócios com IA usada por mais de ${FUNDS_SERVED} fundos com US$ ${ASSETS_UNDER_MANAGEMENT_BILLIONS}B+ em ativos, ${RAYLU_SCREENS_CLAIM_PT}; uma correção de filtro levou as correspondências de um proprietário de 14 para os 75 corretos. Na Betsson, construí a plataforma de cashier por onde passam ${PROFILE_FACT.txPerYear} transações por ano em mais de 15 jurisdições reguladas, com caminhos de recuperação para etapas que falham. No meu próprio site, um endpoint de LLM no ar só migrou para um modelo mais novo depois que a avaliação no CI passou (${askEvalFigures(SITE_LOCALE.pt, MIGRATION_CI_EVAL_RUN)}), o que levou o custo por resposta de ${askCostRange(SITE_LOCALE.pt)}; a rodada de CI mais recente (${LATEST_CI_EVAL_RUN.date}) ${askEvalScored(SITE_LOCALE.pt, LATEST_CI_EVAL_RUN)}.`,
};

type CvSkillGroup = { label: string; items: string[] };

const CV_SKILLS: Record<SiteLocale, CvSkillGroup[]> = {
  [SITE_LOCALE.en]: [
    {
      label: 'LLM Systems & Evaluation',
      items: [
        'eval harness design',
        'corpora graded on end state',
        'LLM-as-judge calibrated against human labels with an agreement floor',
        'failure taxonomies',
        'spend budgets reserved before each model call',
        'model migration gated on evals',
        'tracing (Langfuse, OpenTelemetry)',
        'Vercel AI SDK and AI Gateway',
        'LangChain, LangGraph and LangSmith',
        'structured output validation with Zod',
      ],
    },
    {
      label: 'Agents & Guardrails',
      items: [
        'agent and sub-agent orchestration',
        'tool-surface design',
        'Model Context Protocol (MCP) servers',
        'prompt-injection defense at the request boundary',
        'streaming leak detection',
        'kill switches',
        'policy guards that fail closed',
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
        'JSON:API',
        'webhooks',
        'backend-for-frontend layers',
        'PostgreSQL',
        'TypeORM',
        'MongoDB',
        'Redis',
        'MS SQL Server',
        'query optimization',
        'ETL pipelines',
        'WebSocket streaming (STOMP/SockJS)',
      ],
    },
    {
      label: 'Product Engineering',
      items: [
        'TypeScript',
        'JavaScript (ES6+)',
        'React',
        'Next.js',
        'TanStack Table and Query',
        'Plate',
        'Tailwind CSS',
        'Radix UI',
        'styled-components',
        'design systems',
        'micro-frontends',
        'Angular (RxJS, NgRx)',
        'Redux Toolkit',
        'Web Components (StencilJS)',
        'Vue.js',
        'React Native',
        'Electron',
      ],
    },
    {
      label: 'Web Platform & Accessibility',
      items: [
        'SSR, SSG and ISR',
        'rendering and state architecture',
        'async state machines with RxJS and NgRx',
        'URL-synchronized and versioned view state',
        'grid virtualization',
        'Core Web Vitals (LCP, INP, CLS)',
        'WCAG 2.2 AA and WAI-ARIA',
        'i18n',
        'technical SEO',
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
        'Chromatic',
        'MSW',
        'WireMock',
        'mutation testing (Stryker)',
        'Husky',
        'ESLint',
      ],
    },
  ],
  [SITE_LOCALE.pt]: [
    {
      label: 'Sistemas LLM e Avaliação',
      items: [
        'desenho de harness de avaliação',
        'corpora avaliados pelo estado final',
        'LLM-as-judge calibrado contra rótulos humanos com piso de concordância',
        'taxonomias de falha',
        'orçamentos de gasto reservados antes de cada chamada ao modelo',
        'migração de modelo condicionada a avaliações',
        'tracing (Langfuse, OpenTelemetry)',
        'Vercel AI SDK e AI Gateway',
        'LangChain, LangGraph e LangSmith',
        'validação de saída estruturada com Zod',
      ],
    },
    {
      label: 'Agentes e Guardrails',
      items: [
        'orquestração de agentes e sub-agentes',
        'desenho da superfície de ferramentas',
        'servidores Model Context Protocol (MCP)',
        'defesa contra prompt injection na borda da requisição',
        'detecção de vazamento em streaming',
        'kill switches',
        'políticas de guarda que falham fechadas',
      ],
    },
    {
      label: 'Backend e Dados',
      items: [
        'Python',
        'Node.js',
        'Express',
        'Fastify',
        'REST APIs',
        'JSON:API',
        'webhooks',
        'camadas backend-for-frontend',
        'PostgreSQL',
        'TypeORM',
        'MongoDB',
        'Redis',
        'MS SQL Server',
        'otimização de queries',
        'pipelines ETL',
        'streaming WebSocket (STOMP/SockJS)',
      ],
    },
    {
      label: 'Engenharia de Produto',
      items: [
        'TypeScript',
        'JavaScript (ES6+)',
        'React',
        'Next.js',
        'TanStack Table e Query',
        'Plate',
        'Tailwind CSS',
        'Radix UI',
        'styled-components',
        'design systems',
        'micro-frontends',
        'Angular (RxJS, NgRx)',
        'Redux Toolkit',
        'Web Components (StencilJS)',
        'Vue.js',
        'React Native',
        'Electron',
      ],
    },
    {
      label: 'Plataforma Web e Acessibilidade',
      items: [
        'SSR, SSG e ISR',
        'arquitetura de renderização e de estado',
        'máquinas de estado assíncronas com RxJS e NgRx',
        'estado de visão sincronizado com a URL e versionado',
        'virtualização de grids',
        'Core Web Vitals (LCP, INP, CLS)',
        'WCAG 2.2 AA e WAI-ARIA',
        'i18n',
        'SEO técnico',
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
        'Chromatic',
        'MSW',
        'WireMock',
        'mutation testing (Stryker)',
        'Husky',
        'ESLint',
      ],
    },
  ],
};

const cvDocumentFor = (locale: SiteLocale) => {
  const event = communityEvent[locale];
  return CvDocumentSchema.parse({
    name: profile.displayName,
    role: profilePresentation[locale].title,
    location: `${profile.city}, ${profilePresentation[locale].country}`,
    links: [
      { label: social.email, href: `mailto:${social.email}`, external: false },
      { label: siteLabel, href: social.site, external: true },
      { label: 'LinkedIn', href: social.linkedin, external: true },
      { label: 'GitHub', href: social.github, external: true },
    ],
    summary: RESUME_SUMMARY[locale],
    experience: gitLog[locale].map((entry) => ({
      key: entry.hash,
      company: entry.company,
      companyUrl: entry.companyUrl,
      meta: [
        entry.role,
        `${entry.location} (${workModeLabel(locale, entry.workMode)})`,
        entry.date,
      ].join(STACK_SEPARATOR),
      context: entry.context,
      bullets: (entry.highlights.length > 0
        ? entry.highlights
        : entry.body
            .flatMap((line) => line.split(FRAGMENT_SEPARATOR_PATTERN))
            .filter((fragment) => fragment.trim().length > 0)
      ).map(toSentence),
    })),
    skills: CV_SKILLS[locale],
    certifications: credentials.map((entry) => ({
      key: entry.label,
      label: labelOf(locale, entry.label),
      value: [badgeOf(locale, entry.label), entry.evidence].join(STACK_SEPARATOR),
    })),
    community: {
      heading: [spaced(event.name), event.year, event.role].join(STACK_SEPARATOR),
      href: event.link.href,
      bullets: event.bullets.map(toSentence),
      status: toSentence(event.statusLine),
    },
    education: education[locale].map((entry) => ({
      key: entry.id,
      label: entry.degree,
      value: [entry.institution, entry.location, entry.period, entry.focus]
        .filter((part): part is string => Boolean(part))
        .join(STACK_SEPARATOR),
    })),
    languages:
      locale === SITE_LOCALE.pt
        ? profilePresentation[SITE_LOCALE.pt].languagesLine
        : formatLanguages(profile.languages),
    email: social.email,
  });
};

export const cvDocument: Record<SiteLocale, ReturnType<typeof cvDocumentFor>> = {
  [SITE_LOCALE.en]: cvDocumentFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: cvDocumentFor(SITE_LOCALE.pt),
};

const summaryDocumentFor = (locale: SiteLocale) => {
  const views = readingViews[locale];
  const summaryProjects = views.summary.projectNames.map((name) => {
    const project = projects[locale].find((entry) => entry.name === name);
    const stat = project?.stats[0];
    if (!project || !stat) throw new Error(`reading views: project "${name}" has no stat to show`);
    return {
      name,
      label: stat.label,
      value: stat.value,
      description: project.description,
    };
  });
  return SummaryDocumentSchema.parse({
    name: profile.displayName,
    tagline: profilePresentation[locale].title,
    technologyLine: profile.technologyLine,
    context: [
      profilePresentation[locale].location,
      profile.currentEmployer.name,
      views.summary.experienceLabel,
    ].join(STACK_SEPARATOR),
    employer: { name: profile.currentEmployer.name, url: profile.currentEmployer.url },
    stats: heroContent[locale].stats,
    projects: summaryProjects,
    languages: cvDocument[locale].languages,
    email: social.email,
  });
};

export const summaryDocument: Record<SiteLocale, ReturnType<typeof summaryDocumentFor>> = {
  [SITE_LOCALE.en]: summaryDocumentFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: summaryDocumentFor(SITE_LOCALE.pt),
};

const PROFILE_PAGE_TYPE = 'ProfilePage';

const ProfilePageJsonLdSchema = CvJsonLdSchema.extend({
  inLanguage: z.string().min(1),
  mainEntity: CvJsonLdSchema.shape.mainEntity.extend({ '@id': z.url(), image: z.url() }),
});

export type ProfilePageJsonLdNode = z.infer<typeof ProfilePageJsonLdSchema>;

const pageUrl = (path: string) => (path === HOME_PATH ? social.site : `${social.site}${path}`);

const profilePageJsonLdFor = (locale: SiteLocale, path: string, name: string) =>
  ProfilePageJsonLdSchema.parse({
    '@context': 'https://schema.org',
    '@type': PROFILE_PAGE_TYPE,
    url: pageUrl(path),
    name,
    inLanguage: SITE_HTML_LANG[locale],
    mainEntity: {
      '@type': 'Person',
      '@id': PERSON_ID,
      name: profile.fullName,
      jobTitle: profilePresentation[locale].title,
      url: social.site,
      image: `${social.site}${OG_IMAGE_PATH}`,
      sameAs: PERSON_SAME_AS,
      worksFor: {
        '@type': 'Organization',
        name: profile.currentEmployer.name,
        url: profile.currentEmployer.url,
      },
    },
  });

const cvJsonLdFor = (locale: SiteLocale) =>
  profilePageJsonLdFor(locale, readingViews[locale].cv.path, readingViews[locale].cv.title);

const homeJsonLdFor = (locale: SiteLocale) =>
  profilePageJsonLdFor(
    locale,
    localizedPath(locale, HOME_PATH),
    profilePresentation[locale].pageTitle,
  );

export const cvJsonLdByLocale: Record<SiteLocale, ReturnType<typeof cvJsonLdFor>> = {
  [SITE_LOCALE.en]: cvJsonLdFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: cvJsonLdFor(SITE_LOCALE.pt),
};

export const cvJsonLd = cvJsonLdByLocale[SITE_LOCALE.en];

export const homeJsonLdByLocale: Record<SiteLocale, ProfilePageJsonLdNode> = {
  [SITE_LOCALE.en]: homeJsonLdFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: homeJsonLdFor(SITE_LOCALE.pt),
};
