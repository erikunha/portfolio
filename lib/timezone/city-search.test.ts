import { describe, expect, it } from 'vitest';
import { CITIES } from '@/content/cities';
import { buildPlaces } from './build-places';
import { cityIndex, searchCities } from './city-search';

const PT = cityIndex(buildPlaces('pt', CITIES));
const found = (query: string) => searchCities(PT, query, 8).ids;

describe('searching the city list', () => {
  it.each([
    ['sao paulo', 'sao-paulo'],
    ['munich', 'munich'],
    ['munique', 'munich'],
    ['florida', 'miami'],
    ['massachusetts', 'boston'],
    ['alemanha', 'berlin'],
  ])('finds %s', (query, id) => {
    expect(found(query)[0]).toBe(id);
  });

  it('puts a name that starts with the query before one that only holds it', () => {
    expect(found('por').slice(0, 3)).toEqual([
      'portland-maine',
      'portland-oregon',
      'port-of-spain',
    ]);
  });

  it('counts every match and returns only the first ones', () => {
    expect(searchCities(PT, '', 3)).toMatchObject({ total: CITIES.length });
    expect(searchCities(PT, '', 3).ids).toHaveLength(3);
  });

  it('finds nothing for an unknown name', () => {
    expect(searchCities(PT, 'qqqq', 8)).toEqual({ ids: [], total: 0 });
  });
});
