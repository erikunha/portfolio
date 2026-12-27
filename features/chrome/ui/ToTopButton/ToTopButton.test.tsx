import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { SectionNavigationProvider } from '@/features/chrome/ui/SectionNavigation';
import { setupUser } from '@/tests/support/user';
import { ToTopButton } from './ToTopButton.client';

function renderButton(locale: SiteLocale) {
  return render(
    <SectionNavigationProvider chrome={siteNavChrome(locale)} locale={locale}>
      <ToTopButton />
    </SectionNavigationProvider>,
  );
}

function scrollTo(y: number) {
  vi.stubGlobal('scrollY', y);
  act(() => {
    window.dispatchEvent(new Event('scroll'));
  });
}

describe('ToTopButton', () => {
  beforeEach(() => {
    vi.stubGlobal('scrollY', 0);
    localStorage.clear();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('names the button with the locale copy', () => {
    renderButton(SITE_LOCALE.en);
    expect(screen.getByRole('button', { name: 'Back to top' })).toBeDefined();
  });

  it('uses the pt-BR label on the pt locale', () => {
    renderButton(SITE_LOCALE.pt);
    expect(screen.getByRole('button', { name: 'Voltar ao topo' })).toBeDefined();
  });

  it('scrolls smoothly while motion is on', async () => {
    const user = setupUser();
    localStorage.setItem('erik.motion', 'on');
    renderButton(SITE_LOCALE.en);
    scrollTo(900);
    scrollTo(600);
    expect(screen.getByRole('button', { name: 'Back to top' })).not.toHaveAttribute('inert');
    await user.click(screen.getByRole('button', { name: 'Back to top' }));
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('scrolls without animation when the visitor turned motion off', async () => {
    const user = setupUser();
    localStorage.setItem('erik.motion', 'off');
    renderButton(SITE_LOCALE.en);
    scrollTo(900);
    scrollTo(600);
    expect(screen.getByRole('button', { name: 'Back to top' })).not.toHaveAttribute('inert');
    await user.click(screen.getByRole('button', { name: 'Back to top' }));
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('is inert while hidden, so Tab cannot land on an invisible control', () => {
    renderButton(SITE_LOCALE.en);
    const button = screen.getByRole('button', { name: 'Back to top' });
    expect(button.hasAttribute('inert'), 'a hidden to-top button must leave the tab order').toBe(
      true,
    );
    expect(button.classList.contains('to-top-show')).toBe(false);
  });

  it('stays hidden and inert when the page loads scrolled past the threshold', () => {
    scrollTo(500);
    renderButton(SITE_LOCALE.en);
    const button = screen.getByRole('button', { name: 'Back to top' });
    expect(button.classList.contains('to-top-show')).toBe(false);
    expect(button.hasAttribute('inert')).toBe(true);
  });

  it('stays hidden while the page scrolls down past the threshold', () => {
    scrollTo(0);
    renderButton(SITE_LOCALE.en);
    const button = screen.getByRole('button', { name: 'Back to top' });
    scrollTo(900);
    expect(button.classList.contains('to-top-show'), 'the tab covers text while reading').toBe(
      false,
    );
    expect(button.hasAttribute('inert')).toBe(true);
  });

  it('shows and leaves the tab order open on a scroll up, then hides on a scroll down', () => {
    scrollTo(0);
    renderButton(SITE_LOCALE.en);
    const button = screen.getByRole('button', { name: 'Back to top' });
    scrollTo(900);
    scrollTo(800);
    expect(button.classList.contains('to-top-show')).toBe(true);
    expect(button.hasAttribute('inert')).toBe(false);
    scrollTo(1000);
    expect(button.classList.contains('to-top-show')).toBe(false);
    expect(button.hasAttribute('inert')).toBe(true);
  });

  it('keeps the section in the address when the page was never below the top', () => {
    window.history.replaceState(null, '', '/#sec-contact');
    renderButton(SITE_LOCALE.pt);
    scrollTo(0);
    expect(window.location.hash).toBe('#sec-contact');
    window.history.replaceState(null, '', '/');
  });

  it('drops the section id after a rubber band scroll past the top', () => {
    window.history.replaceState(null, '', '/#sec-contact');
    renderButton(SITE_LOCALE.en);
    for (const y of [900, 300, -24, -6, 0]) scrollTo(y);
    expect(window.location.hash).toBe('');
    window.history.replaceState(null, '', '/');
  });

  it('keeps a section chosen at the top after an earlier return from below', () => {
    renderButton(SITE_LOCALE.en);
    scrollTo(900);
    scrollTo(0);
    window.history.replaceState(null, '', '/#sec-about');
    scrollTo(0);
    expect(window.location.hash).toBe('#sec-about');
    window.history.replaceState(null, '', '/');
  });

  it('drops the section id when the page was already below the top as it mounted', () => {
    window.history.replaceState(null, '', '/#sec-contact');
    scrollTo(900);
    renderButton(SITE_LOCALE.en);
    scrollTo(0);
    expect(window.location.hash).toBe('');
    window.history.replaceState(null, '', '/');
  });

  it('drops the section id from the address once the page is back at the top', () => {
    window.history.replaceState(null, '', '/pt?from=cv#sec-contact');
    renderButton(SITE_LOCALE.pt);
    scrollTo(900);
    expect(window.location.hash).toBe('#sec-contact');
    const entries = window.history.length;
    scrollTo(0);
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/pt?from=cv',
    );
    expect(window.history.length, 'the address is replaced, not pushed').toBe(entries);
    window.history.replaceState(null, '', '/');
  });
});
