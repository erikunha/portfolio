import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { fill, follow } = await vi.importActual<typeof import('./follow')>('./follow');

const IDS = ['bio', 'sec-contact'];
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
  document.body.innerHTML = `<dialog><nav class="wm-names">${IDS.map(name).join('')}</nav><div class="wm-view">${IDS.map(shot).join('')}</div></dialog>`;
  return dialog();
};

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('follow', () => {
  it('shows the section the reader is on when the menu opens', () => {
    const panel = panelWith('sec-contact');
    follow(panel);
    expect(windows('data-on')).toEqual(['sec-contact']);
    expect(panel.hasAttribute('data-here')).toBe(true);
  });

  it('moves the window to the name that takes focus and keeps the last one beneath', () => {
    const panel = panelWith('bio');
    follow(panel);
    focus('sec-contact');
    expect(windows('data-on')).toEqual(['sec-contact']);
    expect(windows('data-was')).toEqual(['bio']);
    expect(panel.hasAttribute('data-here')).toBe(false);
  });

  it('returns to the current section on the way out, unless a section was chosen', () => {
    const followed = follow(panelWith('bio'));
    focus('sec-contact');
    followed.leave();
    expect(windows('data-on')).toEqual(['bio']);
    link('sec-contact name').click();
    followed.leave();
    expect(windows('data-on')).toEqual(['sec-contact']);
  });

  it('stops listening once the menu closes', () => {
    follow(panelWith('bio')).stop();
    focus('sec-contact');
    expect(windows('data-on')).toEqual(['bio']);
  });
});

describe('fill', () => {
  const frame = () => {
    document.body.innerHTML = '<dialog><div class="wm-view"></div><p class="wm-line"></p></dialog>';
    return dialog();
  };

  it('asks for the window once and puts each part in its place', async () => {
    const panel = frame();
    const fetched = vi.fn(
      async () =>
        new Response('<div class="wm-view"><a href="#a">shot</a></div><p class="wm-line">line</p>'),
    );
    vi.stubGlobal('fetch', fetched);
    await fill(panel, '/menu-view/en');
    await fill(panel, '/menu-view/en');
    expect(fetched).toHaveBeenCalledOnce();
    expect(link('shot').parentElement?.className).toBe('wm-view');
    expect(screen.getByText('line').className).toBe('wm-line');
  });

  it('leaves the frame empty when the window cannot be read', async () => {
    const panel = frame();
    vi.stubGlobal('fetch', async () => new Response(null, { status: 500 }));
    await fill(panel, '/menu-view/en');
    expect(screen.queryByRole('link', { hidden: true })).toBeNull();
  });
});
