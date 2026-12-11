import { projects } from '@/content/projects';
import { READING_PATHS } from '@/content/reading-paths';
import type { AskFacts } from '@/content/schemas';
import { localizedPath, SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { social } from '@/content/social';
import { unknowns } from '@/content/unknowns';

export const formatDecision = (entry: AskFacts['decisions'][number]): string =>
  `- ${entry.decision}. Rejected: ${entry.rejected}. Why: ${entry.because}.`;

export const formatStory = (entry: AskFacts['stories'][number]): string =>
  `- ${entry.title}: ${entry.text}`;

export const formatProjects = (): string =>
  projects[SITE_LOCALE.en]
    .map((p) => {
      const stats = p.stats.map((s) => `${s.label}: ${s.value}`).join(' · ');
      return `- ${p.name} (${p.company}): ${p.description}\n  ${stats}`;
    })
    .join('\n');

export const formatUnknowns = (): string => {
  const learning = unknowns[SITE_LOCALE.en].learning
    .map((u) => `- ${u.claim} · ${u.context}`)
    .join('\n');
  const notSpec = unknowns[SITE_LOCALE.en].notSpecializing
    .map((u) => `- ${u.claim} · ${u.context}`)
    .join('\n');
  return `### Currently learning\n${learning}\n\n### Not specializing in\n${notSpec}`;
};

const CV_LANGUAGE_LABEL: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'English',
  [SITE_LOCALE.pt]: 'Português',
};

const formatCvLink = (locale: SiteLocale): string =>
  `- CV (${CV_LANGUAGE_LABEL[locale]}): ${social.site}${localizedPath(locale, READING_PATHS.cv)}`;

export const formatLinks = (): string =>
  [
    formatCvLink(SITE_LOCALE.en),
    formatCvLink(SITE_LOCALE.pt),
    ...projects[SITE_LOCALE.en].map((project) => `- ${project.name}: ${project.url}`),
  ].join('\n');

export const formatWebsite = (): string => `Website: ${social.site} | GitHub: ${social.github}`;
