import { KNOWN_ZONES } from '@/content/world-map';
import { MINUTES_PER_HOUR, MS_PER_MINUTE, pad2, utcClock } from '../time/time';

export const ERIK_TIME_ZONE = 'America/Sao_Paulo';
export const FALLBACK_TIME_ZONE = 'UTC';

const FORMAT_LOCALE = 'en-US';
export const DEGREES_PER_HOUR = 15;
const UTC_PREFIX = 'UTC';
const UTC_OFFSET_MINUTE_JOINER = ':';
const REPORTED_LEGACY_ZONES: Readonly<Record<string, string>> = {
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'Asia/Calcutta': 'Asia/Kolkata',
};

const wallClockFormatters = new Map<string, Intl.DateTimeFormat>();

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

export function zoneGeo(timeZone: string) {
  const key = Object.hasOwn(REPORTED_LEGACY_ZONES, timeZone)
    ? REPORTED_LEGACY_ZONES[timeZone]
    : timeZone;
  return key && Object.hasOwn(KNOWN_ZONES, key) ? (KNOWN_ZONES[key] ?? null) : null;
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
