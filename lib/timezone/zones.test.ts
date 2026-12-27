import { afterEach, describe, expect, it, vi } from 'vitest';
import { contactCopy } from '@/content/contact-copy';
import { KNOWN_ZONES } from '@/content/world-map';
import {
  detectTimeZone,
  ERIK_TIME_ZONE,
  FALLBACK_TIME_ZONE,
  filterZones,
  formatClock,
  formatUtcOffset,
  supportedZones,
  wallTime,
  zoneLabel,
  zoneOffsetMinutes,
  zonePlace,
} from './zones';

const JANUARY = new Date('2026-01-15T12:00:00Z');
const JULY = new Date('2026-07-15T12:00:00Z');
const EN = contactCopy.en.timezone;
const PT = contactCopy.pt.timezone;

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

describe('zoneLabel', () => {
  it('labels curated zones as City, Country', () => {
    expect(zoneLabel('America/Sao_Paulo', EN)).toBe('Sao Paulo, Brazil');
    expect(zoneLabel('America/Argentina/Buenos_Aires', EN)).toBe('Buenos Aires, Argentina');
    expect(zoneLabel('Asia/Kolkata', EN)).toBe('Kolkata, India');
  });

  it('labels other zones by city only', () => {
    expect(zoneLabel('Asia/Kathmandu', EN)).toBe('Kathmandu');
    expect(zoneLabel('America/Argentina/Cordoba', EN)).toBe('Cordoba');
    expect(zoneLabel('UTC', EN)).toBe('UTC');
  });
});

describe('legacy zone names', () => {
  it('treats a legacy alias as its curated zone: V8 lists Asia/Calcutta, not Asia/Kolkata', () => {
    expect(
      zoneLabel('Asia/Calcutta', EN),
      'browsers report and list legacy IANA aliases, so a curated lookup keyed only by the modern name loses the country for visitors in India',
    ).toBe('Kolkata, India');
    expect(zoneLabel('America/Buenos_Aires', EN)).toBe('Buenos Aires, Argentina');
    expect(zonePlace('Asia/Calcutta', EN)).toMatchObject({ name: 'India', pin: { code: 'BOM' } });
  });

  it('finds the curated zone by country through the legacy alias', () => {
    expect(filterZones(['Africa/Abidjan', 'Asia/Calcutta'], 'india', 10, EN).zones).toEqual([
      'Asia/Calcutta',
    ]);
    expect(filterZones(['Africa/Abidjan', 'Asia/Calcutta'], '', 10, EN).zones[0]).toBe(
      'Asia/Calcutta',
    );
  });
});

describe('zonePlace', () => {
  it('returns the curated country and the coordinates of its pin', () => {
    expect(zonePlace('Europe/Berlin', EN)).toEqual({
      name: 'Germany',
      city: 'Berlin',
      pin: { code: 'BER', lat: 52.5, lon: 13.4 },
    });
  });

  it.each([
    ['Pacific/Auckland', 'New Zealand'],
    ['Pacific/Honolulu', 'United States'],
    ['Australia/Sydney', 'Australia'],
    ['Africa/Johannesburg', 'South Africa'],
    ['America/Argentina/Buenos_Aires', 'Argentina'],
    ['America/Buenos_Aires', 'Argentina'],
    ['Africa/Lagos', 'Nigeria'],
    ['Africa/Nairobi', 'Kenya'],
    ['Asia/Kolkata', 'India'],
    ['Asia/Calcutta', 'India'],
    ['Asia/Singapore', 'Singapore'],
    ['Asia/Seoul', 'South Korea'],
    ['Asia/Shanghai', 'China'],
    ['Asia/Dubai', 'UAE'],
  ])('pins %s in %s', (zone, country) => {
    expect(zonePlace(zone, EN)).toMatchObject({ name: country, pin: expect.any(Object) });
  });

  it('names a zone with no known place by its city and gives it no pin', () => {
    expect(zonePlace('Asia/Kathmandu', EN)).toEqual({
      name: 'Kathmandu',
      city: 'Kathmandu',
      pin: null,
    });
    expect(zonePlace('America/North_Dakota/New_Salem', EN)).toEqual({
      name: 'New Salem',
      city: 'New Salem',
      pin: null,
    });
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

describe('filterZones', () => {
  const ZONES = [
    'Africa/Abidjan',
    'America/New_York',
    'America/Sao_Paulo',
    'Asia/Kathmandu',
    'Asia/Kolkata',
    'Europe/Berlin',
  ];

  it('puts curated zones first, then the rest, each in list order', () => {
    const { zones, total } = filterZones(ZONES, '', 10, EN);

    expect(total).toBe(ZONES.length);
    expect(zones).toEqual([
      'America/New_York',
      'America/Sao_Paulo',
      'Asia/Kolkata',
      'Europe/Berlin',
      'Africa/Abidjan',
      'Asia/Kathmandu',
    ]);
  });

  it('matches the city with spaces or underscores, ignoring case and padding', () => {
    expect(filterZones(ZONES, '  SAO paulo ', 10, EN).zones).toEqual(['America/Sao_Paulo']);
    expect(filterZones(ZONES, 'sao_paulo', 10, EN).zones).toEqual(['America/Sao_Paulo']);
  });

  it('matches the curated country name', () => {
    expect(filterZones(ZONES, 'brazil', 10, EN).zones).toEqual(['America/Sao_Paulo']);
    expect(filterZones(ZONES, 'india', 10, EN).zones).toEqual(['Asia/Kolkata']);
  });

  it('limits the visible matches but counts all of them', () => {
    const { zones, total } = filterZones(ZONES, 'a', 2, EN);

    expect(zones).toHaveLength(2);
    expect(total).toBeGreaterThan(2);
  });

  it('returns nothing for a query no zone matches', () => {
    expect(filterZones(ZONES, 'atlantis', 10, EN)).toEqual({ zones: [], total: 0 });
  });
});

describe('zone label and UTC offset', () => {
  it('pairs the label with the UTC offset at the instant', () => {
    expect(zoneLabel('Asia/Kolkata', EN)).toBe('Kolkata, India');
    expect(formatUtcOffset(zoneOffsetMinutes('Asia/Kolkata', JANUARY))).toBe('UTC+5:30');
    expect(formatUtcOffset(zoneOffsetMinutes('America/New_York', JULY))).toBe('UTC-4');
  });
});

describe('place names in the page language', () => {
  it('writes the country and the city in Portuguese', () => {
    expect(zonePlace('Europe/Berlin', PT)).toMatchObject({
      name: 'Alemanha',
      city: 'Berlim',
      in: 'na',
    });
    expect(zoneLabel('America/New_York', PT)).toBe('Nova York, Estados Unidos');
    expect(zoneLabel('Asia/Tokyo', PT)).toBe('Tóquio, Japão');
    expect(zoneLabel('Asia/Calcutta', PT)).toBe('Calcutá, Índia');
  });

  it('keeps the spelling of the identifier for a zone the site has no name for', () => {
    expect(zonePlace('Asia/Kathmandu', PT)).toEqual({
      name: 'Kathmandu',
      city: 'Kathmandu',
      pin: null,
    });
  });
});

describe('search by the name in either language', () => {
  it('finds a zone the browser lists under its legacy id by the current city name', () => {
    expect(filterZones(['Asia/Calcutta'], 'kolkata', 10, PT).zones).toEqual(['Asia/Calcutta']);
  });

  const zones = ['America/New_York', 'Asia/Tokyo', 'Europe/Berlin', 'Europe/Lisbon'];
  const cases = [
    ['alemanha', 'Europe/Berlin'],
    ['germany', 'Europe/Berlin'],
    ['japao', 'Asia/Tokyo'],
    ['Japão', 'Asia/Tokyo'],
    ['toquio', 'Asia/Tokyo'],
    ['tokyo', 'Asia/Tokyo'],
    ['nova york', 'America/New_York'],
    ['new york', 'America/New_York'],
    ['estados unidos', 'America/New_York'],
    ['united states', 'America/New_York'],
    ['lisboa', 'Europe/Lisbon'],
  ] as const;

  for (const [locale, places] of [
    ['en', EN],
    ['pt', PT],
  ] as const) {
    it.each(cases)(`finds %s on the ${locale} page`, (query, zone) => {
      expect(filterZones(zones, query, 10, places).zones).toEqual([zone]);
    });
  }
});
