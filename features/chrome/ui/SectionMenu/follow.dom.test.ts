import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { follow } = await vi.importActual<typeof import('./follow')>('./follow');

const IDS = ['bio', 'sec-contact'];
const SOURCE = '/menu-view/en';
const link = (name: string) => screen.getByRole('link', { name, hidden: true });
const dialog = () => screen.getByRole('dialog', { hidden: true });
const windows = (mark: string) => IDS.filter((id) => link(`${id} window`).hasAttribute(mark));
const focus = (id: string) =>
  link(`${id} name`).dispatchEvent(new FocusEvent('focusin', { bubbles: true }));

const panelWith = (current: string) => {
  const name = (id: string) =>
    `<a href="#${id}" class="wm-item" data-sec="${id}"${current === id ? ' aria-current="location"' : ''}>${id} name</a>`;
  const shot = (id: string, index: number) =>
    `<a href="#${id}" data-sec="${id}"${index === 0 ? ' data-on' : ''}>${id} window</a>`;
  document.body.innerHTML = `<dialog><nav class="wm-names">${IDS.map(name).join('')}</nav><div class="wm-slot"><div class="wm-view">${IDS.map(shot).join('')}</div></div></dialog>`;
  return dialog();
};

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('follow', () => {
  it('shows the section the reader is on when the menu opens', async () => {
    await follow(panelWith('sec-contact'), SOURCE);
    expect(windows('data-on')).toEqual(['sec-contact']);
  });

  it('moves the window to the name that takes focus and keeps the last one beneath', async () => {
    await follow(panelWith('bio'), SOURCE);
    focus('sec-contact');
    expect(windows('data-on')).toEqual(['sec-contact']);
    expect(windows('data-was')).toEqual(['bio']);
  });

  it('returns to the current section on the way out, unless a section was chosen', async () => {
    const followed = await follow(panelWith('bio'), SOURCE);
    focus('sec-contact');
    followed.leave();
    expect(windows('data-on')).toEqual(['bio']);
    link('sec-contact name').click();
    followed.leave();
    expect(windows('data-on')).toEqual(['sec-contact']);
  });

  it('stops listening once the menu closes', async () => {
    (await follow(panelWith('bio'), SOURCE)).stop();
    focus('sec-contact');
    expect(windows('data-on')).toEqual(['bio']);
  });
});

describe('the window of a first open', () => {
  const frame = () => {
    document.body.innerHTML = '<dialog><div class="wm-slot"></div></dialog>';
    return dialog();
  };

  it('is read once and placed in its slot', async () => {
    const panel = frame();
    const fetched = vi.fn(async () => new Response('<a href="#a">shot</a>'));
    vi.stubGlobal('fetch', fetched);
    await follow(panel, SOURCE);
    await follow(panel, SOURCE);
    expect(fetched).toHaveBeenCalledOnce();
    expect(link('shot').parentElement?.className).toBe('wm-slot');
  });

  it('stays empty when it cannot be read', async () => {
    const panel = frame();
    vi.stubGlobal('fetch', async () => new Response(null, { status: 500 }));
    await follow(panel, SOURCE);
    expect(screen.queryByRole('link', { hidden: true })).toBeNull();
  });
});
