import { expect, it } from 'vitest';
import type { Flown } from '@/features/home/github/engine/city';
import { layout } from '@/features/home/github/engine/layout';
import { spreadOf } from '@/features/home/github/engine/nav/places';
import { pulls } from '@/tests/support/city-pulls';
import { tagsOf } from './tags';

const months = (entries: [string, string][]) => {
  const city = layout(
    pulls(entries.length).map((pull, index) => {
      const [repo, day] = entries[index] as [string, string];
      return { ...pull, repo, day };
    }),
    false,
  );
  const tags = tagsOf({ city } as Flown, { locale: 'en', press: () => undefined });
  return tags.filter((tag) => tag.level === 'month');
};

it('distinguishes repositories with the same basename and PR number across months', () => {
  const city = layout(
    pulls(3).map((pull, index) => ({
      ...pull,
      repo: ['app', 'team/app', 'team/docs'][index] as string,
      day: ['2026-10-01', '2026-11-01', '2026-12-01'][index] as string,
      number: 1,
    })),
    false,
  );
  const tags = tagsOf({ city } as Flown, { locale: 'en', press: () => undefined });
  expect(tags.map(({ element }) => element.title).sort()).toEqual([
    'app · Oct: 1 pull request',
    'app: 1 pull request',
    'docs · Dec: 1 pull request',
    'docs: 1 pull request',
    'team/app · Nov: 1 pull request',
    'team/app: 1 pull request',
  ]);
  const owned = tags.filter(({ element }) => element.title.startsWith('team/app'));
  expect(owned.map(({ element }) => element.textContent).sort()).toEqual([
    'team/app · Nov1',
    'team/app1',
  ]);
  for (const { element } of owned) expect(element).toHaveAccessibleName(element.title);
});

it('names, frames and lights only the main repository even when another leads that month', () => {
  const tags = months([
    ['team/app', '2026-11-01'],
    ['team/alpha', '2026-11-02'],
    ['team/zoo', '2026-11-03'],
    ['team/app', '2026-11-04'],
    ['team/alpha', '2026-11-05'],
    ['team/alpha', '2026-11-06'],
    ['team/app', '2026-10-01'],
    ['team/app', '2026-12-01'],
  ]);
  const november = tags.find(({ element }) => element.textContent?.includes('Nov'));
  expect(november?.element).toHaveTextContent('app · Nov2');
  expect(november?.element).toHaveAccessibleName('app · Nov: 2 pull requests');
  expect(november?.element.title).toBe('app · Nov: 2 pull requests');
  expect(november?.buildings.map(({ pull }) => pull.number)).toEqual([4, 1]);
  expect(november?.light).toEqual([4, 6]);
});

it('uses the busiest active repository when the main one has no merges that month', () => {
  const tags = months([
    ['team/app', '2026-10-01'],
    ['team/app', '2026-10-02'],
    ['team/app', '2026-10-03'],
    ['team/docs', '2026-11-01'],
    ['team/zoo', '2026-11-02'],
    ['team/zoo', '2026-11-03'],
  ]);
  const november = tags.find(({ element }) => element.textContent?.includes('Nov'));
  expect(november?.element).toHaveAccessibleName('zoo · Nov: 2 pull requests');
  expect(november?.buildings.map(({ pull }) => pull.number)).toEqual([6, 5]);
  expect(november?.light).toEqual([4, 6]);
  const { x, z } = spreadOf(november?.buildings ?? []);
  expect(november?.spots[0]).toEqual([x, expect.any(Number), z]);
});

it('keeps the short month labels when the city has only one repository', () => {
  const tags = months([
    ['team/app', '2026-10-01'],
    ['team/app', '2026-11-01'],
  ]);
  expect(tags.map(({ element }) => element.title).sort()).toEqual([
    'Nov: 1 pull request',
    'Oct: 1 pull request',
  ]);
});
