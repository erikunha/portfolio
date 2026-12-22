import { z } from 'zod';
import { pad2, SECONDS_PER_MINUTE } from '@/lib/time/time';

const FeedVideoSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  thumbnailUrl: z.string(),
  publishedAt: z.string(),
  description: z.string().optional(),
});

export const EnrichedVideoSchema = FeedVideoSchema.extend({
  duration: z.string().optional(),
  viewCount: z.number().optional(),
});

export type FeedVideo = z.infer<typeof FeedVideoSchema>;
export type EnrichedVideo = z.infer<typeof EnrichedVideoSchema>;

const ENTRY_OPEN_RE = /<entry\b[^<>]*>/g;
const ENTRY_CLOSE = '</entry>';
const VIDEO_ID_RE = /<yt:videoId>([^<]+)<\/yt:videoId>/;
const TITLE_OPEN_RE = /<title(?:\s[^<>]*)?>/;
const TITLE_CLOSE = '</title>';
const LINK_RE = /<link\b(?=[^<>]*\srel="alternate")[^<>]*\shref="([^"]+)"/;
const PUBLISHED_RE = /<published>([^<]+)<\/published>/;
const THUMBNAIL_RE = /<media:thumbnail\b[^<>]*url="([^"]+)"/;
const DESCRIPTION_OPEN_RE = /<media:description>/;
const DESCRIPTION_CLOSE = '</media:description>';
const ISO_DURATION_RE = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

const REFERENCE_RE = /&(?:#x([\da-f]+)|#(\d+)|([a-z]+));/gi;
const CDATA_OPEN = '<![CDATA[';
const CDATA_CLOSE = ']]>';
const LAST_CODE_POINT = 0x10ffff;
const FIRST_SURROGATE = 0xd800;
const LAST_SURROGATE = 0xdfff;

const YTIMG_SHARD_HOST_RE = /^https:\/\/i\d\.ytimg\.com\//;
const YTIMG_CANONICAL_ORIGIN = 'https://i.ytimg.com/';

export function canonicalThumbnailUrl(url: string): string {
  return url.replace(YTIMG_SHARD_HOST_RE, YTIMG_CANONICAL_ORIGIN);
}

function fromReference(match: string, codePoint: number): string {
  const isCharacter =
    codePoint > 0 &&
    codePoint <= LAST_CODE_POINT &&
    (codePoint < FIRST_SURROGATE || codePoint > LAST_SURROGATE);
  return isCharacter ? String.fromCodePoint(codePoint) : match;
}

function decodeEntities(text: string): string {
  return text.replace(REFERENCE_RE, (match, hex?: string, dec?: string, name?: string) => {
    if (hex !== undefined) return fromReference(match, Number.parseInt(hex, 16));
    if (dec !== undefined) return fromReference(match, Number.parseInt(dec, 10));
    const entity = name?.toLowerCase() ?? '';
    return Object.hasOwn(NAMED_ENTITIES, entity) ? (NAMED_ENTITIES[entity] ?? match) : match;
  });
}

function decodeXmlText(raw: string): string {
  const parts: string[] = [];
  let cursor = 0;
  for (let open = raw.indexOf(CDATA_OPEN); open !== -1; open = raw.indexOf(CDATA_OPEN, cursor)) {
    const close = raw.indexOf(CDATA_CLOSE, open);
    if (close === -1) break;
    parts.push(decodeEntities(raw.slice(cursor, open)), raw.slice(open + CDATA_OPEN.length, close));
    cursor = close + CDATA_CLOSE.length;
  }
  parts.push(decodeEntities(raw.slice(cursor)));
  return parts.join('').trim();
}

function firstGroup(source: string, pattern: RegExp): string | undefined {
  const match = pattern.exec(source);
  const value = match?.[1];
  return value === undefined ? undefined : decodeXmlText(value);
}

function elementText(source: string, open: RegExp, close: string): string | undefined {
  const match = open.exec(source);
  if (match === null) return undefined;
  const start = match.index + match[0].length;
  const end = source.indexOf(close, start);
  return end === -1 ? undefined : decodeXmlText(source.slice(start, end));
}

function* entriesOf(xml: string): Generator<string> {
  const open = new RegExp(ENTRY_OPEN_RE);
  while (open.test(xml)) {
    const start = open.lastIndex;
    const end = xml.indexOf(ENTRY_CLOSE, start);
    if (end === -1) return;
    yield xml.slice(start, end);
    open.lastIndex = end + ENTRY_CLOSE.length;
  }
}

export function parseFeed(xml: string, limit = Number.POSITIVE_INFINITY): FeedVideo[] {
  const videos: FeedVideo[] = [];
  for (const entry of entriesOf(xml)) {
    if (videos.length >= limit) break;
    const id = firstGroup(entry, VIDEO_ID_RE);
    const title = elementText(entry, TITLE_OPEN_RE, TITLE_CLOSE);
    const publishedAt = firstGroup(entry, PUBLISHED_RE);
    if (!id || !title || !publishedAt) continue;

    const url = firstGroup(entry, LINK_RE) ?? `https://www.youtube.com/watch?v=${id}`;
    const feedThumbnail = firstGroup(entry, THUMBNAIL_RE);
    const thumbnailUrl =
      feedThumbnail === undefined
        ? `${YTIMG_CANONICAL_ORIGIN}vi/${id}/hqdefault.jpg`
        : canonicalThumbnailUrl(feedThumbnail);
    const description = elementText(entry, DESCRIPTION_OPEN_RE, DESCRIPTION_CLOSE);

    const video: FeedVideo = { id, title, url, thumbnailUrl, publishedAt };
    if (description) video.description = description;
    videos.push(video);
  }
  return videos;
}

const HOURS_PER_DAY = 24;
const SHORTS_PATH = '/shorts/';
const SHORT_MAX_SECONDS = 180;
const CLOCK_MIN_FIELDS = 2;
const CLOCK_MAX_FIELDS = 3;

function durationSeconds(formatted: string): number | null {
  const parts = formatted.split(':').map(Number);
  if (parts.length < CLOCK_MIN_FIELDS || parts.length > CLOCK_MAX_FIELDS) {
    return null;
  }
  return parts.reduce((total, part) => total * SECONDS_PER_MINUTE + part, 0);
}

export function isShortUrl(video: FeedVideo): boolean {
  return video.url.includes(SHORTS_PATH);
}

export function isShort(video: EnrichedVideo): boolean {
  if (isShortUrl(video)) return true;
  const seconds = video.duration === undefined ? null : durationSeconds(video.duration);
  return seconds !== null && seconds <= SHORT_MAX_SECONDS;
}

export function parseIsoDuration(iso: string): string | null {
  const match = ISO_DURATION_RE.exec(iso);
  if (!match) return null;
  const [, days, hours, minutes, seconds] = match;
  const d = Number(days ?? 0);
  if (d === 0 && hours === undefined && minutes === undefined && seconds === undefined) return null;

  const h = d * HOURS_PER_DAY + Number(hours ?? 0);
  const m = Number(minutes ?? 0);
  const s = Number(seconds ?? 0);

  if (h > 0) return `${h}:${pad2(m)}:${pad2(s)}`;
  return `${m}:${pad2(s)}`;
}

export type PlaylistItemsPayload = {
  items?: Array<{
    snippet?: {
      title?: string;
      publishedAt?: string;
      description?: string;
      resourceId?: { videoId?: string };
    };
    status?: { privacyStatus?: string };
  }>;
  nextPageToken?: string;
};

const PUBLIC_PRIVACY_STATUS = 'public';

export function parsePlaylistItems(
  payload: PlaylistItemsPayload,
  limit = Number.POSITIVE_INFINITY,
): FeedVideo[] {
  const videos: FeedVideo[] = [];
  for (const item of payload.items ?? []) {
    if (videos.length >= limit) break;
    if (item.status?.privacyStatus !== PUBLIC_PRIVACY_STATUS) continue;
    const id = item.snippet?.resourceId?.videoId;
    const title = item.snippet?.title;
    const publishedAt = item.snippet?.publishedAt;
    if (!id || !title || !publishedAt) continue;

    const video: FeedVideo = {
      id,
      title,
      url: `https://www.youtube.com/watch?v=${id}`,
      thumbnailUrl: `${YTIMG_CANONICAL_ORIGIN}vi/${id}/hqdefault.jpg`,
      publishedAt,
    };
    if (item.snippet?.description) video.description = item.snippet.description;
    videos.push(video);
  }
  return videos;
}
