import { SHELL_PROMPT } from './brand';
import { companyLabel } from './display-labels';
import { experienceDetail } from './experience-detail';
import {
  ASSETS_UNDER_MANAGEMENT_BILLIONS,
  FUNDS_PHRASE,
  FUNDS_SERVED,
  localizeDecimals,
  PROFILE_FACT,
  profile,
  profilePresentation,
  RAYLU_SCREENS_CLAIM,
} from './profile';
import { CV_LINK_LABEL, READING_PATHS } from './reading-paths';
import {
  CareerCopySchema,
  CONFIDENTIAL_COMPANY,
  type GitCommit,
  GitCommitSchema,
  type WorkMode,
} from './schemas';
import { localizedPath, SITE_LOCALE, type SiteLocale } from './site-locale';

const latestRoles = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return [
    {
      hash: 'b2e6a19f4c8d3057e1a9b6c2d8f40e73a5c1908d',
      deco: '(HEAD -> main, tag: v8.0)',
      date: pt ? 'jun/2026 - atual' : 'Jun 2026 - Present',
      branch: 'career/raylu',
      type: 'career',
      company: profile.currentEmployer.name,
      companyUrl: profile.currentEmployer.url,
      role: pt ? 'Engenheiro de Software Sênior' : 'Senior Software Engineer',
      startMonth: '2026-06',
      endMonth: null,
      location: pt ? 'Nova York, EUA' : 'New York, US',
      workMode: 'remote',
      domain: profilePresentation[locale].employerContext,
      body: [
        pt
          ? `reconstruiu as quatro principais telas de listagem em que os investidores trabalham, em Next.js, React e TypeScript com TanStack Table e Query, sobre Fastify, TypeORM e PostgreSQL, para mais de ${FUNDS_SERVED} fundos com mais de US$ ${ASSETS_UNDER_MANAGEMENT_BILLIONS} bilhões em ativos; uma correção de filtro levou as correspondências de um owner de 14 para os 74 corretos.`
          : `${RAYLU_SCREENS_CLAIM}, for ${FUNDS_PHRASE}; one filter fix took an owner's matches from 14 to the correct 74.`,
      ],
    },
    {
      hash: '7f3a2bc09f8e1d4c2b6a5d3e8c1f2a7b9d4e6c0a',
      deco: '(tag: v7.0)',
      date: pt ? 'mar/2025 - mai/2026' : 'Mar 2025 - May 2026',
      branch: 'career/betsson',
      type: 'career',
      company: 'Betsson Group',
      companyUrl: 'https://betssongroup.com',
      role: pt ? 'Engenheiro de Software Sênior' : 'Senior Software Engineer',
      startMonth: '2025-03',
      endMonth: '2026-05',
      location: 'Malta',
      workMode: 'hybrid',
      domain: pt ? 'jogos online e pagamentos' : 'online gaming and payments',
      body: [
        pt
          ? `construiu a plataforma de caixa por onde passam ${PROFILE_FACT.txPerYear} transações por ano em mais de 15 jurisdições reguladas, sob auditoria PCI-DSS, em um grupo com 31,1M de clientes.`
          : `built the cashier platform behind ${PROFILE_FACT.txPerYear} transactions a year across 15+ regulated jurisdictions, under PCI-DSS audit, for a group with 31.1M customers.`,
      ],
    },
  ];
};

const midCareerRoles = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return [
    {
      hash: '4a9e1d886b3f2c7e0a8d5b9c1e6f4a2b3d7e8c01',
      deco: '(tag: v6.0)',
      date: pt ? 'mar/2023 - mar/2025' : 'Mar 2023 - Mar 2025',
      branch: 'career/confidential',
      type: 'career',
      company: CONFIDENTIAL_COMPANY,
      role: pt ? 'Engenheiro de Software Sênior' : 'Senior Software Engineer',
      startMonth: '2023-03',
      endMonth: '2025-03',
      location: pt ? 'Canadá' : 'Canada',
      workMode: 'remote',
      body: [
        pt
          ? 'reconstruiu uma plataforma de manutenção de equipamentos em Angular: time to interactive ~52% menor, bundle ~33% menor, atualização em produção de ~5 min para ~45 s.'
          : 'rebuilt an equipment maintenance platform on Angular: time to interactive down ~52%, bundle down ~33%, production updates from ~5 min to ~45 s.',
      ],
    },
    {
      hash: '5b6f0a4c8d9e1b3a7c2f5d8b0a4e6c9f1b3d7a02',
      deco: '(tag: v5.0)',
      date: pt ? 'dez/2021 - mar/2023' : 'Dec 2021 - Mar 2023',
      branch: 'career/grupo-sbf',
      type: 'career',
      company: 'Grupo SBF (Nike / Centauro)',
      companyUrl: 'https://www.gruposbf.com.br',
      role: pt ? 'Engenheiro de Software' : 'Software Engineer',
      startMonth: '2021-12',
      endMonth: '2023-03',
      location: pt ? 'São Paulo, Brasil' : 'São Paulo, Brazil',
      workMode: 'remote',
      domain: pt ? 'e-commerce de varejo esportivo' : 'sports retail e-commerce',
      body: [
        pt
          ? `elevou a conversão em ~10% com mais de 20 experimentos A/B e reduziu o carregamento em ~32% nas lojas virtuais da Nike Brasil e da Centauro (${PROFILE_FACT.peakMau} usuários mensais, R$ 2,5B de receita digital em 2022); mentorou quatro engenheiros juniores.`
          : `lifted conversion ~10% through 20+ A/B experiments and cut page load ~32% on the Nike Brazil and Centauro storefronts (${PROFILE_FACT.peakMau} monthly users, R$2.5B digital revenue in 2022); mentored four junior engineers.`,
      ],
    },
  ];
};

const enterpriseRoles = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return [
    {
      hash: '3d4e8c1a5b9f2c7e6d3a8b1c4e5f9d2a7b6c0e8d',
      deco: '(tag: v4.0)',
      date: pt ? 'jan/2021 - dez/2021' : 'Jan 2021 - Dec 2021',
      branch: 'career/encora',
      type: 'career',
      company: pt ? 'Encora (antiga Daitan)' : 'Encora (formerly Daitan)',
      companyUrl: 'https://www.linkedin.com/company/encorainc/',
      role: pt ? 'Engenheiro de Software' : 'Software Engineer',
      startMonth: '2021-01',
      endMonth: '2021-12',
      location: pt ? 'Campinas, Brasil' : 'Campinas, Brazil',
      workMode: 'remote',
      domain: pt ? 'software enterprise em nuvem' : 'enterprise cloud software',
      body: [
        pt
          ? `construiu em Angular 11 e NgRx o portal VMware Pathfinder, por trás de ${localizeDecimals(PROFILE_FACT.labsDelivered, locale)} de labs de produto ao vivo.`
          : `built the VMware Pathfinder portal behind ${PROFILE_FACT.labsDelivered} live product labs, on Angular 11 and NgRx.`,
      ],
    },
    {
      hash: '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a01',
      deco: '(tag: v3.0)',
      date: pt ? 'abr/2020 - jan/2021' : 'Apr 2020 - Jan 2021',
      branch: 'career/zup-itau',
      type: 'career',
      company: 'Zup Innovation (Itaú Unibanco)',
      companyUrl: 'https://zup.com.br',
      role: pt ? 'Engenheiro de Software' : 'Software Engineer',
      startMonth: '2020-04',
      endMonth: '2021-01',
      location: pt ? 'Campinas, Brasil' : 'Campinas, Brazil',
      workMode: 'remote',
      domain: pt ? 'seguros empresariais' : 'business insurance',
      body: [
        pt
          ? 'construiu micro-frontends com Angular Elements para substituir a contratação legada de seguro empresarial do Itaú (24,2M de clientes digitais).'
          : `built Angular Elements micro-frontends to replace Itaú's legacy business insurance application (${PROFILE_FACT.bankingClients} digital clients).`,
      ],
    },
  ];
};

const earliestRoles = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return [
    {
      hash: '9c8b7a6e5d4f3c2b1a0e9d8c7b6a5e4f3d2c1b0a',
      deco: '(tag: v2.0)',
      date: pt ? 'fev/2019 - abr/2020' : 'Feb 2019 - Apr 2020',
      branch: 'career/venturus',
      type: 'career',
      company: 'Venturus',
      companyUrl: 'https://www.venturus.org.br',
      role: pt ? 'Engenheiro Full Stack' : 'Full-Stack Engineer',
      startMonth: '2019-02',
      endMonth: '2020-04',
      location: pt ? 'Campinas, Brasil' : 'Campinas, Brazil',
      workMode: 'on-site',
      domain: pt ? 'P&D aplicado' : 'applied R&D',
      body: [
        pt
          ? 'reduziu a resposta de uma API de 40s para <2s com a migração de MongoDB para PostgreSQL, por uma pipeline ETL em Node.js.'
          : 'cut an API from 40s to <2s by migrating MongoDB to PostgreSQL through a Node.js ETL pipeline.',
      ],
    },
    {
      hash: '0e0f0a0b0c0d0e0f0a0b0c0d0e0f0a0b0c0d0e0f',
      deco: '(tag: v1.0, root-commit)',
      date: pt ? 'jul/2018 - fev/2019' : 'Jul 2018 - Feb 2019',
      branch: 'career/mb-labs',
      type: 'career',
      company: 'MB Labs',
      companyUrl: 'https://mblabs.com.br',
      role: pt ? 'Engenheiro Full Stack' : 'Full-Stack Engineer',
      startMonth: '2018-07',
      endMonth: '2019-02',
      location: pt ? 'Campinas, Brasil' : 'Campinas, Brazil',
      workMode: 'on-site',
      domain: pt ? 'educação e treinamento de varejo' : 'education and retail training',
      body: [
        pt
          ? 'entregou app offline-first em 5 SOs: shells React Native e Electron sobre um núcleo TypeScript.'
          : 'shipped an offline-first textbook app to 5 OSes as React Native and Electron shells over one TypeScript core.',
      ],
      isRoot: true,
    },
  ];
};

const gitLogFor = (locale: SiteLocale): GitCommit[] => {
  const entries = [
    ...latestRoles(locale),
    ...midCareerRoles(locale),
    ...enterpriseRoles(locale),
    ...earliestRoles(locale),
  ];
  return GitCommitSchema.array()
    .parse(entries.map((entry) => ({ ...entry, ...experienceDetail[locale][entry.branch] })))
    .map((commit) => ({ ...commit, company: companyLabel(locale, commit.company) }));
};

export const gitLog: Record<SiteLocale, GitCommit[]> = {
  [SITE_LOCALE.en]: gitLogFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: gitLogFor(SITE_LOCALE.pt),
};

const COMPANY_DETAIL_SEPARATOR = ' (';
const companyBrand = (company: string) => company.split(COMPANY_DETAIL_SEPARATOR)[0] ?? company;

export const companyUrlFor = (brand: string): string | undefined => {
  const entry = gitLog[SITE_LOCALE.en].find((job) => companyBrand(job.company) === brand);
  if (!entry) throw new Error(`git-log: no career entry for company "${brand}"`);
  return entry.companyUrl;
};

const GRAPH_CONTINUATION_LINES = 80;
const SHORT_HASH_LENGTH = 7;

const careerCopyFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  return CareerCopySchema.parse({
    heading: pt ? 'Carreira' : 'Career',
    headerCommand: 'GIT LOG --ONELINE --DECORATE --GRAPH',
    mobileHeaderCommand: 'GIT LOG --ONELINE',
    prompt: SHELL_PROMPT,
    command: pt
      ? 'git log --oneline --decorate --graph ~/carreira'
      : 'git log --oneline --decorate --graph ~/career',
    cvLabel: CV_LINK_LABEL[locale],
    cvHref: localizedPath(locale, READING_PATHS.cv),
    pipe: '|',
    graph: `*\n${'|\n'.repeat(GRAPH_CONTINUATION_LINES)}`,
  });
};

export const careerCopy: Record<SiteLocale, ReturnType<typeof careerCopyFor>> = {
  [SITE_LOCALE.en]: careerCopyFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: careerCopyFor(SITE_LOCALE.pt),
};

const COMPANY_SEPARATOR = ' ';
const COMPANY_JOINER = '_';
const COUNTRY_LABELS: Record<SiteLocale, { full: string; short: string }> = {
  [SITE_LOCALE.en]: { full: ', Brazil', short: ', BR' },
  [SITE_LOCALE.pt]: { full: ', Brasil', short: ', BR' },
};

export const WORK_MODE_LABELS: Record<SiteLocale, Record<WorkMode, string>> = {
  [SITE_LOCALE.en]: { remote: 'remote', hybrid: 'hybrid', 'on-site': 'on-site' },
  [SITE_LOCALE.pt]: { remote: 'remoto', hybrid: 'híbrido', 'on-site': 'presencial' },
};

export const workModeLabel = (locale: SiteLocale, mode: WorkMode): string =>
  WORK_MODE_LABELS[locale][mode];

export const careerEntries = (locale: SiteLocale) => {
  const countryLabels = COUNTRY_LABELS[locale];
  const workModeLabels = WORK_MODE_LABELS[locale];
  return gitLog[locale].map((entry) => {
    const [name = '', ...details] = entry.company.split(COMPANY_DETAIL_SEPARATOR);
    const detail = details.map((part) => `${COMPANY_DETAIL_SEPARATOR}${part}`).join('');
    return {
      ...entry,
      shortHash: entry.hash.slice(0, SHORT_HASH_LENGTH),
      displayBrand: name.replaceAll(COMPANY_SEPARATOR, COMPANY_JOINER).toUpperCase(),
      displayDetail: detail.toUpperCase(),
      displayRole: entry.role.toUpperCase(),
      displayPlace: entry.location.replace(countryLabels.full, countryLabels.short),
      displayMode: workModeLabels[entry.workMode],
    };
  });
};
