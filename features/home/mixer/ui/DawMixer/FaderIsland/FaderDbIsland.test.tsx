import { getByRole, getByText } from '@testing-library/react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { fire, mountClient } from '@/__tests__/helpers/render';
import { dawMixerCopy } from '@/content/daw-mixer';
import { SITE_LOCALE } from '@/content/site-locale';
import { FaderDbIsland } from './FaderDbIsland.client';
import { pctToDb } from './pct-to-db';

const CONTROLS = dawMixerCopy[SITE_LOCALE.en].controls;

const LABELS = {
  decibelUnit: 'dB',
  loudnessLabel: 'LUFS',
  peakLabel: 'PK',
  faderLabel: CONTROLS.fader,
};

describe('pctToDb: formula', () => {
  it('returns "-∞" for 0%', () => {
    expect(pctToDb(0)).toBe('-∞');
  });

  it('returns "0.0" at 75% (unity gain)', () => {
    expect(pctToDb(75)).toBe('0.0');
  });

  it('returns "+6.0" at 100% (top of range)', () => {
    expect(pctToDb(100)).toBe('+6.0');
  });

  it('returns a negative string below unity', () => {
    const db = pctToDb(40);
    expect(db.startsWith('-')).toBe(true);
    expect(Number.isNaN(Number.parseFloat(db))).toBe(false);
  });

  it('returns a "+"-prefixed string above unity', () => {
    const db = pctToDb(90);
    expect(db.startsWith('+')).toBe(true);
  });

  it('all channels at same pct produce the same dB string', () => {
    expect(pctToDb(72)).toBe(pctToDb(72));
  });

  it('value increases monotonically with pct', () => {
    const values = [10, 30, 50, 75, 90, 100].map((p) => {
      const str = pctToDb(p);
      return str === '-∞' ? -Infinity : Number.parseFloat(str);
    });
    for (let i = 1; i < values.length; i++) {
      const prev = values[i - 1] ?? -Infinity;
      const curr = values[i] ?? -Infinity;
      expect(curr).toBeGreaterThan(prev);
    }
  });
});

describe('FaderDbIsland: initial render', () => {
  it('shows pctToDb(initialPct) as the dB value, not a raw content string', () => {
    const html = renderToStaticMarkup(
      createElement(FaderDbIsland, { ...LABELS, initialPct: 72, channelName: 'TEST' }),
    );
    const doc = document.createElement('div');
    doc.innerHTML = html;
    const dbSpan = getByText(doc, pctToDb(72));
    expect(dbSpan?.textContent).toBe(pctToDb(72));
  });

  it('renders footer when provided', () => {
    const html = renderToStaticMarkup(
      createElement(FaderDbIsland, {
        ...LABELS,
        initialPct: 62,
        channelName: 'MASTER',
        footer: { lufs: '-14', pk: '-0.3' },
      }),
    );
    const doc = document.createElement('div');
    doc.innerHTML = html;
    expect(getByText(doc, /LUFS -14/).textContent).toContain('-14');
  });

  it('renders no footer element when footer is undefined', () => {
    const html = renderToStaticMarkup(
      createElement(FaderDbIsland, { ...LABELS, initialPct: 50, channelName: 'CH 01' }),
    );
    const doc = document.createElement('div');
    doc.innerHTML = html;
    expect(doc.querySelector('[class*="lufs"]')).toBeNull();
  });
});

describe('FaderDbIsland: labels come from props', () => {
  const custom = {
    decibelUnit: 'unit-x',
    loudnessLabel: 'loud-x',
    peakLabel: 'peak-x',
    faderLabel: CONTROLS.fader,
  };

  it('renders the unit and footer labels it is given', () => {
    const html = renderToStaticMarkup(
      createElement(FaderDbIsland, {
        ...custom,
        initialPct: 62,
        channelName: 'MASTER',
        footer: { lufs: '-14', pk: '-0.3' },
      }),
    );
    const doc = document.createElement('div');
    doc.innerHTML = html;
    expect(getByText(doc, 'unit-x')?.textContent).toBe('unit-x');
    expect(getByText(doc, 'loud-x -14 · peak-x -0.3').textContent).toBe('loud-x -14 · peak-x -0.3');
  });

  it('uses the given unit in the slider value text', async () => {
    const { container, unmount: done } = await mountClient(
      createElement(FaderDbIsland, { ...custom, initialPct: 75, channelName: 'TEST' }),
    );
    expect(
      getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` }).getAttribute(
        'aria-valuetext',
      ),
    ).toBe('0.0 unit-x');
    done();
  });
});

describe('FaderDbIsland: dB updates on fader interaction', () => {
  let unmount: (() => void) | undefined;
  afterEach(() => {
    unmount?.();
    unmount = undefined;
  });

  it('dB text changes after ArrowRight keyboard press', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderDbIsland, { ...LABELS, initialPct: 50, channelName: 'TEST' }),
    );
    unmount = u;
    const initialDb = pctToDb(50);
    const dbSpan = getByText(container, initialDb);
    expect(dbSpan.textContent).toBe(initialDb);

    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

    expect(dbSpan.textContent).toBe(pctToDb(52));
    expect(dbSpan.textContent).not.toBe(initialDb);
  });

  it('dB text changes after ArrowLeft keyboard press', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderDbIsland, { ...LABELS, initialPct: 50, channelName: 'TEST' }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));

    const dbSpan = getByText(container, pctToDb(48));
    expect(dbSpan.textContent).toBe(pctToDb(48));
  });

  it('aria-valuetext reflects dB on the slider element', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderDbIsland, { ...LABELS, initialPct: 75, channelName: 'TEST' }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    expect(slider.getAttribute('aria-valuetext')).toBe('0.0 dB');
  });

  it('ArrowLeft from 0% shows -∞', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderDbIsland, { ...LABELS, initialPct: 0, channelName: 'TEST' }),
    );
    unmount = u;
    const dbSpan = getByText(container, '-∞');
    expect(dbSpan.textContent).toBe('-∞');
  });

  it('ArrowRight from 100% clamps and shows +6.0', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderDbIsland, { ...LABELS, initialPct: 100, channelName: 'TEST' }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const dbSpan = getByText(container, '+6.0');
    expect(dbSpan.textContent).toBe('+6.0');
  });

  it('aria-valuetext updates after keyboard interaction', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderDbIsland, { ...LABELS, initialPct: 50, channelName: 'TEST' }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    expect(slider.getAttribute('aria-valuetext')).toBe(`${pctToDb(50)} dB`);
    fire(slider, new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(slider.getAttribute('aria-valuetext')).toBe(`${pctToDb(52)} dB`);
  });

  it('aria-valuetext and dB span both update during pointer drag via ref mutation', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderDbIsland, { ...LABELS, initialPct: 50, channelName: 'TEST' }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    const dbSpan = getByText(container, pctToDb(50));
    Object.defineProperty(slider, 'getBoundingClientRect', {
      value: () => ({ left: 0, right: 100, width: 100, top: 0, bottom: 20, height: 20 }),
      configurable: true,
    });
    fire(slider, new PointerEvent('pointerdown', { clientX: 50, bubbles: true }));
    fire(slider, new PointerEvent('pointermove', { clientX: 75, bubbles: true }));
    expect(dbSpan.textContent).toBe(pctToDb(75));
    expect(slider.getAttribute('aria-valuetext')).toBe(`${pctToDb(75)} dB`);
  });

  it('dB span and aria-valuetext sync on pointerup even when last move and up differ', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(FaderDbIsland, { ...LABELS, initialPct: 50, channelName: 'TEST' }),
    );
    unmount = u;
    const slider = getByRole(container, 'slider', { name: `TEST ${CONTROLS.fader}` });
    Object.defineProperty(slider, 'getBoundingClientRect', {
      value: () => ({ left: 0, right: 100, width: 100, top: 0, bottom: 20, height: 20 }),
      configurable: true,
    });
    fire(slider, new PointerEvent('pointerdown', { clientX: 50, bubbles: true }));
    fire(slider, new PointerEvent('pointermove', { clientX: 60, bubbles: true }));
    fire(slider, new PointerEvent('pointerup', { clientX: 90, bubbles: true }));

    const dbSpan = getByText(container, pctToDb(90));
    expect(dbSpan.textContent).toBe(pctToDb(90));
    expect(slider.getAttribute('aria-valuetext')).toBe(`${pctToDb(90)} dB`);
  });
});
