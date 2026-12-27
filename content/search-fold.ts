const COMBINING_MARKS = /\p{M}/gu;

export const foldSearchText = (text: string) =>
  text.normalize('NFD').replace(COMBINING_MARKS, '').replaceAll('_', ' ').trim().toLowerCase();
