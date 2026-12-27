const NO_BREAK_SPACE = ' ';
const SPACE = ' ';
export const SHORT_TAIL_MAX_CHARS = 8;
export const LONE_LINE_MAX_CHARS = 5;
const NUMBER_AND_UNIT = /(\d) (ms|s)(?!\p{L})/gu;
const YEAR_RANGE = /((?:\S+ )?(?:[^\p{L}\p{N}\s] )?\d{4}-\d{4})/u;
const SEPARATOR_ONLY = /^[^\p{L}\p{N}]+$/u;

export type TextSpan = { text: string; period: boolean };
export type TextTail = { head: string; tail: string };

export function splitTail(text: string): TextTail {
  const words = text.split(SPACE);
  const last = words.at(-1);
  if (words.length < 2 || last === undefined || last.length > SHORT_TAIL_MAX_CHARS) {
    return { head: text, tail: '' };
  }
  const previous = words.at(-2);
  const joinsSeparator =
    previous !== undefined && SEPARATOR_ONLY.test(previous) && words.length > 2;
  let glued = joinsSeparator ? 2 : 1;
  while (
    glued + 1 < words.length &&
    words.slice(-(glued + 1)).join(SPACE).length <= LONE_LINE_MAX_CHARS
  ) {
    glued += 1;
  }
  return {
    head: words.slice(0, -(glued + 1)).join(SPACE),
    tail: words.slice(-(glued + 1)).join(SPACE),
  };
}

export function keepTail(text: string): string {
  const { head, tail } = splitTail(text);
  if (tail === '') return text;
  const glued = tail.replaceAll(SPACE, NO_BREAK_SPACE);
  return head === '' ? glued : `${head}${SPACE}${glued}`;
}

export function keepUnits(text: string): string {
  return text.replace(NUMBER_AND_UNIT, `$1${NO_BREAK_SPACE}$2`);
}

export function splitPeriods(text: string): TextSpan[] {
  return text
    .split(YEAR_RANGE)
    .map((part, index) => ({ text: part, period: index % 2 === 1 }))
    .filter((span) => span.text !== '');
}

export function codeTailStart(text: string): number {
  const lastSpace = text.lastIndexOf(SPACE);
  const lastWord = text.slice(lastSpace + 1);
  if (lastWord.length > SHORT_TAIL_MAX_CHARS) {
    return text.length - Math.min(text.length, SHORT_TAIL_MAX_CHARS + 1);
  }
  return text.lastIndexOf(SPACE, lastSpace - 1) + 1;
}
