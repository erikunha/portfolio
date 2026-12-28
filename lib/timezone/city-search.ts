import { foldSearchText } from '@/content/zone-text';
import { NAME_SEPARATOR, type PlaceFile } from './place-lookup';

type Indexed = {
  readonly id: string;
  readonly names: readonly string[];
  readonly regions: readonly string[];
  readonly countries: readonly string[];
};

const startsWord = (text: string, needle: string) => ` ${text}`.includes(` ${needle}`);

const RANKS: readonly ((city: Indexed, needle: string) => boolean)[] = [
  (city, needle) => city.names[0]?.startsWith(needle) ?? false,
  (city, needle) => city.names.some((name) => startsWord(name, needle)),
  (city, needle) => city.regions.some((region) => startsWord(region, needle)),
  (city, needle) => city.names.some((name) => name.includes(needle)),
  (city, needle) => city.countries.some((country) => startsWord(country, needle)),
];

function officialCountryNames(locale: string): (code: string) => string {
  try {
    const names = new Intl.DisplayNames(locale, { type: 'region' });
    return (code) => (code ? (names.of(code) ?? '') : '');
  } catch {
    return () => '';
  }
}

export function cityIndex(file: PlaceFile): readonly Indexed[] {
  const official = ['en', 'pt-BR'].map(officialCountryNames);
  const countries = new Map<string, readonly string[]>();
  const countryNames = (code: string) => {
    const known = countries.get(code);
    if (known) return known;
    const names = [file.countries[code] ?? code, ...official.map((nameOf) => nameOf(code))].map(
      foldSearchText,
    );
    countries.set(code, names);
    return names;
  };
  return Object.entries(file.cities).map(([id, [city, code, , region, otherName]]) => ({
    id,
    names: [city, ...otherName.split(NAME_SEPARATOR)].filter(Boolean).map(foldSearchText),
    regions: region.split(NAME_SEPARATOR).map(foldSearchText),
    countries: countryNames(code),
  }));
}

export function searchCities(index: readonly Indexed[], query: string, limit: number): string[] {
  const needle = foldSearchText(query);
  return index
    .map((city) => ({ id: city.id, rank: RANKS.findIndex((holds) => holds(city, needle)) }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ id }) => id);
}
