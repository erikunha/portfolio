import { z } from 'zod';
import { communityEvent } from './community';
import { localizedCredentials } from './credentials';
import {
  CvDocumentSchema,
  CvJsonLdSchema,
  type ReadingViews,
  ReadingViewsSchema,
  SummaryDocumentSchema,
} from './cv.schema';
import { cvCopy } from './cv-copy';
import { aiStack, companyLabel, technologyLine } from './display-labels';
import { education } from './education';
import { FACT_SEPARATOR } from './fact-separator';
import { gitLog, workModeLabel } from './git-log';
import { heroContent } from './hero';
import { HIRE_ACCESSIBLE_NAME, NAV_VOCABULARY } from './nav';
import {
  formatLanguages,
  profile,
  profilePresentation,
  profileStack,
  YEARS_OF_EXPERIENCE,
  YEARS_OF_EXPERIENCE_LABEL,
} from './profile';
import { projects } from './projects';
import { READING_PATHS } from './reading-paths';
import { OG_IMAGE_HEIGHT, OG_IMAGE_PATHS, OG_IMAGE_WIDTH, PERSON_ID, PERSON_SAME_AS } from './seo';
import { localizedPath, SITE_HTML_LANG, SITE_LOCALE, type SiteLocale } from './site-locale';
import { social } from './social';

export { READING_PATHS };

const SITE_ORIGIN_PATTERN = /^(https?:\/\/)www\./;
const PROTOCOL_PATTERN = /^https?:\/\//;
const TERMINAL_PUNCTUATION_PATTERN = /[.!?]$/;
const STACK_SEPARATOR = ' · ';
const TITLE_SEPARATOR = ' · ';
const HOME_PATH = '/';
const SUMMARY_PROJECT_COUNT = 3;
const WORD_SEPARATOR = '_';

const pageTitleWith = (role: string, page: string) =>
  [profile.displayName, page, role].join(TITLE_SEPARATOR);

const sharedViewFor = (locale: SiteLocale): ReadingViews['shared'] => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    hire: {
      label: NAV_VOCABULARY[locale].hire,
      ariaLabel: HIRE_ACCESSIBLE_NAME[locale],
      href: social.linkedin,
    },
    newTabHint: pt ? '(abre em uma nova guia)' : '(opens in a new tab)',
    ogImage: { path: OG_IMAGE_PATHS[locale], width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT },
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
    title: pageTitleWith(presentation.title, pt ? 'Currículo' : 'CV'),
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
    title: pageTitleWith(presentation.headline, pt ? 'Resumo de 30s' : '30s summary'),
    description: pt
      ? `${profile.displayName}, ${presentation.headline}. Números, projetos, stack e contato em uma tela.`
      : `${profile.displayName}, ${presentation.headline}. Stats, projects, stack and contact on one screen.`,
    cvLinkLabel: pt ? 'VER_CV' : 'VIEW_CV',
    statsLabel: pt ? 'Números-chave' : 'Key numbers',
    experienceLabel: pt ? `mais de ${YEARS_OF_EXPERIENCE} anos` : YEARS_OF_EXPERIENCE_LABEL,
    projectNames: projects[locale].slice(0, SUMMARY_PROJECT_COUNT).map((project) => project.name),
    stack: { core: profileStack.core, ai: aiStack[locale] },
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

const PageCvDocumentSchema = CvDocumentSchema.extend({
  projects: z.object({
    heading: z.string().min(1),
    entries: z
      .array(z.object({ name: z.string().min(1), href: z.url(), text: z.string().min(1) }))
      .min(1),
  }),
});

const projectUrl = (locale: SiteLocale, name: string): string => {
  const url = projects[locale].find((entry) => entry.name === name)?.url;
  if (!url) throw new Error(`reading views: no link for CV project "${name}"`);
  return url;
};

const jobCopyOf = (locale: SiteLocale, branch: string) => {
  const copy = cvCopy[locale].jobs[branch];
  if (!copy) throw new Error(`reading views: no CV copy for career entry "${branch}"`);
  return copy;
};

const cvDocumentFor = (locale: SiteLocale) => {
  const event = communityEvent[locale];
  const copy = cvCopy[locale];
  return PageCvDocumentSchema.parse({
    name: profile.displayName,
    role: profilePresentation[locale].title,
    location: `${profile.city}, ${profilePresentation[locale].country}`,
    links: [
      { label: social.email, href: `mailto:${social.email}`, external: false },
      { label: siteLabel, href: social.site, external: true },
      { label: 'LinkedIn', href: social.linkedin, external: true },
      { label: 'GitHub', href: social.github, external: true },
    ],
    summary: copy.summary,
    experience: gitLog[locale].map((entry) => ({
      key: entry.hash,
      company: companyLabel(locale, entry.company),
      companyUrl: entry.companyUrl,
      meta: [
        entry.role,
        `${entry.location} (${workModeLabel(locale, entry.workMode)})`,
        entry.date,
      ].join(STACK_SEPARATOR),
      context: jobCopyOf(locale, entry.branch).context,
      bullets: jobCopyOf(locale, entry.branch).bullets.map(toSentence),
    })),
    projects: {
      heading: copy.projectsHeading,
      entries: copy.projects.map((entry) => ({
        name: entry.name,
        href: projectUrl(locale, entry.project),
        text: entry.text,
      })),
    },
    skills: copy.skills,
    certifications: localizedCredentials[locale].map((entry) => ({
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
    tagline: profilePresentation[locale].headline,
    technologyLine: technologyLine(locale, FACT_SEPARATOR),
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
      image: `${social.site}${OG_IMAGE_PATHS[locale]}`,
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

export const homeJsonLdByLocale: Record<SiteLocale, ProfilePageJsonLdNode> = {
  [SITE_LOCALE.en]: homeJsonLdFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: homeJsonLdFor(SITE_LOCALE.pt),
};
