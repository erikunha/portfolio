import { describe, expect, it } from 'vitest';
import { CITIES } from '@/content/cities';
import { buildPlaces } from './build-places';
import { decodePlaces, encodePlaces } from './place-wire';

describe('the city file on the wire', () => {
  it.each(['en', 'pt'] as const)('loses no city and no zone default (%s)', (language) => {
    const built = buildPlaces(language, CITIES);

    const read = decodePlaces(encodePlaces(built));

    expect(Object.values(read.cities)).toEqual(Object.values(built.cities));
    expect(Object.entries(read.zones).map(([zone, id]) => [zone, read.cities[id]])).toEqual(
      Object.entries(built.zones).map(([zone, id]) => [zone, built.cities[id]]),
    );
  });
});
