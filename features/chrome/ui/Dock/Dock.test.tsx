import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { LINKEDIN_URL } from '@/content/social-urls';
import {
  DRAWER_ID,
  SectionNavigation,
  SectionNavigationProvider,
} from '@/features/chrome/ui/SectionNavigation';
import {
  type IntersectionObserverStub,
  installIntersectionObserver,
} from '@/tests/support/intersection-observer';
import { installMatchMedia } from '@/tests/support/match-media';
import { setupUser } from '@/tests/support/user';
import { Dock } from './Dock.client';

let observer: IntersectionObserverStub;

function reveal(id: string) {
  const target = document.getElementById(id);
  if (!target) throw new Error(`Missing section ${id}`);
  act(() => observer.intersectAll(target, true));
}

function mount() {
  return render(
    <SectionNavigationProvider chrome={siteNavChrome(SITE_LOCALE.en)} locale={SITE_LOCALE.en}>
      <SectionNavigation />
      <Dock />
      <main id="main-content" tabIndex={-1}>
        {['bio', 'sec-projects', 'sec-shell', 'sec-contact'].map((id) => (
          <section key={id} id={id} tabIndex={-1} />
        ))}
      </main>
    </SectionNavigationProvider>,
  );
}

function dock() {
  return screen.getByRole('navigation', { name: 'primary' });
}

describe('Dock', () => {
  let scrollIntoView: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    observer = installIntersectionObserver();
    installMatchMedia(false);
    scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView =
      scrollIntoView as unknown as typeof Element.prototype.scrollIntoView;
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    delete document.body.dataset.motion;
  });

  it('has exactly the five controls, in order', () => {
    mount();
    const controls = [...dock().querySelectorAll('a, button')];
    expect(controls.map((control) => control.textContent?.trim())).toEqual([
      'HOME',
      'PROJECTS',
      'SHELL',
      'HIRE',
      'MENU',
    ]);
  });

  it('links Home, Work and Shell to their sections from any route', () => {
    mount();
    expect(within(dock()).getByRole('link', { name: 'HOME' }).getAttribute('href')).toBe('/#bio');
    expect(within(dock()).getByRole('link', { name: 'PROJECTS' }).getAttribute('href')).toBe(
      '/#sec-projects',
    );
    expect(within(dock()).getByRole('link', { name: 'SHELL' }).getAttribute('href')).toBe(
      '/#sec-shell',
    );
  });

  it('sends Hire to LinkedIn in a new tab with an explicit name', () => {
    mount();
    const hire = within(dock()).getByRole('link', {
      name: 'Hire on LinkedIn (opens in a new tab)',
    });
    expect(hire.getAttribute('href')).toBe(LINKEDIN_URL);
    expect(hire.getAttribute('target')).toBe('_blank');
    expect(hire.getAttribute('rel')).toContain('noopener');
  });

  it('marks exactly one control current, following the visible section', () => {
    mount();
    const current = () => {
      const links = within(dock()).queryAllByRole('link', { current: 'location' });
      expect(dock().querySelectorAll('[aria-current]')).toHaveLength(links.length);
      return links.map((el) => el.textContent?.trim());
    };
    expect(current()).toEqual(['HOME']);
    reveal('sec-projects');
    expect(current()).toEqual(['PROJECTS']);
    reveal('sec-shell');
    expect(current()).toEqual(['SHELL']);
    reveal('sec-contact');
    expect(current()).toEqual([]);
    expect(within(dock()).getByRole('button', { name: 'MENU' }).hasAttribute('data-current')).toBe(
      true,
    );
    expect(
      within(dock())
        .getByRole('link', { name: /Hire on LinkedIn/ })
        .hasAttribute('aria-current'),
    ).toBe(false);
  });

  it('names the Menu control by its visible label, with no position, and as a dialog trigger', () => {
    mount();
    const menu = within(dock()).getByRole('button', { name: 'MENU' });
    expect(menu.getAttribute('aria-haspopup')).toBe('dialog');
    expect(menu.getAttribute('aria-controls')).not.toBeNull();
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    reveal('sec-contact');
    expect(within(dock()).getByRole('button', { name: 'MENU' })).toBe(menu);
  });

  it('points the Menu trigger at the drawer element it controls', () => {
    mount();
    const menu = within(dock()).getByRole('button', { name: /^MENU/ });
    const controls = menu.getAttribute('aria-controls');
    expect(controls).not.toBeNull();
    const drawer = document.getElementById(controls as string);
    expect(drawer).not.toBeNull();
    expect(drawer?.getAttribute('aria-label')).toBe(NAVIGATION[SITE_LOCALE.en].copy.drawerLabel);
  });

  it('opens the drawer from Menu and gives focus back to it on Escape', async () => {
    mount();
    const menu = within(dock()).getByRole('button', { name: /^MENU/ });
    const user = setupUser();
    await user.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('dialog', { name: NAVIGATION[SITE_LOCALE.en].copy.drawerLabel })).toBe(
      document.getElementById(DRAWER_ID),
    );
    await user.keyboard('{Escape}');
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu);
  });

  it('scrolls to the chosen section and focuses it', async () => {
    mount();
    await setupUser().click(within(dock()).getByRole('link', { name: 'PROJECTS' }));
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(document.activeElement).toBe(document.getElementById('sec-projects'));
  });

  it('does not smooth-scroll when the MOTION switch is off', async () => {
    localStorage.setItem('erik.motion', 'off');
    mount();
    await setupUser().click(within(dock()).getByRole('link', { name: 'SHELL' }));
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
  });

  it('smooth-scrolls on a first visit even when the system asks for reduced motion', async () => {
    installMatchMedia(true);
    mount();
    await setupUser().click(within(dock()).getByRole('link', { name: 'SHELL' }));
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('carries the progress-strip target and the label from content', () => {
    mount();
    expect(dock().hasAttribute('data-position-target')).toBe(true);
    expect(dock().classList.contains('dock')).toBe(true);
    expect(NAVIGATION[SITE_LOCALE.en].dock).toHaveLength(5);
  });
});
