import type { City } from '@/content/cities.schema';
import { COUNTRY_NAME_CORRECTIONS } from '@/content/country-names';
import { ZONE_ALIASES } from '@/content/zone-aliases';

export const PLACE_LANGUAGES = ['en', 'pt'] as const;
export type PlaceLanguage = (typeof PLACE_LANGUAGES)[number];

type CityEntry = readonly [
  city: string,
  country: string,
  zone: string,
  region: string,
  otherName: string,
];

export type PlaceFile = {
  readonly cities: Readonly<Record<string, CityEntry>>;
  readonly countries: Readonly<Record<string, string>>;
  readonly zones: Readonly<Record<string, string>>;
};

export type Place = {
  readonly id: string;
  readonly city: string;
  readonly country: string;
  readonly zone: string;
};

const DISPLAY_LOCALES: Record<PlaceLanguage, string> = { en: 'en', pt: 'pt-BR' };
const LABEL_SEPARATOR = ' / ';

function countryNames(language: PlaceLanguage, codes: readonly string[]): Record<string, string> {
  const names = new Intl.DisplayNames(DISPLAY_LOCALES[language], { type: 'region' });
  const corrections: Readonly<Record<string, string>> = COUNTRY_NAME_CORRECTIONS[language];
  return Object.fromEntries(
    codes.map((code) => [code, corrections[code] ?? names.of(code) ?? code]),
  );
}

export function buildPlaces(language: PlaceLanguage, rows: readonly City[]): PlaceFile {
  const namesakes = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.country} ${row[language]}`;
    namesakes.set(key, (namesakes.get(key) ?? 0) + 1);
  }
  const cities: Record<string, CityEntry> = {};
  const zones: Record<string, string> = {};
  for (const row of rows) {
    const region = row.region?.[language];
    const repeated = (namesakes.get(`${row.country} ${row[language]}`) ?? 0) > 1;
    const city = repeated && region ? `${row[language]}, ${region}` : row[language];
    const other = row[language === 'en' ? 'pt' : 'en'];
    const otherName = other === row[language] ? '' : other;
    cities[row.id] = [city, row.country, row.zone, region ?? '', otherName];
    zones[row.zone] ??= row.id;
  }
  for (const [alias, zone] of Object.entries(ZONE_ALIASES)) {
    const id = zones[zone];
    if (id) zones[alias] = id;
  }
  return {
    cities,
    countries: countryNames(language, [...new Set(rows.map((row) => row.country))]),
    zones,
  };
}

export function cityPlace(file: PlaceFile, id: string): Place | null {
  const entry = Object.hasOwn(file.cities, id) ? file.cities[id] : undefined;
  if (!entry) return null;
  const [city, code, zone] = entry;
  return { id, city, country: file.countries[code] ?? code, zone };
}

export function zonePlaceName(file: PlaceFile, zone: string): Place | null {
  const id = Object.hasOwn(file.zones, zone) ? file.zones[zone] : undefined;
  return id ? cityPlace(file, id) : null;
}

export const placeLabel = (place: Place | null) =>
  place ? `${place.city}${LABEL_SEPARATOR}${place.country}` : '';
