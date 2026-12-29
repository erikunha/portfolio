import { expect, it } from 'vitest';
import { camera } from '@/features/home/github/engine/camera';
import type { Flown } from '@/features/home/github/engine/city';
import type { Box } from './boxes';
import { placeTags, type Tag } from './tags';

it('puts a month back in its opening position when a control stops covering it', () => {
  const element = document.createElement('button');
  Object.defineProperties(element, { offsetWidth: { value: 24 }, offsetHeight: { value: 20 } });
  const spots: Tag['spots'] = [
    [0, 40, 0],
    [0, -20, 0],
  ];
  const tag: Tag = {
    element,
    level: 'month',
    rank: 'month',
    buildings: [],
    spots: [...spots],
    reseat: () => {
      tag.spots = [...spots];
    },
  };
  const lens = { focal: 1000, distance: 1000, targetY: 0, centreX: 100, centreY: 100 };
  const view = { width: 200, height: 200, lens };
  const scene = { view } as unknown as Flown;
  const position = (taken: Box[]) =>
    placeTags([tag], scene, camera(), {
      taken,
      card: [],
      kept: [],
      field: { top: 0, bottom: 200 },
      most: 1,
      months: 1,
      roam: true,
      stay: true,
    })[0]?.box.top;

  expect(position([])).toBe(40);
  expect(position([{ left: 80, right: 120, top: 40, bottom: 60 }])).toBe(100);
  expect(position([])).toBe(40);
});
