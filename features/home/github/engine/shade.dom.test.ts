import { afterEach, describe, expect, it, vi } from 'vitest';
import { shadesOf } from './shade';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('city shade', () => {
  it('gives the text boxes in picture coordinates and nothing for a part out of sight', () => {
    const scope = document.createElement('div');
    scope.className = 'github-city';
    const canvas = document.createElement('canvas');
    const copy = document.createElement('div');
    copy.dataset['cityCopy'] = '';
    const months = document.createElement('ol');
    months.className = 'github-city-months';
    scope.append(canvas, copy, months);
    document.body.append(scope);
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 800, 600));
    vi.spyOn(copy, 'getBoundingClientRect').mockReturnValue(new DOMRect(60, 400, 500, 200));
    vi.spyOn(months, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1, 1));

    expect(shadesOf(canvas)).toEqual([60, 300, 560, 500, 0, 0, 0, 0]);
  });
});
