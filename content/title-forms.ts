const WORD_SEPARATOR = ' ';
const ACRONYM_MIN_LENGTH = 2;
const VOWEL_START = /^[aeiou]/i;

const isAcronym = (word: string): boolean =>
  word.length >= ACRONYM_MIN_LENGTH && word === word.toUpperCase();

export function withinSentence(title: string): string {
  return title
    .split(WORD_SEPARATOR)
    .map((word) => (isAcronym(word) ? word : word.toLowerCase()))
    .join(WORD_SEPARATOR);
}

export function atSentenceStart(title: string): string {
  const [first = '', ...rest] = title.split(WORD_SEPARATOR);
  return [first, ...rest.map(withinSentence)].join(WORD_SEPARATOR);
}

export function withArticle(phrase: string): string {
  return `${VOWEL_START.test(phrase) ? 'an' : 'a'} ${phrase}`;
}
