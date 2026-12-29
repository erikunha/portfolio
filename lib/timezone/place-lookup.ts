import { WORLD_MAP_GRID } from '@/content/world-map';
import type { projectToMap } from './overlap';

export const PLACE_LANGUAGES = ['en', 'pt'] as const;
export type PlaceLanguage = (typeof PLACE_LANGUAGES)[number];

const LABEL_SEPARATOR = ' / ';
const CELL_CENTRE = 0.5;
export const NAME_SEPARATOR = '|';

export type CityEntry = readonly [
  city: string,
  country: string,
  zone: string,
  region: string,
  otherName: string,
  column: number,
  row: number,
];

export type PlaceFile = {
  readonly cities: Readonly<Record<string, CityEntry>>;
  readonly countries: Readonly<Record<string, string>>;
  readonly zones: Readonly<Record<string, string>>;
};

type MapPoint = ReturnType<typeof projectToMap>;

export type Place = {
  readonly id: string;
  readonly city: string;
  readonly country: string;
  readonly zone: string;
  readonly point: MapPoint;
};

export function cityPlace(file: PlaceFile, id: string): Place | null {
  const entry = Object.hasOwn(file.cities, id) ? file.cities[id] : undefined;
  if (!entry) return null;
  const [city, code, zone, , , column, row] = entry;
  const point = {
    x: (column + CELL_CENTRE) * WORLD_MAP_GRID.cellPx,
    y: (row + CELL_CENTRE) * WORLD_MAP_GRID.cellPx,
  };
  return { id, city, country: file.countries[code] ?? code, zone, point };
}

export function zonePlaceName(file: PlaceFile, zone: string): Place | null {
  const id = Object.hasOwn(file.zones, zone) ? file.zones[zone] : undefined;
  return id ? cityPlace(file, id) : null;
}

export function placeLabel(place: Place | null): string {
  if (!place) return '';
  const once = !place.country || place.country === place.city;
  return once ? place.city : `${place.city}${LABEL_SEPARATOR}${place.country}`;
}
