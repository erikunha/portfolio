import type { CityEntry, PlaceFile } from './place-lookup';

const OLDER_ZONES: Readonly<Record<string, string>> = {
  'America/Ciudad_Juarez': 'America/Denver',
  'America/Coyhaique': 'America/Punta_Arenas',
  'America/Nuuk': 'America/Godthab',
  'Europe/Kyiv': 'Europe/Kiev',
  'Pacific/Kanton': 'Pacific/Enderbury',
};

const CURRENT_NAMES = new Map(
  ['America/Nuuk', 'Europe/Kyiv', 'Pacific/Kanton'].map((zone) => [OLDER_ZONES[zone], zone]),
);

export const currentZone = (zone: string) => CURRENT_NAMES.get(zone) ?? zone;

export function usablePlaces(file: PlaceFile, knows: (zone: string) => boolean): PlaceFile {
  const known = new Map<string, string | undefined>();
  const usableZone = (zone: string) => {
    if (!known.has(zone)) {
      known.set(
        zone,
        [zone, OLDER_ZONES[zone]].find((id) => id !== undefined && knows(id)),
      );
    }
    return known.get(zone);
  };
  const cities: Record<string, CityEntry> = {};
  for (const [id, [city, country, zone, ...rest]] of Object.entries(file.cities)) {
    const usable = usableZone(zone);
    if (usable) cities[id] = [city, country, usable, ...rest];
  }
  const zones = Object.fromEntries(
    Object.entries(file.zones).filter(([, id]) => Object.hasOwn(cities, id)),
  );
  return { cities, countries: file.countries, zones };
}
