const WORD_SEPARATOR = ' ';
const START_OF_TITLE = 0;
const TITLE_PART = /[^ -]+/gu;
const CAPITAL_AFTER_START = /^.+\p{Lu}/u;
const LETTER_BY_LETTER = /^\p{Lu}+$/u;
const VOWEL_START = /^[aeiou]/i;
const LETTER_NAME_WITH_VOWEL_SOUND = /^[AEFHILMNORSX]/;

const sentenceCase = (word: string): string =>
  CAPITAL_AFTER_START.test(word) ? word : word.toLowerCase();

export function withinSentence(title: string): string {
  return title.replace(TITLE_PART, sentenceCase);
}

export function atSentenceStart(title: string): string {
  return title.replace(TITLE_PART, (word, offset: number) =>
    offset === START_OF_TITLE ? word : sentenceCase(word),
  );
}

export function withArticle(phrase: string): string {
  const [first = ''] = phrase.split(WORD_SEPARATOR);
  const vowelSound = LETTER_BY_LETTER.test(first)
    ? LETTER_NAME_WITH_VOWEL_SOUND.test(first)
    : VOWEL_START.test(first);
  return `${vowelSound ? 'an' : 'a'} ${phrase}`;
}
