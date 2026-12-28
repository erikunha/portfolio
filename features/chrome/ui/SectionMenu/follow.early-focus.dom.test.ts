import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { follow } = await vi.importActual<typeof import('./follow')>('./follow');

const SOURCE = '/menu-view/en';
const VIEW = `<div class="wm-view">
  <a href="#bio" data-sec="bio" data-on>bio window</a>
  <a href="#sec-contact" data-sec="sec-contact">contact window</a>
</div>`;
const link = (name: string) => screen.getByRole('link', { name });

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('follow, while the pictures are still on their way', () => {
  it('opens on the name that took focus before they arrived', async () => {
    const pictures = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', () => pictures.promise);
    document.body.innerHTML = `<div id="menu">
      <a href="#bio" class="wm-item" data-sec="bio" aria-current="location">bio name</a>
      <a href="#sec-contact" class="wm-item" data-sec="sec-contact">contact name</a>
      <div class="wm-slot"></div>
    </div>`;

    const following = follow(document.body.firstElementChild as HTMLElement, SOURCE);
    link('contact name').focus();
    pictures.resolve(new Response(VIEW));
    (await following).stop();

    expect(link('contact window').hasAttribute('data-on')).toBe(true);
    expect(link('bio window').hasAttribute('data-on')).toBe(false);
  });
});
