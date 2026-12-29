import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { camera, lens } from '@/features/home/github/engine/camera';
import type { Flown } from '@/features/home/github/engine/city';
import { placeTags, tagsOf } from './tags';

it('keeps repository and month buttons hidden until the first frame places them', async () => {
  const done = ['2026-05-02', '2026-06-03'].map((day, number) => ({
    pull: { repo: 'owner/portfolio', day, number },
    x: number * 100,
    z: 0,
    floors: 1,
  }));
  const scene = {
    city: { done, merged: done.map((one) => one.pull) },
    view: { width: 800, height: 500, lens: lens(800, 500, false) },
  } as unknown as Flown;
  const press = vi.fn();
  const tags = tagsOf(scene, { locale: 'pt', press });
  const layer = document.createElement('div');
  for (const { element } of tags) {
    Object.defineProperties(element, { offsetWidth: { value: 96 }, offsetHeight: { value: 44 } });
    layer.append(element);
  }
  document.body.append(layer);
  try {
    expect(tags).toHaveLength(3);
    for (const { element } of tags) {
      expect(element).toHaveRole('button');
      expect(element).toHaveAttribute('data-off');
    }
    const paint = () =>
      placeTags(tags, scene, camera(), {
        taken: [],
        kept: [],
        card: [],
        field: { top: 0, bottom: 500 },
        most: 3,
        months: 2,
        roam: true,
        stay: true,
      });
    for (const phase of ['initial frame', 'repaint']) {
      const frame = paint();
      expect(frame, phase).toHaveLength(3);
      for (const { tag, box } of frame) {
        expect(tag.element.hasAttribute('data-off')).toBe(false);
        expect(tag.element.style.transform).toBe(`translate(${box.left}px, ${box.top}px)`);
      }
    }
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard('{Enter}');
    expect(press).toHaveBeenCalledWith(tags[0]);
  } finally {
    layer.remove();
  }
});
