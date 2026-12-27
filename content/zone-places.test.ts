import { describe, expect, it } from 'vitest';
import { KNOWN_ZONES } from './world-map';
import { ZONE_PLACES_EN } from './zone-places';

const zones = Object.keys(KNOWN_ZONES);
const english = (zone: string) => ZONE_PLACES_EN[zones.indexOf(zone)];

describe('place names', () => {
  it('has an English and a Portuguese country for every zone that has a pin', () => {
    const portuguese = Object.values(KNOWN_ZONES).map(({ pt }) => pt);

    for (const names of [ZONE_PLACES_EN, portuguese]) {
      expect(names).toHaveLength(zones.length);
      expect(names.filter((entry) => !entry.split('|')[1])).toEqual([]);
    }
  });

  it('gives every Portuguese country the preposition that goes before it', () => {
    expect(Object.values(KNOWN_ZONES).filter(({ pt }) => !pt.split('|')[2])).toEqual([]);
  });

  it('writes a city only where the identifier does not spell it', () => {
    expect(english('America/Argentina/Buenos_Aires')).toBe('|Argentina');
    expect(KNOWN_ZONES['Europe/Berlin']?.pt).toBe('Berlim|Alemanha|na');
  });
});
