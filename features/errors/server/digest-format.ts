import type { FingerprintTotal } from './digest-store';
import { type ErrorSource, SERVER_FINGERPRINT_PREFIX } from './error-store';

export const OVER_THRESHOLD_COUNT = 20;

const MAX_LISTED_FINGERPRINTS = 25;
const MAX_MESSAGE_CHARS = 160;
const UNKNOWN_MESSAGE = '(message unavailable)';
const DROPPED_BY_CAP: Record<ErrorSource, string> = {
  client: 'client reports',
  server: 'server errors',
};
const URL_PLACEHOLDER = '<url>';
const WHITESPACE_PATTERN = /\s+/g;
const URL_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
const BARE_HOST_TLDS = [
  'com',
  'net',
  'org',
  'edu',
  'gov',
  'biz',
  'io',
  'dev',
  'app',
  'ai',
  'xyz',
  'tv',
  'cc',
  'gg',
  'ly',
  'cloud',
  'tech',
  'online',
  'shop',
  'example',
  'invalid',
  'localhost',
  'ru',
  'cn',
  'tk',
  'ml',
  'ga',
  'cf',
  'gq',
  'uk',
  'de',
  'fr',
  'br',
  'jp',
  'kr',
  'nl',
  'eu',
  'ws',
  'su',
  'pw',
];
const BARE_HOST_PATTERN = new RegExp(
  `(?<![\\w.-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${BARE_HOST_TLDS.join('|')})(?![\\w-]|\\.\\w)(?::\\d{1,5})?(?:[/?#]\\S*)?`,
  'gi',
);

function withoutLinks(text: string): string {
  return text.replace(URL_PATTERN, URL_PLACEHOLDER).replace(BARE_HOST_PATTERN, URL_PLACEHOLDER);
}

export function messageOf(record: unknown): string {
  if (typeof record === 'string') {
    try {
      return messageOf(JSON.parse(record));
    } catch {
      return UNKNOWN_MESSAGE;
    }
  }
  if (record && typeof record === 'object' && 'message' in record) {
    const { message } = record;
    if (typeof message === 'string') {
      return withoutLinks(message)
        .replace(WHITESPACE_PATTERN, ' ')
        .trim()
        .slice(0, MAX_MESSAGE_CHARS);
    }
  }
  return UNKNOWN_MESSAGE;
}

interface DigestExtras {
  taggedCount: number;
  cappedSources: readonly ErrorSource[];
  truncatedAfterPages: number | undefined;
}

export function digestSubject(day: string, flaggedCount: number): string {
  return flaggedCount > 0
    ? `[portfolio] ${flaggedCount} error fingerprints for ${day}`
    : `[portfolio] error report cap reached for ${day}`;
}

function listedLines(totals: readonly FingerprintTotal[]): string[] {
  const sorted = [...totals].sort((a, b) => b.count - a.count);
  const lines = sorted.slice(0, MAX_LISTED_FINGERPRINTS).map((total) => {
    const reason = total.isNew ? 'new' : `over ${OVER_THRESHOLD_COUNT}`;
    const releases = [...total.releases].sort().map(withoutLinks).join(',');
    return `${total.fingerprint}  ${total.count}x  ${reason}  [${releases}]  ${total.message}`;
  });
  const hidden = sorted.length - lines.length;
  return hidden > 0 ? [...lines, `and ${hidden} more fingerprints`] : lines;
}

export function digestText(
  day: string,
  flagged: readonly FingerprintTotal[],
  { taggedCount, cappedSources, truncatedAfterPages }: DigestExtras,
): string {
  const fromServer = ({ fingerprint }: FingerprintTotal) =>
    fingerprint.startsWith(SERVER_FINGERPRINT_PREFIX);
  const serverLines = listedLines(flagged.filter(fromServer));
  const server = serverLines.length
    ? [`Server error fingerprints for ${day} (UTC).`, '', ...serverLines, '']
    : [];
  const partial =
    truncatedAfterPages === undefined
      ? []
      : [
          '',
          `The day index read stopped after ${truncatedAfterPages} pages, so this list and its counts are partial.`,
        ];
  const tagged =
    taggedCount > 0
      ? [`${taggedCount} fingerprints from foreign stacks or crawlers were not listed.`]
      : [];
  const caps = cappedSources.map(
    (source) =>
      `The daily report cap for ${source} errors was reached on ${day} (UTC), so later ${DROPPED_BY_CAP[source]} that day were dropped and this list may miss real errors.`,
  );
  return [
    ...server,
    `Client error fingerprints for ${day} (UTC) that are new or reached ${OVER_THRESHOLD_COUNT} reports.`,
    '',
    ...listedLines(flagged.filter((total) => !fromServer(total))),
    ...tagged,
    ...caps,
    ...partial,
  ].join('\n');
}
