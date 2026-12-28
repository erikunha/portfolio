import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cityIndex, searchCities } from './city-search';
import type { CityEntry, PlaceFile } from './place-lookup';

const ALL = 20;
const WINTER = new Date('2026-12-28T12:00:00Z');

const entry = (
  city: string,
  { country = '', zone = 'Etc/UTC', region = '', otherName = '' } = {},
): CityEntry => [city, country, zone, region, otherName, 0, 0];

const fileOf = (cities: PlaceFile['cities'], countries = {}): PlaceFile => ({
  cities,
  countries,
  zones: {},
});

const search = (file: PlaceFile, query: string, options = {}) =>
  searchCities(cityIndex(file), query, ALL, options).ids;

describe('the order of the matches', () => {
  const file = fileOf(
    {
      country: entry('Alpha', { country: 'SM' }),
      inside: entry('Lausanne'),
      region: entry('Rosario', { region: 'Cuyo|Santa Fe' }),
      other: entry('Beta', { otherName: 'Gamma|Porto San' }),
      none: entry('Quito', { country: 'EC', region: 'Pichincha', otherName: 'Delta' }),
      second: entry('Porto Santo'),
      start: entry('Sandnes'),
      later: entry('Santos', { otherName: 'Epsilon' }),
    },
    { SM: 'San Marino', EC: 'Ecuador' },
  );

  it('goes from the start of the name to a word, the region, the middle of a name and the country', () => {
    expect(search(file, 'san')).toEqual([
      'start',
      'later',
      'other',
      'second',
      'region',
      'inside',
      'country',
    ]);
  });

  it('does not move the city on the location line up once something is typed', () => {
    expect(search(file, 'san', { located: 'later' }).slice(0, 2)).toEqual(['start', 'later']);
  });
});

describe('the names a country answers to', () => {
  const file = fileOf(
    { berlin: entry('Berlin', { country: 'DE' }), alone: entry('Jerusalem') },
    {
      DE: 'Bundesrepublik',
    },
  );

  it.each(['bundesrepublik', 'germany', 'alemanha'])('finds its cities from %s', (query) => {
    expect(search(file, query)).toEqual(['berlin']);
  });

  it('uses the code when the file has no name for it', () => {
    expect(search(fileOf({ berlin: entry('Berlin', { country: 'DE' }) }), 'de')).toEqual([
      'berlin',
    ]);
  });
});

describe('the list with nothing typed', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: WINTER });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const file = fileOf({
    lisbon: entry('Lisbon', { zone: 'Europe/Lisbon' }),
    ship: entry('Ship', { zone: 'Etc/GMT-1' }),
    algiers: entry('Algiers', { zone: 'Africa/Algiers' }),
    paris: entry('Paris', { zone: 'Europe/Paris' }),
    munich: entry('Munich', { zone: 'Europe/Berlin' }),
    berlin: entry('Berlin', { zone: 'Europe/Berlin' }),
  });

  it('goes from the same zone to the same hour nearby, the same hour elsewhere and the rest', () => {
    expect(search(file, '', { home: 'Europe/Berlin' })).toEqual([
      'munich',
      'berlin',
      'paris',
      'ship',
      'algiers',
      'lisbon',
    ]);
  });

  it('starts at the city on the location line among those of its zone', () => {
    expect(search(file, '', { home: 'Europe/Berlin', located: 'berlin' }).slice(0, 2)).toEqual([
      'berlin',
      'munich',
    ]);
  });

  it('keeps the order of the file when the visitor zone is unknown', () => {
    expect(search(file, '')).toEqual(['lisbon', 'ship', 'algiers', 'paris', 'munich', 'berlin']);
  });
});
