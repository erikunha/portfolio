import { getByRole } from '@testing-library/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { fire, mountClient } from '@/__tests__/helpers/render';
import { dawMixerCopy } from '@/content/daw-mixer';
import { SITE_LOCALE } from '@/content/site-locale';
import { KnobIsland } from './KnobIsland.client';

const CONTROLS = dawMixerCopy[SITE_LOCALE.en].controls;

function renderStatic(props: Parameters<typeof KnobIsland>[0]) {
  const html = renderToStaticMarkup(createElement(KnobIsland, props));
  const container = document.createElement('div');
  container.innerHTML = html;
  return container;
}

const defaults = {
  initialAngle: -30,
  label: 'GAIN',
  channelName: 'LEAD GTR',
  degreesUnit: CONTROLS.degrees,
};

describe('KnobIsland: ARIA contract', () => {
  it('has role="slider"', () => {
    const doc = renderStatic(defaults);
    expect(getByRole(doc, 'slider', { name: 'LEAD GTR GAIN' })).not.toBeNull();
  });

  it('aria-valuenow equals initialAngle', () => {
    const doc = renderStatic(defaults);
    expect(getByRole(doc, 'slider', { name: 'LEAD GTR GAIN' }).getAttribute('aria-valuenow')).toBe(
      '-30',
    );
  });

  it('aria-valuemin is -150, aria-valuemax is 150', () => {
    const doc = renderStatic(defaults);
    const slider = getByRole(doc, 'slider', { name: 'LEAD GTR GAIN' });
    expect(slider?.getAttribute('aria-valuemin')).toBe('-150');
    expect(slider?.getAttribute('aria-valuemax')).toBe('150');
  });

  it('aria-label includes channel name and label', () => {
    const doc = renderStatic(defaults);
    const label =
      getByRole(doc, 'slider', { name: 'LEAD GTR GAIN' }).getAttribute('aria-label') ?? '';
    expect(label).toContain('LEAD GTR');
    expect(label).toContain('GAIN');
  });
});

describe('KnobIsland: keyboard (clamp + direction)', () => {
  let unmount: (() => void) | undefined;
  afterEach(() => {
    unmount?.();
    unmount = undefined;
  });

  it('ArrowUp increases angle by 5', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(KnobIsland, {
        initialAngle: 0,
        label: 'PAN',
        channelName: 'CH 01',
        degreesUnit: CONTROLS.degrees,
      }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: 'CH 01 PAN' });
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(5);
  });

  it('ArrowDown decreases angle by 5', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(KnobIsland, {
        initialAngle: 0,
        label: 'PAN',
        channelName: 'CH 01',
        degreesUnit: CONTROLS.degrees,
      }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: 'CH 01 PAN' });
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(-5);
  });

  it('clamps at +150 (does not exceed maximum)', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(KnobIsland, {
        initialAngle: 148,
        label: 'GAIN',
        channelName: 'CH 01',
        degreesUnit: CONTROLS.degrees,
      }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: 'CH 01 GAIN' });
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(Number(slider.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(150);
  });

  it('clamps at -150 (does not go below minimum)', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(KnobIsland, {
        initialAngle: -148,
        label: 'GAIN',
        channelName: 'CH 01',
        degreesUnit: CONTROLS.degrees,
      }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: 'CH 01 GAIN' });
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(Number(slider.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(-150);
  });
});

describe('KnobIsland: pointer drag behavior', () => {
  let unmount: (() => void) | undefined;
  afterEach(() => {
    unmount?.();
    unmount = undefined;
  });

  it('pointercancel restores angle to drag-start value', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(KnobIsland, {
        initialAngle: -30,
        label: 'GAIN',
        channelName: 'CH 01',
        degreesUnit: CONTROLS.degrees,
      }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: 'CH 01 GAIN' });

    fire(slider, new PointerEvent('pointerdown', { clientY: 100, bubbles: true }));
    fire(slider, new PointerEvent('pointermove', { clientY: 50, bubbles: true }));
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(45);
    expect(slider.getAttribute('aria-valuetext')).toBe('+45 degrees');

    fire(slider, new PointerEvent('pointercancel', { bubbles: true }));
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(-30);
    expect(slider.getAttribute('aria-valuetext')).toBe('-30 degrees');
  });
});
