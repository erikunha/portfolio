import { describe, expect, it } from 'vitest';
import { CITIES } from '@/content/cities';
import { buildPlaces } from './build-places';
import { cityIndex, searchCities } from './city-search';

const PT = cityIndex(buildPlaces('pt', CITIES), 'pt');
const found = (query: string) => searchCities(PT, query, 8).ids;

describe('searching the city list', () => {
  it.each([
    ['sao paulo', 'br-sao-paulo'],
    ['munich', 'de-munich'],
    ['munique', 'de-munich'],
    ['florida', 'us-miami'],
    ['massachusetts', 'us-boston'],
    ['alemanha', 'de-berlin'],
  ])('finds %s', (query, id) => {
    expect(found(query)[0]).toBe(id);
  });

  it('puts a name that starts with the query before one that only holds it', () => {
    const [first] = found('porto');

    expect(first).toBe('pt-porto');
  });

  it.each([
    ['wroclaw', 'Wrocław'],
    ['diyarbakir', 'Diyarbakır'],
    ['tromso', 'Tromsø'],
    ['bodo', 'Bodø'],
  ])('finds %s however its letters are written', (plain, written) => {
    expect(found(plain)).not.toEqual([]);
    expect(found(written)).toEqual(found(plain));
  });

  it.each(['israel', 'palestina', 'palestine'])('finds Jerusalem from %s', (query) => {
    expect(searchCities(PT, query, CITIES.length).ids).toContain('il-jerusalem');
  });

  it.each([
    ['germany', 'de-berlin'],
    ['japan', 'jp-tokyo'],
  ])('finds cities by the English country name %s on the Portuguese page', (query, id) => {
    expect(searchCities(PT, query, CITIES.length).ids).toContain(id);
  });

  it('opens on the cities of the visitor zone, then those that share its hour', () => {
    const { ids, total } = searchCities(PT, '', 8, 'Europe/Berlin');

    expect(ids[0]).toBe('de-berlin');
    expect(ids).toContain('de-munich');
    expect(total).toBe(CITIES.length);
  });

  it('counts every match and returns only the first ones', () => {
    expect(searchCities(PT, '', 3)).toMatchObject({ total: CITIES.length });
    expect(searchCities(PT, '', 3).ids).toHaveLength(3);
  });

  it('finds nothing for an unknown name', () => {
    expect(searchCities(PT, 'qqqq', 8)).toEqual({ ids: [], total: 0 });
  });
});
