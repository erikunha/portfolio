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
    how: 'With a mouse, click a building or its card to open the pull request on GitHub. Drag to turn and tilt. Right-drag or Shift-drag to move. Use Ctrl and the wheel to zoom. On a touch screen, swipe sideways to turn, hold and drag to tilt, move with two fingers and pinch to zoom. Tap a building to read its card and tap the card to open the link. On the keyboard, arrows turn and tilt. Hold Shift with the arrows to move. Plus zooms in, Minus zooms out. Home resets the view. Esc closes the tips.',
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
    open: 'still open',
    monthsTitle: 'Merged each month',
    openTitle: 'Still open',
    latestTitle: 'Latest merged',
    link: 'See the pull requests on GitHub',
    disclosure: companyLinkCopy[SITE_LOCALE.en].disclosure,
  },
  [SITE_LOCALE.pt]: {
    how: 'Com o mouse, clique no prédio ou no cartão para abrir o pull request no GitHub. Arraste para girar e inclinar. Use o botão direito ou Shift ao arrastar para andar. Ctrl e a roda ajustam o zoom. Na tela de toque, deslize de lado para girar, segure e arraste para inclinar, ande com dois dedos e faça a pinça para ajustar o zoom. Toque no prédio para ler o cartão e no cartão para abrir o link. No teclado, as setas giram e inclinam. Use Shift com as setas para andar. Mais aproxima, Menos afasta. Home volta à vista inicial. Esc fecha as dicas.',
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
    open: 'em aberto',
    monthsTitle: 'Integrados por mês',
    openTitle: 'Em aberto',
    latestTitle: 'Últimos integrados',
    link: 'Ver os pull requests no GitHub',
    disclosure: companyLinkCopy[SITE_LOCALE.pt].disclosure,
  },
} as const satisfies Record<SiteLocale, Record<string, unknown>>;
