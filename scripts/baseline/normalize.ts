export interface NormalizeOptions {
  buildId: string;
}

export type HeaderEntry = readonly [string, string];

const LINE_BREAK = '\n';
const MIN_BUILD_ID_LENGTH = 8;
const BUILD_ID_TOKEN = '[build-id]';
const CHUNK_TOKEN = '[chunk]';
const HASH_TOKEN = '[hash]';
const FONT_TOKEN = '[font]';

const CHUNK_FILE = /static\/chunks\/[\w-]+\.(js|css)/g;
const PREFIXED_MEDIA_FILE = /static\/media\/([\w-]+)\.p\.[\w-]+\.(\w+)/g;
const HASHED_MEDIA_FILE = /static\/media\/([\w-]+)\.[\w-]{8,}\.(\w+)/g;
const FONT_VARIABLE_CLASS = /\b\w+_variable\b/g;
const ADJACENT_TAGS = />(?=<)/g;
const FLIGHT_SCRIPT =
  /<script>(?:(?!<\/script>)[\s\S])*?__next_f(?:(?!<\/script>)[\s\S])*<\/script>/g;

const VOLATILE_HEADERS: ReadonlySet<string> = new Set([
  'date',
  'etag',
  'content-length',
  'connection',
  'keep-alive',
  'last-modified',
  'x-nextjs-cache',
  'age',
]);

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function escapeForRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeBuildReferences(text: string, options: NormalizeOptions): string {
  const withoutBuildId =
    options.buildId.length < MIN_BUILD_ID_LENGTH
      ? text
      : text.replace(new RegExp(escapeForRegExp(options.buildId), 'g'), BUILD_ID_TOKEN);
  return withoutBuildId
    .replace(CHUNK_FILE, `static/chunks/${CHUNK_TOKEN}.$1`)
    .replace(PREFIXED_MEDIA_FILE, `static/media/$1.p.${HASH_TOKEN}.$2`)
    .replace(HASHED_MEDIA_FILE, `static/media/$1.${HASH_TOKEN}.$2`)
    .replace(FONT_VARIABLE_CLASS, `${FONT_TOKEN}_variable`);
}

export function stripFlightScripts(html: string): string {
  return html.replace(FLIGHT_SCRIPT, '');
}

export function normalizeHtml(html: string, options: NormalizeOptions): string {
  const spread = normalizeBuildReferences(html, options).replace(ADJACENT_TAGS, `>${LINE_BREAK}`);
  return `${spread.trimEnd()}${LINE_BREAK}`;
}

export function normalizeHeaders(
  entries: readonly HeaderEntry[],
  options: NormalizeOptions,
): string {
  const kept = entries
    .map(([name, value], index) => ({ name: name.toLowerCase(), value, index }))
    .filter(({ name }) => !VOLATILE_HEADERS.has(name))
    .sort((a, b) => compareText(a.name, b.name) || a.index - b.index);
  return kept
    .map(({ name, value }) => `${name}: ${normalizeBuildReferences(value, options)}${LINE_BREAK}`)
    .join('');
}
