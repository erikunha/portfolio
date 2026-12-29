import type { CityPull } from '@/features/home/github/model/city-snapshot';

const CATEGORIES: readonly CityPull['category'][] = [
  'feature',
  'fix',
  'pipeline',
  'upkeep',
  'docs',
];

const BASE_SIZE = 100;
const COMMITS = 3;
const FILES = 4;

export const pulls = (merged: number, open = 0): CityPull[] =>
  Array.from({ length: merged + open }, (_, index) => ({
    repo: 'portfolio',
    number: index + 1,
    size: BASE_SIZE + index,
    files: FILES,
    commits: COMMITS,
    day: '2026-05-19',
    category: CATEGORIES[index % CATEGORIES.length] ?? 'fix',
    title: `Pull request ${index + 1}`,
    open: index >= merged,
  }));
