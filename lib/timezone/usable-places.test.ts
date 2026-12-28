import { describe, expect, it } from 'vitest';
import { CITIES } from '@/content/cities';
import { buildPlaces } from './build-places';
import { cityPlace, zonePlaceName } from './place-lookup';
import { usablePlaces } from './usable-places';

const FILE = buildPlaces('en', CITIES);
const without = (...unknown: string[]) => usablePlaces(FILE, (zone) => !unknown.includes(zone));
const zonesOf = (file: typeof FILE) =>
  new Set(Object.values(file.cities).map(([, , zone]) => zone));

describe('the places a browser can tell the time of', () => {
  it.each([
    ['Europe/Kyiv', 'Europe/Kiev'],
    ['America/Nuuk', 'America/Godthab'],
    ['America/Ciudad_Juarez', 'America/Denver'],
    ['America/Coyhaique', 'America/Punta_Arenas'],
    ['Pacific/Kanton', 'Pacific/Enderbury'],
  ])('keeps the cities of %s on %s where the newer id is unknown', (zone, older) => {
    const file = without(zone);

    expect(Object.keys(file.cities)).toHaveLength(Object.keys(FILE.cities).length);
    expect(zonesOf(file)).toContain(older);
    expect(zonesOf(file)).not.toContain(zone);
  });

  it('leaves out a city whose time the browser cannot tell', () => {
    const file = without('Europe/Berlin');

    expect(cityPlace(file, 'de-berlin')).toBeNull();
    expect(zonePlaceName(file, 'Europe/Berlin')).toBeNull();
    expect(cityPlace(file, 'br-sao-paulo')).not.toBeNull();
  });

  it('changes nothing where every zone is known', () => {
    expect(without()).toEqual(FILE);
  });
});
