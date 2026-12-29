import { describe, expect, it } from 'vitest';
import { CITIES } from '@/content/cities';
import { buildPlaces } from './build-places';
import { cityPlace, placeLabel, zonePlaceName } from './place-lookup';

const EN = buildPlaces('en', CITIES);
const PT = buildPlaces('pt', CITIES);

describe('the city list', () => {
  it('names only zones the runtime accepts', () => {
    for (const { zone } of CITIES) {
      expect(() => new Intl.DateTimeFormat('en', { timeZone: zone })).not.toThrow();
    }
  });
});

describe('a place in the page language', () => {
  it.each([
    ['de-munich', 'Munich / Germany', 'Munique / Alemanha'],
    ['us-miami', 'Miami / United States', 'Miami / Estados Unidos'],
    ['us-portland-oregon', 'Portland, Oregon / United States', 'Portland, Oregon / Estados Unidos'],
    [
      'tt-port-of-spain',
      'Port of Spain / Trinidad and Tobago',
      'Port of Spain / Trinidad e Tobago',
    ],
  ])('labels %s as city and country', (id, english, portuguese) => {
    expect(placeLabel(cityPlace(EN, id))).toBe(english);
    expect(placeLabel(cityPlace(PT, id))).toBe(portuguese);
  });

  it('keeps the picked city, not the default city of its zone', () => {
    expect(cityPlace(EN, 'us-miami')).toMatchObject({ city: 'Miami', zone: 'America/New_York' });
    expect(zonePlaceName(EN, 'America/New_York')?.city).toBe('New York');
  });

  it.each([
    ['sg-singapore', 'Singapore', 'Singapura'],
    ['hk-hong-kong', 'Hong Kong', 'Hong Kong'],
    ['il-jerusalem', 'Jerusalem', 'Jerusalém'],
  ])('shows %s once, with no country beside it', (id, english, portuguese) => {
    expect(placeLabel(cityPlace(EN, id))).toBe(english);
    expect(placeLabel(cityPlace(PT, id))).toBe(portuguese);
  });

  it('gives each city its own cell on the map', () => {
    const miami = cityPlace(EN, 'us-miami')?.point;
    const newYork = cityPlace(EN, 'us-new-york')?.point;

    expect(miami?.y).toBeGreaterThan(newYork?.y ?? 0);
  });

  it.each([
    ['Asia/Calcutta', 'Calcutá / Índia'],
    ['America/Buenos_Aires', 'Buenos Aires / Argentina'],
    ['Europe/Kiev', 'Kiev / Ucrânia'],
  ])('resolves the old identifier %s', (zone, label) => {
    expect(placeLabel(zonePlaceName(PT, zone))).toBe(label);
  });

  it.each(['Mars/Olympus', 'constructor', '__proto__'])('knows nothing about %s', (name) => {
    expect(zonePlaceName(EN, name)).toBeNull();
    expect(cityPlace(EN, name)).toBeNull();
  });
});
