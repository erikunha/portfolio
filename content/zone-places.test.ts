import { describe, expect, it } from 'vitest';
import { KNOWN_ZONES } from './world-map';
import { zonePlacesFor } from './zone-places';

const curated = Object.keys(KNOWN_ZONES).toSorted();

describe('zonePlacesFor', () => {
  it.each(['en', 'pt'] as const)('names every zone that has a pin in %s', (locale) => {
    expect(Object.keys(zonePlacesFor(locale)).toSorted()).toEqual(curated);
  });

  it('carries only the other language spellings the page names do not already match', () => {
    const pt = zonePlacesFor('pt');

    expect(pt['Europe/Berlin']?.aliases).toEqual(['Berlin', 'Germany']);
    expect(pt['America/Sao_Paulo']?.aliases).toEqual(['Brazil']);
    expect(zonePlacesFor('en')['Europe/Paris']?.aliases).toEqual(['França']);
    expect(zonePlacesFor('en')['America/Argentina/Buenos_Aires']?.aliases).toBeUndefined();
  });
});
