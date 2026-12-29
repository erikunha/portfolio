import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Flown } from '@/features/home/github/engine/city';
import { type Tag, tagsOf } from './tags';

const building = (number: number, repo: string, day: string) => ({
  pull: { repo, number, day },
  x: number * 10,
  z: number * 10,
  floors: number,
});

const built = [
  building(1, 'owner/portfolio', '2026-05-02'),
  building(2, 'owner/portfolio', '2026-06-03'),
  building(3, 'owner/solo', '2026-06-04'),
];

const scene = () =>
  ({ city: { done: built, merged: built.map((one) => one.pull) } }) as unknown as Flown;

describe('names over the city', () => {
  it('names each repository and month with its count in the page language', () => {
    const tags = tagsOf(scene(), { locale: 'pt', unit: 'pull requests', press: () => undefined });
    expect(tags.map((tag) => tag.element.getAttribute('aria-label')).sort()).toEqual([
      'jun: 2 pull requests',
      'mai: 1 pull requests',
      'portfolio: 2 pull requests',
      'solo: 1 pull requests',
    ]);
    expect(tags.map((tag) => tag.rank)).toEqual(['first', 'month', 'month', 'quiet']);
  });

  it('is a real button that reports which name was pressed', async () => {
    const pressed: Tag[] = [];
    const [first] = tagsOf(scene(), {
      locale: 'pt',
      unit: 'pull requests',
      press: (tag) => pressed.push(tag),
    });
    expect(first?.element.getAttribute('type')).toBe('button');
    expect(first?.element.getAttribute('aria-pressed')).toBe('false');
    document.body.append(first?.element as HTMLElement);
    await userEvent.click(first?.element as HTMLElement);
    document.body.replaceChildren();
    expect(pressed).toEqual([first]);
  });

  it('looks for a place in its first order again once it is told to', () => {
    const [first] = tagsOf(scene(), { locale: 'en', unit: 'pull requests', press: vi.fn() });
    const opening = [...(first as Tag).spots];
    expect(opening.length).toBeGreaterThan(1);
    first?.spots.reverse();
    first?.reseat();
    expect(first?.spots).toEqual(opening);
  });
});
