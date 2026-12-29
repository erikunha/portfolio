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
  it('names each repository and its monthly merges in the page language', () => {
    const tags = tagsOf(scene(), { locale: 'pt', press: () => undefined });
    expect(tags.map((tag) => tag.element.getAttribute('aria-label')).sort()).toEqual([
      'portfolio · jun: 1 pull request integrado',
      'portfolio · mai: 1 pull request integrado',
      'portfolio: 2 pull requests integrados',
      'solo: 1 pull request integrado',
    ]);
    expect(tagsOf(scene(), { locale: 'en', press: vi.fn() }).at(-1)?.element.title).toBe(
      'solo: 1 pull request',
    );
    expect(tags.map((tag) => tag.rank)).toEqual(['first', 'month', 'month', 'quiet']);
  });

  it('is a real button that reports which name was pressed', async () => {
    const pressed: Tag[] = [];
    const [first] = tagsOf(scene(), {
      locale: 'pt',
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
    const [first] = tagsOf(scene(), { locale: 'en', press: vi.fn() });
    const opening = [...(first as Tag).spots];
    expect(opening.length).toBeGreaterThan(1);
    first?.spots.reverse();
    first?.reseat();
    expect(first?.spots).toEqual(opening);
  });
});
