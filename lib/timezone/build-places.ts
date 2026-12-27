import type { City } from '@/content/cities.schema';
import { COUNTRY_NAME_CORRECTIONS } from '@/content/country-names';
import { WORLD_MAP_GRID } from '@/content/world-map';
import { ZONE_ALIASES } from '@/content/zone-aliases';
import { projectToMap } from './overlap';
import type { CityEntry, PlaceFile, PlaceLanguage } from './place-lookup';

const DISPLAY_LOCALES: Record<PlaceLanguage, string> = { en: 'en', pt: 'pt-BR' };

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
    const cell = projectToMap(row.lat, row.lon);
    cities[row.id] = [
      city,
      row.country,
      row.zone,
      region ?? '',
      otherName,
      Math.floor(cell.x / WORLD_MAP_GRID.cellPx),
      Math.floor(cell.y / WORLD_MAP_GRID.cellPx),
    ];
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
