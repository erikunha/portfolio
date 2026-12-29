import { describe, expect, it } from 'vitest';
import type { City } from '@/content/cities.schema';
import { buildPlaces } from './build-places';
import type { PlaceLanguage } from './place-lookup';

const ROWS: readonly City[] = Object.freeze<City[]>([
  {
    id: 'us-springfield-illinois',
    en: 'Springfield',
    pt: 'Springfield',
    country: 'US',
    zone: 'America/Chicago',
    region: { en: 'Illinois', pt: 'Ilinóis' },
    lat: 39.8,
    lon: -89.6,
    size: 3,
  },
  {
    id: 'us-springfield-massachusetts',
    en: 'Springfield',
    pt: 'Springfield',
    country: 'US',
    zone: 'America/New_York',
    region: 'Massachusetts',
    lat: 42.1,
    lon: -72.6,
    size: 2,
  },
  {
    id: 'de-munich',
    en: 'Munich',
    pt: 'Munique',
    also: ['München', 'Minga'],
    country: 'DE',
    zone: 'Europe/Berlin',
    region: { en: 'Bavaria', pt: 'Baviera' },
    lat: 48.1,
    lon: 11.6,
    size: 1,
  },
  {
    id: 'de-berlin',
    en: 'Berlin',
    pt: 'Berlim',
    country: 'DE',
    zone: 'Europe/Berlin',
    lat: 52.5,
    lon: 13.4,
    size: 1,
    zoneDefault: true,
  },
  {
    id: 'il-jerusalem',
    en: 'Jerusalem',
    pt: 'Jerusalém',
    country: 'IL',
    aloneFor: ['Israel', 'Palestine'],
    zone: 'Asia/Jerusalem',
    lat: 31.8,
    lon: 35.2,
    size: 1,
  },
  {
    id: 'in-kolkata',
    en: 'Kolkata',
    pt: 'Calcutá',
    country: 'IN',
    zone: 'Asia/Kolkata',
    lat: 22.6,
    lon: 88.4,
    size: 1,
    zoneDefault: true,
  },
  {
    id: 'ae-dubai',
    en: 'Dubai',
    pt: 'Dubai',
    country: 'AE',
    zone: 'Asia/Dubai',
    lat: 25.2,
    lon: 55.3,
    size: 2,
  },
  {
    id: 'hk-hong-kong',
    en: 'Hong Kong',
    pt: 'Hong Kong',
    country: 'HK',
    zone: 'Asia/Hong_Kong',
    lat: 22.3,
    lon: 114.2,
    size: 4,
  },
]);

const texts = (language: PlaceLanguage) =>
  Object.entries(buildPlaces(language, ROWS).cities).map(([id, entry]) => [
    id,
    ...entry.slice(0, 5),
  ]);

describe('the place file of a language', () => {
  it('lists the largest cities first, the default city of a zone before its equals, in English', () => {
    expect(texts('en')).toEqual([
      ['de-berlin', 'Berlin', 'DE', 'Europe/Berlin', '', 'Berlim'],
      ['in-kolkata', 'Kolkata', 'IN', 'Asia/Kolkata', '', 'Calcutá'],
      ['de-munich', 'Munich', 'DE', 'Europe/Berlin', 'Bavaria|Baviera', 'Munique|München|Minga'],
      ['il-jerusalem', 'Jerusalem', '', 'Asia/Jerusalem', '', 'Jerusalém|Israel|Palestine'],
      [
        'us-springfield-massachusetts',
        'Springfield, Massachusetts',
        'US',
        'America/New_York',
        'Massachusetts',
        '',
      ],
      ['ae-dubai', 'Dubai', 'AE', 'Asia/Dubai', '', ''],
      [
        'us-springfield-illinois',
        'Springfield, Illinois',
        'US',
        'America/Chicago',
        'Illinois|Ilinóis',
        '',
      ],
      ['hk-hong-kong', 'Hong Kong', 'HK', 'Asia/Hong_Kong', '', ''],
    ]);
  });

  it('puts the names and regions of the page language first in Portuguese', () => {
    expect(texts('pt')).toEqual([
      ['de-berlin', 'Berlim', 'DE', 'Europe/Berlin', '', 'Berlin'],
      ['in-kolkata', 'Calcutá', 'IN', 'Asia/Kolkata', '', 'Kolkata'],
      ['de-munich', 'Munique', 'DE', 'Europe/Berlin', 'Baviera|Bavaria', 'Munich|München|Minga'],
      ['il-jerusalem', 'Jerusalém', '', 'Asia/Jerusalem', '', 'Jerusalem|Israel|Palestine'],
      [
        'us-springfield-massachusetts',
        'Springfield, Massachusetts',
        'US',
        'America/New_York',
        'Massachusetts',
        '',
      ],
      ['ae-dubai', 'Dubai', 'AE', 'Asia/Dubai', '', ''],
      [
        'us-springfield-illinois',
        'Springfield, Ilinóis',
        'US',
        'America/Chicago',
        'Ilinóis|Illinois',
        '',
      ],
      ['hk-hong-kong', 'Hong Kong', 'HK', 'Asia/Hong_Kong', '', ''],
    ]);
  });

  it('names each country once, the short name where the official one is too long', () => {
    expect(buildPlaces('en', ROWS).countries).toEqual({
      US: 'United States',
      DE: 'Germany',
      IN: 'India',
      AE: 'UAE',
      HK: 'Hong Kong',
    });
    expect(buildPlaces('pt', ROWS).countries).toEqual({
      US: 'Estados Unidos',
      DE: 'Alemanha',
      IN: 'Índia',
      AE: 'Emirados',
      HK: 'Hong Kong',
    });
  });

  it('opens a zone and its old identifiers at the default city of the zone', () => {
    expect(buildPlaces('en', ROWS).zones).toEqual({
      'Europe/Berlin': 'de-berlin',
      'Asia/Kolkata': 'in-kolkata',
      'Asia/Calcutta': 'in-kolkata',
    });
  });
});
