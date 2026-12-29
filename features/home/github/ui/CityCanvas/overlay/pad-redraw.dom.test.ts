import { screen } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { githubCityCanvas } from '@/content/github-city-canvas';
import { lens } from '@/features/home/github/engine/camera';
import { layout } from '@/features/home/github/engine/layout';
import { pulls } from '@/tests/support/city-pulls';
import { overlay } from './overlay';

it('repaints a still picture with the current pad footprint on opening, closing and Escape', async () => {
  const section = document.createElement('div');
  section.className = 'github-city';
  const host = section.appendChild(document.createElement('div'));
  const surface = section.appendChild(document.createElement('div'));
  const canvas = surface.appendChild(document.createElement('canvas'));
  document.body.append(section);
  const controller = new AbortController();
  const layer = overlay({ host, surface, locale: 'pt', still: () => true });
  const draws: boolean[] = [];
  const words = githubCityCanvas.pt;
  const toggle = () => screen.getByRole('button', { name: words.pad });
  try {
    layer.drive({
      canvas,
      city: layout(pulls(10), false),
      play: { clock: 0, held: 0, previous: 0, step: -1, on: false, seen: true, begun: true },
      view: {
        width: 800,
        height: 350,
        narrow: false,
        ratio: 1,
        shade: [],
        lens: lens(800, 350, false),
      },
      signal: controller.signal,
      repaint: () => draws.push(Boolean(screen.queryByRole('button', { name: words.turnLeft }))),
    });
    await userEvent.keyboard('{Escape}');
    draws.length = 0;
    await userEvent.click(toggle());
    await userEvent.click(toggle());
    await userEvent.click(toggle());
    await userEvent.keyboard('{Escape}');
    expect(draws).toEqual([true, false, true, false]);
    expect(document.activeElement).toBe(toggle());
  } finally {
    controller.abort();
    layer.destroy();
    section.remove();
  }
});
