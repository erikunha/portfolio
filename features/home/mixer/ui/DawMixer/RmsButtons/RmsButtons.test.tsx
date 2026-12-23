import { getAllByRole, getByRole, getByText } from '@testing-library/react';
import { act, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { flushMicrotasks, mountClient } from '@/__tests__/helpers/render';
import { dawMixerCopy } from '@/content/daw-mixer';
import { SITE_LOCALE } from '@/content/site-locale';
import { RmsButtons } from './RmsButtons.client';

const CONTROLS = dawMixerCopy[SITE_LOCALE.en].controls;

function renderStatic(props: Parameters<typeof RmsButtons>[0]) {
  const html = renderToStaticMarkup(createElement(RmsButtons, props));
  const container = document.createElement('div');
  container.innerHTML = html;
  return container;
}

describe('RmsButtons: initial render', () => {
  it('renders one button per label', () => {
    const doc = renderStatic({
      buttons: ['R', 'M', 'S'],
      initialActive: [],
      channelName: 'CH 01',
      buttonLabels: CONTROLS.buttons,
    });
    expect(getAllByRole(doc, 'button', { hidden: true }).length).toBe(3);
    expect(doc.querySelectorAll('button')).toHaveLength(3);
  });

  it('aria-label includes channelName prefix for each button', () => {
    const doc = renderStatic({
      buttons: ['R', 'M', 'S'],
      initialActive: [],
      channelName: 'CH 01',
      buttonLabels: CONTROLS.buttons,
    });
    const rBtn = getByText(doc, 'R', { selector: 'button' });
    const mBtn = getByText(doc, 'M', { selector: 'button' });
    const sBtn = getByText(doc, 'S', { selector: 'button' });
    expect(rBtn?.getAttribute('aria-label')).toBe('CH 01 record arm');
    expect(mBtn?.getAttribute('aria-label')).toBe('CH 01 mute');
    expect(sBtn?.getAttribute('aria-label')).toBe('CH 01 solo');
  });

  it('active buttons have aria-pressed="true"', () => {
    const doc = renderStatic({
      buttons: ['R', 'M', 'S'],
      initialActive: ['M'],
      channelName: 'CH 01',
      buttonLabels: CONTROLS.buttons,
    });
    const mBtn = getByRole(doc, 'button', { name: `CH 01 ${CONTROLS.buttons.M}` });
    expect(mBtn?.getAttribute('aria-pressed')).toBe('true');
  });

  it('inactive buttons have aria-pressed="false"', () => {
    const doc = renderStatic({
      buttons: ['R', 'M', 'S'],
      initialActive: [],
      channelName: 'CH 01',
      buttonLabels: CONTROLS.buttons,
    });
    const buttons = getAllByRole(doc, 'button', { hidden: true });
    for (const b of buttons) {
      expect(b.getAttribute('aria-pressed')).toBe('false');
    }
  });
});

describe('RmsButtons: toggle interaction', () => {
  let unmount: (() => void) | undefined;
  afterEach(() => {
    unmount?.();
    unmount = undefined;
  });

  it('clicking an inactive button sets aria-pressed to true', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(RmsButtons, {
        buttons: ['R', 'M', 'S'],
        initialActive: [],
        channelName: 'CH 01',
        buttonLabels: CONTROLS.buttons,
      }),
    );
    unmount = u;
    const rBtn = getByRole(container, 'button', { name: `CH 01 ${CONTROLS.buttons.R}` });
    await act(async () => {
      rBtn.click();
    });
    await flushMicrotasks();
    expect(rBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('clicking an active button sets aria-pressed to false', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(RmsButtons, {
        buttons: ['R', 'M', 'S'],
        initialActive: ['S'],
        channelName: 'CH 01',
        buttonLabels: CONTROLS.buttons,
      }),
    );
    unmount = u;
    const sBtn = getByRole(container, 'button', { name: `CH 01 ${CONTROLS.buttons.S}` });
    await act(async () => {
      sBtn.click();
    });
    await flushMicrotasks();
    expect(sBtn.getAttribute('aria-pressed')).toBe('false');
  });

  it('toggling one button does not affect others', async () => {
    const { container, unmount: u } = await mountClient(
      createElement(RmsButtons, {
        buttons: ['R', 'M', 'S'],
        initialActive: ['M'],
        channelName: 'CH 01',
        buttonLabels: CONTROLS.buttons,
      }),
    );
    unmount = u;
    const rBtn = getByRole(container, 'button', { name: `CH 01 ${CONTROLS.buttons.R}` });
    const mBtn = getByRole(container, 'button', { name: `CH 01 ${CONTROLS.buttons.M}` });
    await act(async () => {
      rBtn.click();
    });
    await flushMicrotasks();
    expect(mBtn.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('RmsButtons: target size', () => {
  it('every button carries the rms-btn class that sets the 28px and 44px floors', () => {
    const doc = renderStatic({
      buttons: ['R', 'M', 'S'],
      initialActive: [],
      channelName: 'CH 01',
      buttonLabels: CONTROLS.buttons,
    });
    const buttons = Array.from(doc.querySelectorAll('button'));
    expect(buttons.every((button) => button.classList.contains('rms-btn'))).toBe(true);
  });
});
