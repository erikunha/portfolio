import { foldSearchText } from '@/content/zone-text';
import { NAME_SEPARATOR, type PlaceFile, type PlaceLanguage } from './place-lookup';

type Indexed = {
  readonly id: string;
  readonly names: readonly string[];
  readonly region: string;
  readonly countries: readonly string[];
};

const startsWord = (text: string, needle: string) => ` ${text}`.includes(` ${needle}`);

const RANKS: readonly ((city: Indexed, needle: string) => boolean)[] = [
  (city, needle) => city.names[0]?.startsWith(needle) ?? false,
  (city, needle) => city.names.some((name) => startsWord(name, needle)),
  (city, needle) => startsWord(city.region, needle),
  (city, needle) => city.names.some((name) => name.includes(needle)),
  (city, needle) => city.countries.some((country) => startsWord(country, needle)),
];

function otherCountryNames(language: PlaceLanguage): (code: string) => string {
  try {
    const names = new Intl.DisplayNames(language === 'pt' ? 'en' : 'pt-BR', { type: 'region' });
    return (code) => (code ? (names.of(code) ?? '') : '');
  } catch {
    return () => '';
  }
}

export function cityIndex(file: PlaceFile, language: PlaceLanguage): readonly Indexed[] {
  const otherCountry = otherCountryNames(language);
  return Object.entries(file.cities).map(([id, [city, code, , region, otherName]]) => ({
    id,
    names: [city, ...otherName.split(NAME_SEPARATOR)].filter(Boolean).map(foldSearchText),
    region: foldSearchText(region),
    countries: [file.countries[code] ?? code, otherCountry(code)].map(foldSearchText),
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
