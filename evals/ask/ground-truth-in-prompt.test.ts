import { describe, expect, it, vi } from 'vitest';
import { AI_EVAL_CLASSIFICATION } from '@/scripts/ci/ai-eval-inputs';

const OPEN = '\uE000';
const BREAK = '\uE001';
const CLOSE = '\uE002';
const TAG = new RegExp(`${OPEN}([^${BREAK}]*)${BREAK}`, 'g');
const LOOKUP_KEY = 'metric';
const HELD_CONTENT = AI_EVAL_CLASSIFICATION.heldByThePromptBaseline.filter((file) =>
  file.startsWith('content/'),
);

const specifier = (file: string): string => `@/${file.replace(/\.ts$/, '')}`;

function marked(value: unknown, path: string): unknown {
  if (typeof value === 'string') return `${OPEN}${path}${BREAK}${value}${CLOSE}`;
  if (Array.isArray(value)) return value.map((inner, index) => marked(inner, `${path}.${index}`));
  if (typeof value === 'function') {
    return (...args: unknown[]) => marked(value(...args), `${path}(${args.join()})`);
  }
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as object).map(([key, inner]) => [
      key,
      key === LOOKUP_KEY ? inner : marked(inner, `${path}.${key}`),
    ]),
  );
}

const fieldsIn = (text: string): string[] =>
  [...text.matchAll(TAG)].map(([, field]) => field ?? '');

describe('what the judge reads is in the prompt whose baseline the hash covers', () => {
  it('reads from prompt-held content only fields the prompt itself renders', async () => {
    for (const file of HELD_CONTENT) await import(specifier(file));
    for (const file of HELD_CONTENT) {
      vi.doMock(
        specifier(file),
        async (importOriginal) => marked(await importOriginal(), file) as object,
      );
    }
    const { SYSTEM_TEXT } = await import('@/features/ask/server/system-prompt');
    const { buildJudgeFactSheet } = await import('@/evals/ask/fact-sheet');
    const { ASK_EVAL_CORPUS } = await import('@/evals/ask/corpus');
    const { ASK_EVAL_CALIBRATION } = await import('@/evals/ask/calibration-corpus');

    const judged: string[] = [buildJudgeFactSheet(new Date(0))];
    JSON.stringify([ASK_EVAL_CORPUS, ASK_EVAL_CALIBRATION], (_key, value) => {
      if (typeof value === 'string') judged.push(value);
      return value;
    });
    const rendered = new Set(fieldsIn(SYSTEM_TEXT));
    const read = [...new Set(judged.flatMap(fieldsIn))];

    expect(read.length).toBeGreaterThan(0);
    expect(
      read.filter((field) => !rendered.has(field)),
      'the judge reads this field and the prompt does not render it, so an edit of it changes a verdict without changing the hash: hash its file in scripts/ci/ai-eval-inputs.ts',
    ).toEqual([]);
  });
});
