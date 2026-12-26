import { describe, expect, it, vi } from 'vitest';
import { buildJudgeFactSheet } from '@/evals/ask/fact-sheet';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';

const OPEN = '\u0001';
const CLOSE = '\u0002';
const MARKED = new RegExp(`${OPEN}([^${OPEN}${CLOSE}]*)${CLOSE}`, 'g');
const SEGMENT_BREAK = /\n|: |\. |, | \(|\)| - | · | @ |\.$/;
const BULLET = /^\s*-\s*/;

const SHEET_HEADINGS: ReadonlySet<string> = new Set([
  "Today's date",
  '1970-01-01',
  'Erik lives in',
  'Work scope',
  'Current title',
  'Current employer',
  'Skills by area:',
  'Current role scope:',
  'Detail on the current role:',
  'How Erik works:',
  'Decisions and the alternative he rejected:',
  'Stories:',
  'Opinions he states:',
  'Community and writing:',
  'Limits Erik states about his own record',
  'what he does not claim',
  'Project detail',
  'Projects:',
  'Learning and not specializing in:',
  'Credentials',
  'newest first:',
  'Education:',
]);
const SHEET_LABEL_BEFORE_A_VALUE = /^employer location /;

const HELD_CONTENT = ['@/content/git-log', '@/content/profile', '@/content/profile-title'] as const;

const prompt = SYSTEM_TEXT.toLowerCase();

function marked(value: unknown): unknown {
  if (typeof value === 'string') return `${OPEN}${value}${CLOSE}`;
  if (Array.isArray(value)) return value.map(marked);
  if (typeof value === 'function') {
    return (...args: unknown[]) => marked(value(...args));
  }
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, marked(inner)]));
}

describe('what the judge reads is in the prompt whose baseline the hash covers', () => {
  it('states no fact in the judge fact sheet that the prompt does not state', () => {
    const missing = buildJudgeFactSheet(new Date(0))
      .split(SEGMENT_BREAK)
      .map((part) => part.replace(BULLET, '').replace(SHEET_LABEL_BEFORE_A_VALUE, '').trim())
      .filter((part) => part.length > 1 && !SHEET_HEADINGS.has(part))
      .filter((part) => !SYSTEM_TEXT.includes(part));

    expect(missing).toEqual([]);
  });

  it('interpolates into the questions and criteria only values the prompt states', async () => {
    for (const module of HELD_CONTENT) {
      vi.doMock(module, async (importOriginal) => marked(await importOriginal()) as object);
    }
    const { ASK_EVAL_CORPUS } = await import('@/evals/ask/corpus');
    const { ASK_EVAL_CALIBRATION } = await import('@/evals/ask/calibration-corpus');

    const strings: string[] = [];
    JSON.stringify([ASK_EVAL_CORPUS, ASK_EVAL_CALIBRATION], (_key, value) => {
      if (typeof value === 'string') strings.push(value);
      return value;
    });
    const values = strings.flatMap((text) => [...text.matchAll(MARKED)].map(([, inner]) => inner));

    expect(values.length).toBeGreaterThan(0);
    expect(
      [...new Set(values)].filter((value) => !prompt.includes(value?.toLowerCase() ?? '')),
      'the prompt does not state this value, so an edit of it changes a criterion without changing the hash: hash its file in scripts/ci/ai-eval-inputs.ts',
    ).toEqual([]);
  });
});
