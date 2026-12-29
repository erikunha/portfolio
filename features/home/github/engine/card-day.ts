const YEAR = 'YYYY'.length;

export const cardDay = (locale: string, day: string, until: string): string =>
  new Date(day)
    .toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
      ...(day.slice(0, YEAR) === until.slice(0, YEAR) ? {} : { year: 'numeric' as const }),
      timeZone: 'UTC',
    })
    .replace(/ de /g, ' ')
    .replace('.', '');
