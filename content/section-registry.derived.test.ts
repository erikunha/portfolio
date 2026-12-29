import { describe, expect, it } from 'vitest';
import {
  SECTION_ICONS,
  SECTION_ID,
  SECTION_NAV,
  SECTION_REGISTRY,
  SECTIONS,
} from './section-registry';

const PAGE_ORDER = [
  ['home', 'bio', 1, 'home'],
  ['shell', 'sec-shell', 2, 'shell'],
  ['about', 'sec-readme', 3, 'home'],
  ['contact', 'sec-contact', 4, 'menu'],
  ['measured', 'sec-live-metrics', 5, 'shell'],
  ['projects', 'sec-projects', 6, 'work'],
  ['github', 'sec-github', 7, 'work'],
  ['career', 'sec-git-log', 8, 'work'],
  ['guitar', 'sec-guitar', 9, 'menu'],
  ['opinions', 'sec-hottest-takes', 10, 'menu'],
] as const;

describe('section registry derived from one table', () => {
  it('lists the sections in page order with their ids and keys', () => {
    expect(SECTION_REGISTRY.map(({ id, order }) => [id, order])).toEqual(
      PAGE_ORDER.map(([, id, order]) => [id, order]),
    );
    expect(Object.entries(SECTION_ID)).toEqual(PAGE_ORDER.map(([key, id]) => [key, id]));
    expect(SECTION_NAV.map(({ id }) => id)).toEqual(PAGE_ORDER.map(([, id]) => id));
  });

  it('derives order from the position in the table', () => {
    expect(Object.keys(SECTIONS)).toEqual(PAGE_ORDER.map(([key]) => key));
    expect(SECTION_REGISTRY.map(({ order }) => order)).toEqual(
      Object.keys(SECTIONS).map((_, index) => index + 1),
    );
    expect(SECTION_REGISTRY.map(({ id }) => id)).toEqual(
      Object.values(SECTIONS).map(({ id }) => id),
    );
  });

  it('names the dock control of every section', () => {
    expect(SECTION_REGISTRY.map(({ dock }) => dock)).toEqual(
      PAGE_ORDER.map(([, , , dock]) => dock),
    );
  });

  it('derives the icon map from the table', () => {
    expect(Object.keys(SECTION_ICONS)).toEqual(Object.keys(SECTIONS));
    for (const [key, entry] of Object.entries(SECTIONS)) {
      expect(SECTION_ICONS[key as keyof typeof SECTION_ICONS]).toBe(entry.icon);
    }
  });
});
