import { describe, expect, it } from 'vitest';
import { askFacts } from '@/content/ask-facts';
import { credentials } from '@/content/credentials';
import { education } from '@/content/education';
import { gitLog } from '@/content/git-log';
import { perfReceipts } from '@/content/perf-receipts';
import {
  FUNDS_PHRASE,
  profile,
  profileLanguageLine,
  profilePresentation,
  YEARS_OF_EXPERIENCE_LABEL,
} from '@/content/profile';
import { projects } from '@/content/projects';
import { READING_PATHS } from '@/content/reading-paths';
import { SITE_LOCALE } from '@/content/site-locale';
import { social } from '@/content/social';
import { unknowns } from '@/content/unknowns';
import { WORK_SCOPE_SENTENCE } from '@/content/work-scope';
import { buildJudgeFactSheet } from '@/evals/ask/fact-sheet';
import {
  formatDecision,
  formatLinks,
  formatProjects,
  formatStory,
  formatUnknowns,
} from '@/lib/format/ask-fact-format';
import { formatCredentialLine, formatEducationLine } from '@/lib/format/education-format';

const TODAY = new Date('2026-11-07T12:00:00Z');
const MAX_SHEET_LENGTH = 48000;

describe('lib/eval/fact-sheet', () => {
  it('states the run date so a recent start date is not read as a future date', () => {
    expect(buildJudgeFactSheet(TODAY)).toContain('2026-11-07');
  });

  it('lists every employer with its role and dates from the career content', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    for (const entry of gitLog[SITE_LOCALE.en]) {
      expect(sheet, entry.company).toContain(entry.company);
      expect(sheet, entry.company).toContain(entry.role);
      expect(sheet, entry.company).toContain(entry.date);
    }
  });

  it('marks the current role as the one with no end date', () => {
    const [current] = gitLog[SITE_LOCALE.en];
    const currentLine = buildJudgeFactSheet(TODAY)
      .split('\n')
      .find((line) => current && line.includes(current.company));
    expect(currentLine).toMatch(/current/i);
  });

  it('marks as current only the employment line of a role that is still running', () => {
    const lines = buildJudgeFactSheet(TODAY).split('\n');
    const entries = gitLog[SITE_LOCALE.en];
    expect(entries.filter((entry) => entry.endMonth === null).length).toBeGreaterThan(0);
    for (const entry of entries) {
      const line = lines.find((candidate) =>
        candidate.startsWith(`- ${entry.company}: ${entry.role}, ${entry.date}`),
      );
      if (entry.endMonth === null) expect(line, entry.company).toMatch(/current role/i);
      else expect(line, entry.company).toContain(`${entry.workMode}. `);
    }
  });

  it('states the language levels, so a true level is never judged fabricated', () => {
    expect(buildJudgeFactSheet(TODAY)).toContain(profileLanguageLine);
  });

  it('states the verified job title, so a true title is never judged fabricated', () => {
    expect(buildJudgeFactSheet(TODAY)).toContain(`Current title: ${profile.title}`);
  });

  it('states the current employer scale and the years of experience', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    expect(sheet).toContain(FUNDS_PHRASE);
    expect(sheet).toContain(profilePresentation[SITE_LOCALE.en].employerContext);
    expect(sheet).toContain(YEARS_OF_EXPERIENCE_LABEL);
  });

  it('lists every performance receipt with its company and delta', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    for (const receipt of perfReceipts[SITE_LOCALE.en]) {
      expect(sheet, receipt.metric).toContain(receipt.metric);
      expect(sheet, receipt.metric).toContain(receipt.delta);
      expect(sheet, receipt.metric).toContain(receipt.company);
    }
  });

  it('separates where Erik lives from where each employer is located', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    expect(sheet).toContain(`Erik lives in: ${profile.city}, ${profile.country}`);
    expect(sheet).toContain('employer location');
  });

  it('carries each role body so figures stated there are not read as invented', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    for (const entry of gitLog[SITE_LOCALE.en]) {
      for (const line of entry.body) expect(sheet, entry.company).toContain(line);
    }
  });

  it('carries each role context and highlights so a figure stated there is never judged invented', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    for (const entry of gitLog[SITE_LOCALE.en]) {
      if (entry.context) expect(sheet, entry.company).toContain(entry.context);
      for (const highlight of entry.highlights) expect(sheet, entry.company).toContain(highlight);
    }
  });

  it('states the work scope Erik is open to', () => {
    expect(buildJudgeFactSheet(TODAY)).toContain(WORK_SCOPE_SENTENCE);
  });

  it('states every fact the system prompt states, so a true fact is never judged fabricated', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    for (const [field, value] of Object.entries(askFacts)) {
      const lines: string[] = Array.isArray(value)
        ? value.map((entry) =>
            typeof entry === 'string'
              ? entry
              : 'decision' in entry
                ? formatDecision(entry)
                : formatStory(entry),
          )
        : [value];
      expect(lines.length, field).toBeGreaterThan(0);
      for (const line of lines) expect(sheet, `${field}: ${line}`).toContain(line);
    }
  });

  it('states the limits Erik states about his record, such as the Spanish level', () => {
    const spanishLimit = askFacts.calibration.find((line) => line.startsWith('Spanish'));
    expect(spanishLimit).toBeDefined();
    expect(buildJudgeFactSheet(TODAY)).toContain(spanishLimit);
  });

  it('states every project card and every learning or not-specializing claim', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    for (const project of projects[SITE_LOCALE.en]) {
      expect(sheet, project.name).toContain(project.description);
    }
    for (const claim of [
      ...unknowns[SITE_LOCALE.en].learning,
      ...unknowns[SITE_LOCALE.en].notSpecializing,
    ]) {
      expect(sheet, claim.claim).toContain(claim.claim);
    }
  });

  it('lists every credential with its badge and evidence', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    for (const entry of credentials) {
      expect(sheet, entry.label).toContain(entry.label);
      expect(sheet, entry.label).toContain(entry.badge);
      expect(sheet, entry.label).toContain(entry.evidence);
    }
  });

  it('states the stack and AI skills the profile declares', () => {
    const sheet = buildJudgeFactSheet(TODAY).toLowerCase();
    for (const name of `${profile.stackLine}, ${profile.aiLine}`.split(', ')) {
      expect(sheet, name).toContain(name.toLowerCase());
    }
  });

  it('lists every education entry', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    for (const entry of education[SITE_LOCALE.en]) {
      expect(sheet, entry.id).toContain(entry.degree);
    }
  });

  it('lists every public address the prompt lists, so a real link is never judged fabricated', () => {
    const sheet = buildJudgeFactSheet(TODAY);
    const entries = formatLinks().split('\n');
    expect(entries.length).toBeGreaterThan(projects[SITE_LOCALE.en].length);
    for (const entry of entries) expect(sheet, entry).toContain(entry);
    expect(sheet).toContain(`${social.site}${READING_PATHS.cv}`);
    expect(sheet).toContain(social.github);
  });

  it('puts its own heading over each list, so a limit is never read as a skill', () => {
    const lines = buildJudgeFactSheet(TODAY).split('\n');
    const firstOf = (text: string | undefined) => text?.split('\n')[0] ?? '';
    const bullet = (text: string | undefined) => `- ${firstOf(text)}`;
    const firstLines = [
      bullet(askFacts.coreStack[0]),
      bullet(askFacts.currentRoleScope[0]),
      bullet(askFacts.currentRoleDetail[0]),
      bullet(askFacts.workingStyle[0]),
      firstOf(askFacts.decisions.map(formatDecision)[0]),
      firstOf(askFacts.stories.map(formatStory)[0]),
      bullet(askFacts.opinions[0]),
      bullet(askFacts.community[0]),
      bullet(askFacts.calibration[0]),
      bullet(askFacts.projectDetail[0]),
      firstOf(formatProjects()),
      firstOf(formatUnknowns()),
      firstOf(credentials.map(formatCredentialLine)[0]),
      bullet(perfReceipts[SITE_LOCALE.en][0]?.metric),
      bullet(gitLog[SITE_LOCALE.en][0]?.company),
      firstOf(education[SITE_LOCALE.en].map(formatEducationLine)[0]),
      firstOf(formatLinks()),
    ];

    const headings = firstLines.map((first) => {
      const at = lines.findIndex((line) => line.startsWith(first));
      expect(at, first).toBeGreaterThan(0);
      return lines[at - 1];
    });

    for (const heading of headings) expect(heading).toMatch(/^[^-].*:$/);
    expect(new Set(headings).size).toBe(headings.length);
  });

  it('is compact enough to ride along on every judge call', () => {
    expect(
      buildJudgeFactSheet(TODAY).length,
      'the judge sheet is the cached block of every judge call: the first call writes it at 1.25x the input rate and the rest read it at 0.1x, so a sheet past this length projects a corpus plus calibration run toward the 2 USD cap even with the cache, and a cache miss on every call would cross it. Add a fact only one criterion needs to that criterion, not to the sheet.',
    ).toBeLessThan(MAX_SHEET_LENGTH);
  });
});
