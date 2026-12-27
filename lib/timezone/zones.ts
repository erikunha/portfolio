import { foldSearchText } from '@/content/search-fold';
import { KNOWN_ZONES } from '@/content/world-map';
import type { ZonePlaceCopy } from '@/content/zone-places';
import { MINUTES_PER_HOUR, MS_PER_MINUTE, pad2, utcClock } from '../time/time';

export const ERIK_TIME_ZONE = 'America/Sao_Paulo';
export const FALLBACK_TIME_ZONE = 'UTC';

const FORMAT_LOCALE = 'en-US';
export const DEGREES_PER_HOUR = 15;
const UTC_PREFIX = 'UTC';
const ZONE_PATH_SEPARATOR = '/';
const ZONE_WORD_SEPARATOR = '_';
const ZONE_WORD_JOINER = ' ';
const LABEL_JOINER = ', ';
const UTC_OFFSET_MINUTE_JOINER = ':';

type ZonePin = { code: string; lat: number; lon: number };
export type ZonePlace = {
  name: string;
  city: string;
  in?: string | undefined;
  pin: ZonePin | null;
};
type ZonePlaces = Readonly<Record<string, ZonePlaceCopy>>;
export type ZoneFilterResult = { zones: string[]; total: number };

type Geo = (typeof KNOWN_ZONES)[string];
type CuratedZone = { key: string; geo: Geo };

const wallClockFormatters = new Map<string, Intl.DateTimeFormat>();
const curatedResults = new Map<string, CuratedZone | null>();
let curatedByCanonical: Map<string, CuratedZone> | undefined;

function wallClockFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = wallClockFormatters.get(timeZone);
  if (cached) return cached;
  const created = new Intl.DateTimeFormat(FORMAT_LOCALE, {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  wallClockFormatters.set(timeZone, created);
  return created;
}

export function zoneOffsetMinutes(timeZone: string, at: Date): number {
  const parts = wallClockFormatter(timeZone).formatToParts(at);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  const wallAsUtc = Date.UTC(
    read('year'),
    read('month') - 1,
    read('day'),
    read('hour'),
    read('minute'),
    read('second'),
  );
  return Math.round((wallAsUtc - at.getTime()) / MS_PER_MINUTE);
}

export function formatUtcOffset(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const absolute = Math.abs(offsetMinutes);
  const hours = Math.floor(absolute / MINUTES_PER_HOUR);
  const minutes = absolute % MINUTES_PER_HOUR;
  const minutePart = minutes === 0 ? '' : `${UTC_OFFSET_MINUTE_JOINER}${pad2(minutes)}`;
  return `${UTC_PREFIX}${sign}${hours}${minutePart}`;
}

export function wallTime(timeZone: string, at: Date): Date {
  return new Date(at.getTime() + zoneOffsetMinutes(timeZone, at) * MS_PER_MINUTE);
}

export function formatClock(timeZone: string, at: Date, withSeconds: boolean): string {
  return utcClock(wallTime(timeZone, at), withSeconds);
}

function curatedLookup(): Map<string, CuratedZone> {
  if (curatedByCanonical) return curatedByCanonical;
  const lookup = new Map<string, CuratedZone>();
  for (const [key, geo] of Object.entries(KNOWN_ZONES)) {
    lookup.set(
      new Intl.DateTimeFormat(FORMAT_LOCALE, { timeZone: key }).resolvedOptions().timeZone,
      {
        key,
        geo,
      },
    );
  }
  curatedByCanonical = lookup;
  return lookup;
}

function resolveCuratedZone(timeZone: string): CuratedZone | null {
  const direct = Object.hasOwn(KNOWN_ZONES, timeZone) ? KNOWN_ZONES[timeZone] : undefined;
  if (direct) return { key: timeZone, geo: direct };
  try {
    const canonical = new Intl.DateTimeFormat(FORMAT_LOCALE, { timeZone }).resolvedOptions()
      .timeZone;
    return curatedLookup().get(canonical) ?? null;
  } catch {
    return null;
  }
}

function curatedZone(timeZone: string): CuratedZone | null {
  const cached = curatedResults.get(timeZone);
  if (cached !== undefined) return cached;
  const resolved = resolveCuratedZone(timeZone);
  curatedResults.set(timeZone, resolved);
  return resolved;
}

function zoneCity(timeZone: string): string {
  const lastSegment = timeZone.split(ZONE_PATH_SEPARATOR).pop() ?? timeZone;
  return lastSegment.replaceAll(ZONE_WORD_SEPARATOR, ZONE_WORD_JOINER);
}

function namedZone(timeZone: string, places: ZonePlaces) {
  const curated = curatedZone(timeZone);
  const names = curated ? places[curated.key] : undefined;
  return curated && names ? { names, geo: curated.geo } : null;
}

export function zoneLabel(timeZone: string, places: ZonePlaces): string {
  const named = namedZone(timeZone, places);
  if (!named) return zoneCity(timeZone);
  return `${named.names.city}${LABEL_JOINER}${named.names.country}`;
}

export function zonePlace(timeZone: string, places: ZonePlaces): ZonePlace {
  const named = namedZone(timeZone, places);
  if (!named) {
    const city = zoneCity(timeZone);
    return { name: city, city, pin: null };
  }
  const { code, lat, lon } = named.geo;
  const { city, country, in: preposition } = named.names;
  return { name: country, city, in: preposition, pin: { code, lat, lon } };
}

function listBrowserZones(): string[] {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return [];
  }
}

export function supportedZones(): readonly string[] {
  const zones = listBrowserZones();
  return zones.length > 0 ? zones : Object.keys(KNOWN_ZONES);
}

export function detectTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_TIME_ZONE;
  } catch {
    return FALLBACK_TIME_ZONE;
  }
}

function searchableNames(timeZone: string, places: ZonePlaces): string[] {
  const named = namedZone(timeZone, places);
  if (!named) return [timeZone];
  const { city, country, aliases = [] } = named.names;
  return [timeZone, city, country, ...aliases];
}

export function filterZones(
  zones: readonly string[],
  query: string,
  limit: number,
  places: ZonePlaces,
): ZoneFilterResult {
  const needle = foldSearchText(query);
  const matching = zones.filter(
    (zone) =>
      needle === '' ||
      searchableNames(zone, places).some((name) => foldSearchText(name).includes(needle)),
  );
  const curatedFirst = [
    ...matching.filter((zone) => curatedZone(zone) !== null),
    ...matching.filter((zone) => curatedZone(zone) === null),
  ];
  return { zones: curatedFirst.slice(0, limit), total: matching.length };
}
