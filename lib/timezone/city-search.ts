import { foldSearchText } from '@/content/zone-text';
import { NAME_SEPARATOR, type PlaceFile } from './place-lookup';
import { zoneOffsetMinutes } from './zones';

type Indexed = {
  readonly id: string;
  readonly names: readonly string[];
  readonly regions: readonly string[];
  readonly countries: readonly string[];
  readonly zone: string;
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
  return Object.entries(file.cities).map(([id, [city, code, zone, region, otherName]]) => ({
    id,
    zone,
    names: [city, ...otherName.split(NAME_SEPARATOR)].filter(Boolean).map(foldSearchText),
    regions: region.split(NAME_SEPARATOR).map(foldSearchText),
    countries: [file.countries[code] ?? code, ...official.map((nameOf) => nameOf(code))].map(
      foldSearchText,
    ),
  }));
}

const NEARNESS = { SAME_ZONE: 0, SAME_AREA: 1, SAME_HOUR: 2, ELSEWHERE: 3 } as const;

function nearness(listed: string): (city: Indexed) => number {
  const now = new Date();
  const offsets = new Map<string, number>();
  const offsetOf = (zone: string) => {
    const known = offsets.get(zone) ?? zoneOffsetMinutes(zone, now);
    offsets.set(zone, known);
    return known;
  };
  const area = listed.slice(0, listed.indexOf('/') + 1);
  const shared = offsetOf(listed);
  return (city) => {
    if (city.zone === listed) return NEARNESS.SAME_ZONE;
    if (offsetOf(city.zone) !== shared) return NEARNESS.ELSEWHERE;
    return city.zone.startsWith(area) ? NEARNESS.SAME_AREA : NEARNESS.SAME_HOUR;
  };
}

export function searchCities(
  index: readonly Indexed[],
  query: string,
  limit: number,
  { home, located }: { home?: string; located?: string | undefined } = {},
) {
  const needle = foldSearchText(query);
  const first = needle === '' ? located : undefined;
  const rankOf =
    needle === '' && home
      ? nearness(home)
      : (city: Indexed) => RANKS.findIndex((holds) => holds(city, needle));
  const ranked = index
    .map((city) => ({ id: city.id, rank: rankOf(city) }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => a.rank - b.rank || Number(b.id === first) - Number(a.id === first));
  return { ids: ranked.slice(0, limit).map(({ id }) => id), total: ranked.length };
}
