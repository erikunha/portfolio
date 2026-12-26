const WORD_SEPARATOR = ' ';
const CAPITAL_AFTER_START = /^.+\p{Lu}/u;
const LETTER_BY_LETTER = /^\p{Lu}+$/u;
const VOWEL_START = /^[aeiou]/i;
const LETTER_NAME_WITH_VOWEL_SOUND = /^[AEFHILMNORSX]/;

const keepsItsCapitals = (word: string): boolean => CAPITAL_AFTER_START.test(word);

export function withinSentence(title: string): string {
  return title
    .split(WORD_SEPARATOR)
    .map((word) => (keepsItsCapitals(word) ? word : word.toLowerCase()))
    .join(WORD_SEPARATOR);
}

export function atSentenceStart(title: string): string {
  const [first = '', ...rest] = title.split(WORD_SEPARATOR);
  return [first, ...rest.map(withinSentence)].join(WORD_SEPARATOR);
}

export function withArticle(phrase: string): string {
  const [first = ''] = phrase.split(WORD_SEPARATOR);
  const vowelSound = LETTER_BY_LETTER.test(first)
    ? LETTER_NAME_WITH_VOWEL_SOUND.test(first)
    : VOWEL_START.test(first);
  return `${vowelSound ? 'an' : 'a'} ${phrase}`;
}
