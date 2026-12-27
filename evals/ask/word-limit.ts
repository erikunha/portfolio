import { ASK_LONG_ANSWER_WORDS } from '@/features/ask/wire/limits';

const STATED_CEILING = /\s*Stays within (\d+) words\./;

const WORD = /[\p{L}\p{N}]/u;

export const judgedCriterion = (expect: string): string => expect.replace(STATED_CEILING, '');

export const countWords = (answer: string): number =>
  answer.split(/\s+/).filter((token) => WORD.test(token)).length;

export const wordCeilingOf = (expect: string): number =>
  Number(STATED_CEILING.exec(expect)?.[1] ?? ASK_LONG_ANSWER_WORDS);

export function overStatedLimit(expect: string, answer: string): string | null {
  if (!STATED_CEILING.test(expect)) return null;
  const words = countWords(answer);
  const ceiling = wordCeilingOf(expect);
  return words <= ceiling ? null : `${words} words, over the limit of ${ceiling}`;
}
