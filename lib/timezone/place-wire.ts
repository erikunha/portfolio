import type { CityEntry, PlaceFile } from './place-lookup';

const NAME_DELIMITER = '\n';
const NUMBER_DELIMITER = ',';

export type PlaceWire = {
  readonly countries: PlaceFile['countries'];
  readonly zoneNames: readonly string[];
  readonly regions: readonly string[];
  readonly defaults: Readonly<Record<string, number>>;
  readonly names: string;
  readonly others: string;
  readonly codes: string;
  readonly zoneRefs: string;
  readonly regionRefs: string;
  readonly columns: string;
  readonly rows: string;
};

function positionIn(values: readonly string[]): (value: string) => number {
  const positions = new Map(values.map((value, position) => [value, position]));
  return (value) => positions.get(value) ?? -1;
}

export function encodePlaces(file: PlaceFile): PlaceWire {
  const idPosition = positionIn(Object.keys(file.cities));
  const entries = Object.values(file.cities);
  const zoneNames = [...new Set(entries.map((entry) => entry[2]))];
  const regions = [...new Set(entries.map((entry) => entry[3]))];
  const zonePosition = positionIn(zoneNames);
  const regionPosition = positionIn(regions);
  const column = (read: (entry: CityEntry) => string | number, delimiter: string) =>
    entries.map(read).join(delimiter);
  return {
    countries: file.countries,
    zoneNames,
    regions,
    defaults: Object.fromEntries(
      Object.entries(file.zones).map(([zone, id]) => [zone, idPosition(id)]),
    ),
    names: column((entry) => entry[0], NAME_DELIMITER),
    codes: column((entry) => entry[1], NUMBER_DELIMITER),
    zoneRefs: column((entry) => zonePosition(entry[2]), NUMBER_DELIMITER),
    regionRefs: column((entry) => regionPosition(entry[3]), NUMBER_DELIMITER),
    others: column((entry) => entry[4], NAME_DELIMITER),
    columns: column((entry) => entry[5], NUMBER_DELIMITER),
    rows: column((entry) => entry[6], NUMBER_DELIMITER),
  };
}

export function decodePlaces(wire: PlaceWire): PlaceFile {
  const names = wire.names.split(NAME_DELIMITER);
  const others = wire.others.split(NAME_DELIMITER);
  const [codes, zoneRefs, regionRefs, columns, rows] = [
    wire.codes,
    wire.zoneRefs,
    wire.regionRefs,
    wire.columns,
    wire.rows,
  ].map((list) => list.split(NUMBER_DELIMITER));
  const cities = names.map((name, index): [string, CityEntry] => [
    `c${index}`,
    [
      name,
      codes?.[index] ?? '',
      wire.zoneNames[Number(zoneRefs?.[index])] ?? '',
      wire.regions[Number(regionRefs?.[index])] ?? '',
      others[index] ?? '',
      Number(columns?.[index]),
      Number(rows?.[index]),
    ],
  ]);
  return {
    cities: Object.fromEntries(cities),
    countries: wire.countries,
    zones: Object.fromEntries(
      Object.entries(wire.defaults).map(([zone, index]) => [zone, `c${index}`]),
    ),
  };
}
