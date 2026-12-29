const COMBINING_MARKS = /\p{M}/gu;
const UNSPLIT_LETTERS = /[łıøæßđ]/g;
const PLAIN_LETTERS: Readonly<Record<string, string>> = {
  ł: 'l',
  ı: 'i',
  ø: 'o',
  æ: 'ae',
  ß: 'ss',
  đ: 'd',
};

const SILENT_MARKS = /['‘’.()]/g;
const WORD_BREAKS = /[\s_-]+/g;

export const foldSearchText = (text: string) =>
  text
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(SILENT_MARKS, '')
    .replace(WORD_BREAKS, ' ')
    .trim()
    .toLowerCase()
    .replace(UNSPLIT_LETTERS, (letter) => PLAIN_LETTERS[letter] ?? letter);
