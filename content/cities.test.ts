import { describe, expect, it } from 'vitest';
import { CITIES } from './cities';
import { CitiesSchema } from './cities.schema';
import { ZONE_ALIASES } from './zone-aliases';

const COUNTRY_CODES =
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(
    ' ',
  );
const NO_PERMANENT_POPULATION = new Set(['AQ', 'BV', 'GS', 'HM', 'TF', 'UM']);
const UNINHABITED_ZONE =
  /^(Antarctica\/|Indian\/Kerguelen$|Atlantic\/South_Georgia$|America\/Danmarkshavn$|Pacific\/(Midway|Wake)$)/;

const defaults = new Map(
  CITIES.filter((city) => city.zoneDefault).map((city) => [city.zone, city]),
);
const covered = (zone: string) => defaults.has(zone) || defaults.has(ZONE_ALIASES[zone] ?? '');

describe('the city list', () => {
  it('matches the schema and repeats no id', () => {
    expect(CitiesSchema.safeParse(CITIES).error).toBeUndefined();
  });

  it('has a city in every inhabited country', () => {
    const listed = new Set(CITIES.map((city) => city.country));

    expect(
      COUNTRY_CODES.filter((code) => !(NO_PERMANENT_POPULATION.has(code) || listed.has(code))),
    ).toEqual([]);
  });

  it('gives one default city to each of its zones', () => {
    const zones = new Set(CITIES.map((city) => city.zone));

    expect(CITIES.filter((city) => city.zoneDefault)).toHaveLength(defaults.size);
    expect([...zones].filter((zone) => !defaults.has(zone))).toEqual([]);
  });

  it('names a default city for every inhabited zone the runtime lists', () => {
    const missing = Intl.supportedValuesOf('timeZone').filter(
      (zone) => !(UNINHABITED_ZONE.test(zone) || covered(zone)),
    );

    expect(missing).toEqual([]);
  });

  it('points every old zone identifier at a listed zone', () => {
    expect(Object.values(ZONE_ALIASES).filter((zone) => !defaults.has(zone))).toEqual([]);
  });
});

const UNASSIGNED_COUNTRY_CITIES = ['xk-pristina'];
const currentZone = (zone: string) => ZONE_ALIASES[zone] ?? zone;

it('puts every city in a time zone of its own country', () => {
  const misplaced = CITIES.filter((city) => {
    const zones = new Intl.Locale('und', { region: city.country }).getTimeZones() ?? [];
    return !zones.map(currentZone).includes(currentZone(city.zone));
  }).map((city) => city.id);

  expect(misplaced).toEqual(UNASSIGNED_COUNTRY_CITIES);
});
