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
import { SITE_LOCALE } from '@/content/site-locale';
import {
  formatDecision,
  formatLinks,
  formatProjects,
  formatStory,
  formatUnknowns,
  formatWebsite,
} from '@/lib/format/ask-fact-format';
import { formatCredentialLine, formatEducationLine } from '@/lib/format/education-format';
import {
  formatEmploymentContext,
  formatEmploymentHighlights,
} from '@/lib/format/employment-format';
import { utcDay } from '@/lib/time/time';

const CURRENT_ROLE_MARKER = 'current role';

function employmentLines(): string[] {
  return gitLog[SITE_LOCALE.en].map((entry) => {
    const current = entry.endMonth === null ? ` (${CURRENT_ROLE_MARKER})` : '';
    return `- ${entry.company}: ${entry.role}, ${entry.date}, employer location ${entry.location}, ${entry.workMode}${current}. ${entry.body.join(' ')}${formatEmploymentContext(entry)}${formatEmploymentHighlights(entry)}`;
  });
}

function bulleted(lines: readonly string[]): string[] {
  return lines.map((line) => `- ${line}`);
}

function identityLines(today: Date): string[] {
  return [
    `Today's date: ${utcDay(today)}`,
    `Erik lives in: ${profile.city}, ${profile.country} (${profile.timezone})`,
    `Work scope: ${askFacts.openTo}`,
    ...askFacts.targeting,
    `Current title: ${profile.title}`,
    `Current employer: ${profile.currentEmployer.name}, ${profilePresentation[SITE_LOCALE.en].employerContext}, ${FUNDS_PHRASE}`,
    `Experience: ${YEARS_OF_EXPERIENCE_LABEL} in production systems`,
    `Core stack: ${profile.stackLine}`,
    `AI focus: ${profile.aiLine}`,
  ];
}

function practiceLines(): string[] {
  return [
    'Skills by area:',
    ...bulleted(askFacts.coreStack),
    'Current role scope:',
    ...bulleted(askFacts.currentRoleScope),
    'Detail on the current role:',
    ...bulleted(askFacts.currentRoleDetail),
    'How Erik works:',
    ...bulleted(askFacts.workingStyle),
    'Decisions and the alternative he rejected:',
    ...askFacts.decisions.map(formatDecision),
    'Stories:',
    ...askFacts.stories.map(formatStory),
    'Opinions he states:',
    ...bulleted(askFacts.opinions),
    'Community and writing:',
    ...bulleted(askFacts.community),
    'Limits Erik states about his own record (what he does not claim):',
    ...bulleted(askFacts.calibration),
  ];
}

function recordLines(): string[] {
  const receipts = perfReceipts[SITE_LOCALE.en].map(
    (receipt) => `- ${receipt.metric} ${receipt.delta} ${receipt.company}: ${receipt.note}`,
  );
  return [
    'Project detail (LedgerLens, personal project, public repository):',
    ...bulleted(askFacts.projectDetail),
    'Projects:',
    formatProjects(),
    'Learning and not specializing in:',
    formatUnknowns(),
    'Credentials (all verified):',
    ...credentials.map(formatCredentialLine),
    'Performance receipts (all verified):',
    ...receipts,
    'Employment, newest first:',
    ...employmentLines(),
    'Education:',
    ...education[SITE_LOCALE.en].map(formatEducationLine),
    `Languages: ${profileLanguageLine}`,
    formatWebsite(),
    'Links (public pages and code):',
    formatLinks(),
  ];
}

export function buildJudgeFactSheet(today: Date): string {
  return [...identityLines(today), ...practiceLines(), ...recordLines()].join('\n');
}
