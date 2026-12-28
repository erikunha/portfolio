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

export const foldSearchText = (text: string) =>
  text
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replaceAll('_', ' ')
    .trim()
    .toLowerCase()
    .replace(UNSPLIT_LETTERS, (letter) => PLAIN_LETTERS[letter] ?? letter);
