import { isKeptAsWritten, withoutKeptTerms } from '@/content/kept-terms';
import { SITE_LOCALE } from '@/content/site-locale';

const ENGLISH_WORDS = [
  'the',
  'your',
  'you',
  'and',
  'with',
  'of',
  'from',
  'this',
  'that',
  'these',
  'is',
  'are',
  'was',
  'loading',
  'load',
  'close',
  'open',
  'send',
  'sending',
  'search',
  'copy',
  'copied',
  'back',
  'next',
  'read',
  'show',
  'hide',
  'failed',
  'try',
  'again',
  'here',
  'please',
  'not',
  'will',
  'can',
  'by',
  'about',
  'page',
  'home',
  'skip',
  'content',
  'play',
  'more',
  'all',
  'new',
  'opens',
  'required',
  'message',
  'name',
  'test',
];

const ENGLISH_WORD = new RegExp(
  `(?<![\\p{L}\\p{N}_'-])(?:${ENGLISH_WORDS.join('|')})(?![\\p{L}\\p{N}_'-])`,
  'iu',
);

const NOT_TEXT_KEYS = new Set([
  '@type',
  'avatar',
  'className',
  'credentialCategory',
  'emailHref',
  'href',
  'icon',
  'id',
  'key',
  'kind',
  'metric',
  'path',
  'photo',
  'playlistId',
  'repoHref',
  'src',
  'url',
  'variant',
]);

const DATA_NOT_SHOWN_AS_WRITTEN: readonly RegExp[] = [
  /\.(?:hash|branch|workMode|placement|role|dock)$/,
  /\.sectionIds\.\d+$/,
  /\.(?:careerEntries|gitLog)\.\d+\.type$/,
  /\.sectionId$/,
  /\.dockKeyBySection\./,
  /\.bootSteps\.\d+\.status$/,
  /^git-log\..*\.(?:company|displayBrand)$/,
  /^perf-receipts\..*\.company$/,
  /^(?:credentials\.localizedCredentials|education\.educationTags)\.\d+\.label$/,
];

const MARKED_AS_COMMAND: readonly RegExp[] = [
  /[cC]ommand$/,
  /\.(?:commands|suggestions|mobileSuggestions)\.\d+(?:\.\d+)?$/,
  /\.(?:deco|prefix)$/,
  /^footer\..*\.(?:protocol|state)$/,
  /^privacy\..*\.code$/,
  /^about\..*\.whoami\.title$/,
  /^terminal-chrome\..*\.promptLabel$/,
];

const PLACEHOLDER = /\{\w+\}/g;
const LISTED_IN_ONE_TEXT = /\.hasOccupation\.skills$/;
const LIST_SEPARATOR = ', ';
const SIGNED_POINT_DECIMAL = /^-\d+\.\d+$/;
const CODE_TOKENS = /\.code\.tokens\.\d+$/;
const CODE_COMMENT = '//';

const isProgramCode = (path: string, value: unknown): boolean =>
  CODE_TOKENS.test(path) && !String((value as { text?: unknown }).text).startsWith(CODE_COMMENT);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isLocaleRecord = (value: Record<string, unknown>): boolean => {
  const keys = Object.keys(value);
  return keys.length === 2 && keys.includes(SITE_LOCALE.en) && keys.includes(SITE_LOCALE.pt);
};

function compareCopy(english: unknown, portuguese: unknown, path: string): string[] {
  if (typeof english === 'string' && LISTED_IN_ONE_TEXT.test(path)) {
    return compareCopy(
      english.split(LIST_SEPARATOR),
      String(portuguese).split(LIST_SEPARATOR),
      path,
    );
  }
  if (typeof english === 'string') {
    if (!/\p{L}/u.test(english.replace(PLACEHOLDER, ''))) {
      return SIGNED_POINT_DECIMAL.test(String(portuguese))
        ? [`${path}: decimal point in "${portuguese}"`]
        : [];
    }
    if (DATA_NOT_SHOWN_AS_WRITTEN.some((pattern) => pattern.test(path))) return [];
    if (typeof portuguese !== 'string') return [`${path}: no Portuguese for "${english}"`];
    const words = portuguese.replace(PLACEHOLDER, ' ');
    const marked = MARKED_AS_COMMAND.some((pattern) => pattern.test(path));
    if (english === portuguese && !isKeptAsWritten(words, marked)) {
      return [`${path}: not translated: "${portuguese}"`];
    }
    const word = ENGLISH_WORD.exec(withoutKeptTerms(words, marked))?.[0];
    return word ? [`${path}: English word "${word}" in "${portuguese}"`] : [];
  }
  if (!isRecord(english) || isProgramCode(path, english)) return [];
  const other = isRecord(portuguese) ? portuguese : {};
  return Object.entries(english)
    .filter(([key]) => !NOT_TEXT_KEYS.has(key))
    .flatMap(([key, value]) => compareCopy(value, other[key], `${path}.${key}`));
}

export function localeCopyProblems(value: unknown, path: string, seen = new Set()): string[] {
  if (!isRecord(value) || seen.has(value)) return [];
  seen.add(value);
  if (isLocaleRecord(value)) {
    return compareCopy(value[SITE_LOCALE.en], value[SITE_LOCALE.pt], path);
  }
  return Object.entries(value).flatMap(([key, child]) =>
    localeCopyProblems(child, `${path}.${key}`, seen),
  );
}

export function byLocale(exported: unknown): unknown {
  if (typeof exported !== 'function' || exported.length !== 1) return exported;
  if (!/^(?:function\s*\w*\s*)?\(?\s*locale\b/.test(String(exported))) return exported;
  return {
    [SITE_LOCALE.en]: exported(SITE_LOCALE.en),
    [SITE_LOCALE.pt]: exported(SITE_LOCALE.pt),
  };
}

export function isKeptWithin(part: string, whole: string, markedAsCommand = false): boolean {
  const rest = withoutKeptTerms(whole, markedAsCommand);
  const starts: number[] = [];
  for (let at = whole.indexOf(part); at >= 0; at = whole.indexOf(part, at + 1)) starts.push(at);
  return (
    starts.length > 0 && starts.every((at) => !/\p{L}/u.test(rest.slice(at, at + part.length)))
  );
}
