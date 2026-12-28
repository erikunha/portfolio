import type { City } from '@/content/cities.schema';
import { COUNTRY_NAME_CORRECTIONS } from '@/content/country-names';
import { WORLD_MAP_GRID } from '@/content/world-map';
import { ZONE_ALIASES } from '@/content/zone-aliases';
import { projectToMap } from './overlap';
import { type CityEntry, NAME_SEPARATOR, type PlaceFile, type PlaceLanguage } from './place-lookup';

const DISPLAY_LOCALES: Record<PlaceLanguage, string> = { en: 'en', pt: 'pt-BR' };

function countryNames(language: PlaceLanguage, codes: readonly string[]): Record<string, string> {
  const names = new Intl.DisplayNames(DISPLAY_LOCALES[language], { type: 'region' });
  const corrected = (code: string) => {
    const name = COUNTRY_NAME_CORRECTIONS[code];
    return typeof name === 'string' ? name : name?.[language];
  };
  return Object.fromEntries(codes.map((code) => [code, corrected(code) ?? names.of(code) ?? code]));
}

function otherNames(row: City, language: PlaceLanguage): string {
  const other = row[language === 'en' ? 'pt' : 'en'];
  return [other === row[language] ? '' : other, ...(row.also ?? []), ...(row.aloneFor ?? [])]
    .filter(Boolean)
    .join(NAME_SEPARATOR);
}

const regionIn = ({ region }: City, language: PlaceLanguage) =>
  typeof region === 'string' ? region : region?.[language];

function regionNames(row: City, language: PlaceLanguage): string {
  const names = [regionIn(row, language), regionIn(row, language === 'en' ? 'pt' : 'en')];
  return [...new Set(names)].filter(Boolean).join(NAME_SEPARATOR);
}

const bySizeThenZoneDefault = (a: City, b: City) =>
  a.size - b.size || Number(b.zoneDefault ?? false) - Number(a.zoneDefault ?? false);

export function buildPlaces(language: PlaceLanguage, rows: readonly City[]): PlaceFile {
  const namesakes = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.country} ${row[language]}`;
    namesakes.set(key, (namesakes.get(key) ?? 0) + 1);
  }
  const cities: Record<string, CityEntry> = {};
  const zones: Record<string, string> = {};
  for (const row of [...rows].sort(bySizeThenZoneDefault)) {
    const region = regionIn(row, language);
    const repeated = (namesakes.get(`${row.country} ${row[language]}`) ?? 0) > 1;
    const city = repeated && region ? `${row[language]}, ${region}` : row[language];
    const otherName = otherNames(row, language);
    const cell = projectToMap(row.lat, row.lon);
    cities[row.id] = [
      city,
      row.aloneFor ? '' : row.country,
      row.zone,
      regionNames(row, language),
      otherName,
      Math.floor(cell.x / WORLD_MAP_GRID.cellPx),
      Math.floor(cell.y / WORLD_MAP_GRID.cellPx),
    ];
    if (row.zoneDefault) zones[row.zone] = row.id;
  }
  for (const [alias, zone] of Object.entries(ZONE_ALIASES)) {
    const id = zones[zone];
    if (id) zones[alias] = id;
  }
  return {
    cities,
    countries: countryNames(language, [
      ...new Set(rows.filter((row) => !row.aloneFor).map((row) => row.country)),
    ]),
    zones,
  };
}
