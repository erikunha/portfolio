import { describe, expect, it } from 'vitest';
import { projects } from '@/content/projects';
import { READING_PATHS } from '@/content/reading-paths';
import { localizedPath, SITE_LOCALE } from '@/content/site-locale';
import { social } from '@/content/social';
import { buildJudgeFactSheet } from '@/evals/ask/fact-sheet';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import { formatLinks, formatWebsite } from '@/lib/format/ask-fact-format';

const TODAY = new Date('2026-12-11T12:00:00Z');

describe('the links the assistant and its judge share', () => {
  it('lists the CV in each language through the locale path', () => {
    const links = formatLinks();
    expect(links).toContain(`${social.site}${READING_PATHS.cv}`);
    expect(links).toContain(`${social.site}${localizedPath(SITE_LOCALE.pt, READING_PATHS.cv)}`);
  });

  it('lists every project address', () => {
    const links = formatLinks();
    for (const project of projects[SITE_LOCALE.en])
      expect(links, project.name).toContain(project.url);
  });

  it('names the website and the GitHub profile', () => {
    const line = formatWebsite();
    expect(line).toContain(social.site);
    expect(line).toContain(social.github);
  });

  it('reaches the system prompt and the judge fact sheet unchanged', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    for (const block of [formatLinks(), formatWebsite()]) {
      expect(SYSTEM_TEXT).toContain(block);
      expect(sheet).toContain(block);
    }
  });
});
