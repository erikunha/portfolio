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

  it('ends the zoom still running when the motion toggle is pressed', async () => {
    const panel = panelWith('bio');
    panel.insertAdjacentHTML(
      'beforeend',
      '<button type="button" data-motion-toggle>motion</button>',
    );
    const finish = vi.fn();
    const view = panel.children[1]?.firstElementChild as HTMLElement;
    view.getAnimations = () => [{ finish } as unknown as Animation];
    await follow(panel, SOURCE);

    (panel.lastElementChild as HTMLElement).click();

    expect(finish).toHaveBeenCalledOnce();
  });

  it('hides a picture that does not load, so only the name is left', async () => {
    const panel = panelWith('bio');
    const shot = panel.children[1]?.firstElementChild?.firstElementChild as HTMLElement;
    const image = shot.appendChild(document.createElement('img'));
    await follow(panel, SOURCE);

    image.dispatchEvent(new Event('error'));
    expect(image.hidden).toBe(true);
    image.dispatchEvent(new Event('load'));
    expect(image.hidden).toBe(false);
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

describe('the picture in the window', () => {
  const sized = (element: Element, sizes: Record<string, number>) => {
    for (const [key, value] of Object.entries(sizes)) {
      Object.defineProperty(element, key, { value, configurable: true });
    }
  };

  it('is paced again when the window changes size', async () => {
    const make = (tag: string, name: string) =>
      Object.assign(document.createElement(tag), { className: name });
    const panel = make('dialog', '');
    const slot = make('div', 'wm-slot');
    const shot = make('a', 'wm-shot');
    const screenBox = make('span', 'wm-screen');
    const image = make('img', '') as HTMLImageElement;
    shot.setAttribute('data-sec', 'bio');
    shot.setAttribute('data-on', '');
    shot.setAttribute('aria-current', 'location');
    screenBox.append(image);
    shot.append(screenBox);
    slot.append(shot);
    panel.append(slot);
    document.body.replaceChildren(panel);
    image.decode = () => Promise.resolve();
    sized(screenBox, { clientWidth: 800, clientHeight: 400 });
    sized(image, { naturalWidth: 800, naturalHeight: 1000 });

    const followed = await follow(panel, SOURCE);
    expect(image.style.getPropertyValue('--wm-travel')).toBe('-656px');
    sized(screenBox, { clientHeight: 300 });
    dispatchEvent(new Event('resize'));
    expect(image.style.getPropertyValue('--wm-travel')).toBe('-756px');
    followed.stop();
  });

  it('asks for nothing when the menu closed before the script arrived', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    const panel = document.createElement('dialog');
    panel.innerHTML = '<div class="wm-slot"></div>';
    const followed = await follow(panel, SOURCE, () => true);
    expect(fetched).not.toHaveBeenCalled();
    followed.stop();
  });
});
