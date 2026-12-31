import { companyLinkCopy } from './company-link';
import { SITE_LOCALE, type SiteLocale } from './site-locale';
import { GITHUB_URL } from './social-urls';

const OWNER = GITHUB_URL.split('/').at(-1);

export const githubPullsUrl = (since: string, until: string): string =>
  `https://github.com/search?q=author:${OWNER}+is:pr+is:merged+is:public+merged:${since}..${until}&type=pullrequests`;

const NUMBER_LOCALE: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'en-US',
  [SITE_LOCALE.pt]: 'pt-BR',
};

const utcDate = (value: string, options: Intl.DateTimeFormatOptions, locale: SiteLocale) =>
  new Intl.DateTimeFormat(NUMBER_LOCALE[locale], { ...options, timeZone: 'UTC' }).format(
    new Date(value),
  );

export const formatCount = (locale: SiteLocale, value: number): string =>
  value.toLocaleString(NUMBER_LOCALE[locale]);

export const formatMonth = (locale: SiteLocale, month: string): string =>
  utcDate(month, { month: 'short' }, locale).replace('.', '');

export const formatMonthYear = (locale: SiteLocale, month: string): string =>
  utcDate(month, { month: 'long', year: 'numeric' }, locale);

export const monthAndYear = (locale: SiteLocale, day: string): string => {
  const month = formatMonth(locale, day);
  return `${month.charAt(0).toUpperCase()}${month.slice(1)} / ${day.slice(0, 'YYYY'.length)}`;
};

export const fullDay = (locale: SiteLocale, day: string): string =>
  utcDate(day, { month: 'long', day: 'numeric', year: 'numeric' }, locale);

const dayNumber = (day: string): number => new Date(day).getUTCDate();

export const githubCity = {
  [SITE_LOCALE.en]: {
    how: 'With a mouse, click a building or card to open the PR on GitHub. Drag to rotate or tilt. Right-drag or Shift-drag to pan. Ctrl or Command plus wheel zooms. On touch, swipe sideways to rotate, hold and drag to tilt, pan with two fingers or pinch to zoom. Tap a building for its card, then tap the card to open the PR. On the keyboard, arrows rotate or tilt. Shift and arrows pan. Plus zooms in, Minus zooms out. Home resets the view. Esc closes tips.',
    command: 'GH PR LIST --STATE ALL',
    mobileCommand: 'GH PR LIST',
    headline: ['What I built', 'last year.'] as const,
    unit: 'pull requests',
    spokenRange: (since: string, until: string) => `Merged from ${since} to ${until}.`,
    noneBefore: (month: string) => `none before ${month}`,
    from: (day: string) => `from ${dayNumber(day)}`,
    to: (day: string) => `to ${dayNumber(day)}`,
    commits: 'commits',
    checks: 'checks run',
    fixes: 'fixes',
    added: 'lines added',
    removed: 'lines removed',
    changed: 'lines changed',
    monthsTitle: 'Merged each month',
    openTitle: 'Still open',
    latestTitle: 'Latest merged',
    link: 'See the pull requests on GitHub',
    disclosure: companyLinkCopy[SITE_LOCALE.en].disclosure,
  },
  [SITE_LOCALE.pt]: {
    how: 'Com o mouse, clique no prédio ou cartão para abrir o PR no GitHub. Arraste para girar ou inclinar. Para mover, arraste com Shift ou o botão direito. Ctrl ou Command com a roda ajusta o zoom. Por toque, deslize de lado para girar, segure e arraste para inclinar, mova com dois dedos ou faça pinça para zoom. Toque no prédio para ver o cartão e nele para abrir o PR. No teclado, as setas giram ou inclinam. Com Shift, movem a vista. Mais aproxima, Menos afasta. Home volta à vista inicial. Esc fecha as dicas.',
    command: 'GH PR LIST --STATE ALL',
    mobileCommand: 'GH PR LIST',
    headline: ['O que construí', 'no último ano.'] as const,
    unit: 'pull requests',
    spokenRange: (since: string, until: string) => `Integrados de ${since} a ${until}.`,
    noneBefore: (month: string) => `nenhum antes de ${month}`,
    from: (day: string) => `desde ${dayNumber(day)}`,
    to: (day: string) => `até ${dayNumber(day)}`,
    commits: 'commits',
    checks: 'checagens',
    fixes: 'correções',
    added: 'linhas adicionadas',
    removed: 'linhas removidas',
    changed: 'linhas alteradas',
    monthsTitle: 'Integrados por mês',
    openTitle: 'Em aberto',
    latestTitle: 'Últimos integrados',
    link: 'Ver os pull requests no GitHub',
    disclosure: companyLinkCopy[SITE_LOCALE.pt].disclosure,
  },
} as const satisfies Record<SiteLocale, Record<string, unknown>>;
