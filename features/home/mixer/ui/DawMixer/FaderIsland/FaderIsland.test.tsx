import { getByRole } from '@testing-library/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { fire, mountClient } from '@/__tests__/helpers/render';
import { dawMixerCopy } from '@/content/daw-mixer';
import { SITE_LOCALE } from '@/content/site-locale';
import { FaderIsland } from './FaderIsland.client';

const CONTROLS = dawMixerCopy[SITE_LOCALE.en].controls;

function renderStatic(props: Parameters<typeof FaderIsland>[0]) {
  const html = renderToStaticMarkup(createElement(FaderIsland, props));
  const container = document.createElement('div');
  container.innerHTML = html;
  return container;
}

const defaults = { initialPct: 72, channelName: 'RHYTHM GTR', label: CONTROLS.fader };

describe('FaderIsland: ARIA contract', () => {
  it('has role="slider"', () => {
    const doc = renderStatic(defaults);
    expect(getByRole(doc, 'slider', { name: `RHYTHM GTR ${CONTROLS.fader}` })).not.toBeNull();
  });

  it('aria-valuenow equals initialPct', () => {
    const doc = renderStatic(defaults);
    expect(
      getByRole(doc, 'slider', { name: `RHYTHM GTR ${CONTROLS.fader}` }).getAttribute(
        'aria-valuenow',
      ),
    ).toBe('72');
  });

  it('aria-valuemin is 0 and aria-valuemax is 100', () => {
    const doc = renderStatic(defaults);
    const slider = getByRole(doc, 'slider', { name: `RHYTHM GTR ${CONTROLS.fader}` });
    expect(slider?.getAttribute('aria-valuemin')).toBe('0');
    expect(slider?.getAttribute('aria-valuemax')).toBe('100');
  });

  it('aria-label includes channel name and "fader"', () => {
    const doc = renderStatic(defaults);
    const label =
      getByRole(doc, 'slider', { name: `RHYTHM GTR ${CONTROLS.fader}` }).getAttribute(
        'aria-label',
      ) ?? '';
    expect(label).toContain('RHYTHM GTR');
    expect(label.toLowerCase()).toContain('fader');
  });

  it('is focusable (tabIndex 0)', () => {
    const doc = renderStatic(defaults);
    expect(
      getByRole(doc, 'slider', { name: `RHYTHM GTR ${CONTROLS.fader}` }).getAttribute('tabindex'),
    ).toBe('0');
  });

  it('thumb is aria-hidden (visual only)', () => {
    const doc = renderStatic(defaults);
    const thumb = doc.querySelector('[class*="faderThumb"]');
    expect(thumb?.getAttribute('aria-hidden')).toBe('true');
  });

  it('aria-valuetext shows initialPct as percentage', () => {
    const doc = renderStatic(defaults);
    expect(
      getByRole(doc, 'slider', { name: `RHYTHM GTR ${CONTROLS.fader}` }).getAttribute(
        'aria-valuetext',
      ),
    ).toBe('72%');
  });
});

describe('FaderIsland: keyboard', () => {
  let unmount: (() => void) | undefined;
  afterEach(() => {
    unmount?.();
    unmount = undefined;
  });

  it('ArrowRight increases position by 2', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderIsland, { initialPct: 50, channelName: 'TEST', label: CONTROLS.fader }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(52);
  });

  it('ArrowLeft decreases position by 2', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderIsland, { initialPct: 50, channelName: 'TEST', label: CONTROLS.fader }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(48);
  });

  it('clamps to 0 at minimum', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderIsland, { initialPct: 1, channelName: 'TEST', label: CONTROLS.fader }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(Number(slider.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(0);
  });

  it('clamps to 100 at maximum', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderIsland, { initialPct: 99, channelName: 'TEST', label: CONTROLS.fader }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(Number(slider.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(100);
  });
});

describe('FaderIsland: pointer drag behavior', () => {
  let unmount: (() => void) | undefined;
  afterEach(() => {
    unmount?.();
    unmount = undefined;
  });

  it('pointermove without pointerdown does not change position', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderIsland, { initialPct: 50, channelName: 'TEST', label: CONTROLS.fader }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    fire(slider, new PointerEvent('pointermove', { clientX: 300, bubbles: true }));
    expect(slider.getAttribute('aria-valuenow')).toBe('50');
  });

  it('aria-valuenow is always a valid integer after pointer events', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderIsland, { initialPct: 50, channelName: 'TEST', label: CONTROLS.fader }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    fire(slider, new PointerEvent('pointerdown', { clientX: 100, bubbles: true }));
    fire(slider, new PointerEvent('pointermove', { clientX: 200, bubbles: true }));
    fire(slider, new PointerEvent('pointerup', { clientX: 200, bubbles: true }));
    const val = Number(slider.getAttribute('aria-valuenow'));
    expect(Number.isNaN(val)).toBe(false);
    expect(val).toBeGreaterThanOrEqual(0);
    expect(val).toBeLessThanOrEqual(100);
  });

  it('pointercancel restores position to drag-start value', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderIsland, { initialPct: 50, channelName: 'TEST', label: CONTROLS.fader }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });

    Object.defineProperty(slider, 'getBoundingClientRect', {
      value: () => ({ left: 0, right: 100, width: 100, top: 0, bottom: 20, height: 20 }),
      configurable: true,
    });

    fire(slider, new PointerEvent('pointerdown', { clientX: 50, bubbles: true }));
    fire(slider, new PointerEvent('pointermove', { clientX: 80, bubbles: true }));
    expect(slider.getAttribute('aria-valuenow')).toBe('80');

    fire(slider, new PointerEvent('pointercancel', { bubbles: true }));
    expect(slider.getAttribute('aria-valuenow')).toBe('50');
  });
});
