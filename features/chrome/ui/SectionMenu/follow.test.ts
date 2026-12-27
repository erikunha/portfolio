// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fill, follow } from './follow';

const panelWith = (current: string) => {
  document.body.innerHTML = `<dialog><nav class="wm-names">
    <a class="wm-item" data-sec="bio" data-on${current === 'bio' ? ' aria-current="location"' : ''}>Home</a>
    <a class="wm-item" data-sec="sec-contact"${current === 'sec-contact' ? ' aria-current="location"' : ''}>Contact</a>
  </nav><div class="wm-view"><a data-sec="bio" data-on></a><a data-sec="sec-contact"></a></div></dialog>`;
  return document.querySelector('dialog') as HTMLDialogElement;
};

const shownIn = (panel: HTMLElement) =>
  [...panel.querySelectorAll<HTMLElement>('.wm-view [data-on]')].map((node) => node.dataset.sec);

const name = (panel: HTMLElement, id: string) =>
  panel.querySelector(`.wm-item[data-sec="${id}"]`) as HTMLElement;

afterEach(() => {
  document.body.innerHTML = '';
});

describe('follow', () => {
  it('shows the section the reader is on when the menu opens', () => {
    const panel = panelWith('sec-contact');
    follow(panel);
    expect(shownIn(panel)).toEqual(['sec-contact']);
    expect(panel.hasAttribute('data-here')).toBe(true);
  });

  it('moves the window to the name that takes focus and keeps it there', () => {
    const panel = panelWith('bio');
    follow(panel);
    name(panel, 'sec-contact').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(shownIn(panel)).toEqual(['sec-contact']);
    expect(panel.hasAttribute('data-here')).toBe(false);
    expect(panel.querySelector('.wm-view [data-was]')?.getAttribute('data-sec')).toBe('bio');
  });

  it('returns to the current section on the way out, unless a section was chosen', () => {
    const panel = panelWith('bio');
    const followed = follow(panel);
    name(panel, 'sec-contact').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    followed.leave();
    expect(shownIn(panel)).toEqual(['bio']);
    name(panel, 'sec-contact').click();
    followed.leave();
    expect(shownIn(panel)).toEqual(['sec-contact']);
  });

  it('stops listening once the menu closes', () => {
    const panel = panelWith('bio');
    follow(panel).stop();
    name(panel, 'sec-contact').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(shownIn(panel)).toEqual(['bio']);
  });
});

describe('fill', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the window once and puts each part in its place', async () => {
    document.body.innerHTML = '<dialog><div class="wm-view"></div><p class="wm-line"></p></dialog>';
    const panel = document.querySelector('dialog') as HTMLDialogElement;
    const fetched = vi.fn(
      async () => new Response('<div class="wm-view"><a></a></div><p class="wm-line">line</p>'),
    );
    vi.stubGlobal('fetch', fetched);
    await fill(panel, '/menu-view/en');
    await fill(panel, '/menu-view/en');
    expect(fetched).toHaveBeenCalledOnce();
    expect(panel.querySelector('.wm-view a')).not.toBeNull();
    expect(panel.querySelector('.wm-line')?.textContent).toBe('line');
  });

  it('leaves the frame empty when the window cannot be read', async () => {
    const panel = panelWith('bio');
    panel.querySelector('.wm-view')?.replaceChildren();
    vi.stubGlobal('fetch', async () => new Response(null, { status: 500 }));
    await fill(panel, '/menu-view/en');
    expect(panel.querySelector('.wm-view')?.childElementCount).toBe(0);
  });
});
