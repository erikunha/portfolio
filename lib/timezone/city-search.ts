import { foldSearchText } from '@/content/zone-text';
import { NAME_SEPARATOR, type PlaceFile } from './place-lookup';

type Indexed = {
  readonly id: string;
  readonly names: readonly string[];
  readonly region: string;
  readonly country: string;
};

const startsWord = (text: string, needle: string) => ` ${text}`.includes(` ${needle}`);

const RANKS: readonly ((city: Indexed, needle: string) => boolean)[] = [
  (city, needle) => city.names[0]?.startsWith(needle) ?? false,
  (city, needle) => city.names.some((name) => startsWord(name, needle)),
  (city, needle) => startsWord(city.region, needle),
  (city, needle) => city.names.some((name) => name.includes(needle)),
  (city, needle) => startsWord(city.country, needle),
];

export function cityIndex(file: PlaceFile): readonly Indexed[] {
  return Object.entries(file.cities).map(([id, [city, code, , region, otherName]]) => ({
    id,
    names: [city, ...otherName.split(NAME_SEPARATOR)].filter(Boolean).map(foldSearchText),
    region: foldSearchText(region),
    country: foldSearchText(file.countries[code] ?? code),
  }));
}

export function searchCities(index: readonly Indexed[], query: string, limit: number) {
  const needle = foldSearchText(query);
  const ranked = index
    .map((city) => ({ id: city.id, rank: RANKS.findIndex((holds) => holds(city, needle)) }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => a.rank - b.rank);
  return { ids: ranked.slice(0, limit).map(({ id }) => id), total: ranked.length };
}
