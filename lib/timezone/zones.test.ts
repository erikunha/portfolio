import { afterEach, describe, expect, it, vi } from 'vitest';
import { KNOWN_ZONES } from '@/content/world-map';
import {
  detectTimeZone,
  ERIK_TIME_ZONE,
  FALLBACK_TIME_ZONE,
  formatClock,
  formatUtcOffset,
  supportedZones,
  wallTime,
  zoneGeo,
  zoneOffsetMinutes,
} from './zones';

const JANUARY = new Date('2026-01-15T12:00:00Z');
const JULY = new Date('2026-07-15T12:00:00Z');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('zoneOffsetMinutes', () => {
  it('keeps America/Sao_Paulo at UTC-3 all year', () => {
    expect(ERIK_TIME_ZONE).toBe('America/Sao_Paulo');
    expect(zoneOffsetMinutes(ERIK_TIME_ZONE, JANUARY)).toBe(-180);
    expect(zoneOffsetMinutes(ERIK_TIME_ZONE, JULY)).toBe(-180);
  });

  it('returns the half-hour and quarter-hour offsets in whole minutes', () => {
    expect(zoneOffsetMinutes('Asia/Kolkata', JANUARY)).toBe(330);
    expect(zoneOffsetMinutes('Asia/Kathmandu', JANUARY)).toBe(345);
  });

  it('follows northern and southern DST', () => {
    expect(zoneOffsetMinutes('America/New_York', JANUARY)).toBe(-300);
    expect(zoneOffsetMinutes('America/New_York', JULY)).toBe(-240);
    expect(zoneOffsetMinutes('Australia/Sydney', JANUARY)).toBe(660);
    expect(zoneOffsetMinutes('Australia/Sydney', JULY)).toBe(600);
  });

  it('flips on the exact DST instant in New York', () => {
    expect(zoneOffsetMinutes('America/New_York', new Date('2026-03-08T06:59:59Z'))).toBe(-300);
    expect(zoneOffsetMinutes('America/New_York', new Date('2026-03-08T07:00:00Z'))).toBe(-240);
  });

  it('flips on the exact DST instant in Berlin', () => {
    expect(zoneOffsetMinutes('Europe/Berlin', new Date('2026-03-29T00:59:59Z'))).toBe(60);
    expect(zoneOffsetMinutes('Europe/Berlin', new Date('2026-03-29T01:00:00Z'))).toBe(120);
  });

  it('does not drift by a minute when the instant carries seconds and milliseconds', () => {
    const lateInMinute = new Date('2026-01-15T12:00:59.999Z');

    expect(
      zoneOffsetMinutes(ERIK_TIME_ZONE, lateInMinute),
      'offset must be exact at any second of the minute: a zone clock read to the minute while the instant keeps its seconds is off by up to 59s and rounds -3h to -3h01m',
    ).toBe(-180);
  });
});

describe('Erik zone', () => {
  it('formats to the offset the profile states', async () => {
    const { profile } = await import('@/content/profile');
    const { ERIK_TIME_ZONE } = await import('./zones');
    expect(
      formatUtcOffset(zoneOffsetMinutes(ERIK_TIME_ZONE, new Date('2026-01-15T12:00:00Z'))),
    ).toBe(profile.timezone);
  });
});

describe('formatUtcOffset', () => {
  it.each([
    [-180, 'UTC-3'],
    [330, 'UTC+5:30'],
    [345, 'UTC+5:45'],
    [0, 'UTC+0'],
    [600, 'UTC+10'],
    [-570, 'UTC-9:30'],
  ])('formats %i minutes as %s', (minutes, expected) => {
    expect(formatUtcOffset(minutes)).toBe(expected);
  });
});

describe('wallTime and formatClock', () => {
  it('gives hour 0 at local midnight, never 24', () => {
    const saoPauloMidnight = new Date('2026-01-15T03:00:00Z');
    const tokyoMidnight = new Date('2026-01-14T15:00:00Z');

    expect(
      formatClock(ERIK_TIME_ZONE, saoPauloMidnight, false),
      'a 12-hour-clock-off format returns 24 at midnight in some engines; the clock must use the h23 cycle',
    ).toBe('00:00');
    expect(formatClock('Asia/Tokyo', tokyoMidnight, false)).toBe('00:00');
  });

  it('moves the date with the clock when the zone is on another day', () => {
    const sundayInSaoPaulo = wallTime(ERIK_TIME_ZONE, new Date('2026-01-19T01:00:00Z'));

    expect(sundayInSaoPaulo.toISOString()).toBe('2026-01-18T22:00:00.000Z');
  });

  it('formats seconds only when asked', () => {
    const at = new Date('2026-01-15T03:00:07Z');

    expect(formatClock(ERIK_TIME_ZONE, at, true)).toBe('00:00:07');
    expect(formatClock(ERIK_TIME_ZONE, at, false)).toBe('00:00');
  });

  it('reads the half-hour zone wall clock', () => {
    expect(formatClock('Asia/Kolkata', JANUARY, true)).toBe('17:30:00');
  });
});

describe('zoneGeo', () => {
  it.each([
    ['Asia/Calcutta', 'Asia/Kolkata'],
    ['America/Buenos_Aires', 'America/Argentina/Buenos_Aires'],
  ])('pins the legacy id %s where %s is', (legacy, zone) => {
    expect(zoneGeo(legacy)).toEqual(zoneGeo(zone));
    expect(zoneGeo(legacy)).not.toBeNull();
  });

  it.each(['Mars/Olympus', 'constructor', '__proto__'])('knows no pin for %s', (zone) => {
    expect(zoneGeo(zone)).toBeNull();
  });
});

describe('supportedZones', () => {
  it('lists the browser zones', () => {
    const zones = supportedZones();

    expect(zones).toContain('America/Sao_Paulo');
    expect(zones).toContain('Europe/Berlin');
  });

  it('falls back to the curated zones when the browser cannot list them', () => {
    vi.spyOn(Intl, 'supportedValuesOf').mockImplementation(() => {
      throw new RangeError('unsupported');
    });

    expect(supportedZones()).toEqual(Object.keys(KNOWN_ZONES));
  });

  it('falls back to the curated zones when the browser lists none', () => {
    vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue([]);

    expect(supportedZones()).toEqual(Object.keys(KNOWN_ZONES));
  });
});

describe('detectTimeZone', () => {
  const stubResolved = (timeZone: string | undefined) =>
    vi
      .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
      .mockReturnValue({ timeZone } as Intl.ResolvedDateTimeFormatOptions);

  it('returns the browser zone', () => {
    stubResolved('Asia/Tokyo');

    expect(detectTimeZone()).toBe('Asia/Tokyo');
  });

  it('falls back to UTC when the browser reports no zone', () => {
    stubResolved(undefined);

    expect(detectTimeZone()).toBe(FALLBACK_TIME_ZONE);
  });

  it('falls back to UTC when the browser throws', () => {
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(detectTimeZone()).toBe(FALLBACK_TIME_ZONE);
  });
});
