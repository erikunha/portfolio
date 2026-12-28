import { describe, expect, it } from 'vitest';
import { CITIES } from '@/content/cities';
import { buildPlaces } from './build-places';
import { cityIndex, searchCities } from './city-search';

const PT = cityIndex(buildPlaces('pt', CITIES));
const found = (query: string) => searchCities(PT, query, 8);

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
    expect(searchCities(PT, query, CITIES.length)).toContain('il-jerusalem');
  });

  it.each([
    ['germany', 'de-berlin'],
    ['japan', 'jp-tokyo'],
  ])('finds cities by the English country name %s on the Portuguese page', (query, id) => {
    expect(searchCities(PT, query, CITIES.length)).toContain(id);
  });

  it('returns only the first matches', () => {
    expect(searchCities(PT, '', 3)).toHaveLength(3);
  });

  it('finds nothing for an unknown name', () => {
    expect(searchCities(PT, 'qqqq', 8)).toEqual([]);
  });
});

const PAGES = {
  en: cityIndex(buildPlaces('en', CITIES)),
  pt: cityIndex(buildPlaces('pt', CITIES)),
};

describe.each(['en', 'pt'] as const)('the first result on the %s page', (language) => {
  it.each([
    ['united arab emirates', 'ae-dubai'],
    ['emirados arabes unidos', 'ae-dubai'],
    ['south carolina', 'us-charleston-south-carolina'],
    ['carolina do sul', 'us-charleston-south-carolina'],
    ['st louis', 'us-st-louis'],
    ['port au prince', 'ht-port-au-prince'],
    ['n’djamena', 'td-ndjamena'],
    ["n'djamena", 'td-ndjamena'],
    ['burma', 'mm-yangon'],
  ])('for %s is %s', (query, id) => {
    expect(searchCities(PAGES[language], query, 8)[0]).toBe(id);
  });
});
