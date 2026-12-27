const COMBINING_MARKS = /\p{M}/gu;

export const identifierCity = (timeZone: string) =>
  timeZone.slice(timeZone.lastIndexOf('/') + 1).replaceAll('_', ' ');

export const foldSearchText = (text: string) =>
  text.normalize('NFD').replace(COMBINING_MARKS, '').replaceAll('_', ' ').trim().toLowerCase();

export const PLACE_SEPARATOR = '|';
