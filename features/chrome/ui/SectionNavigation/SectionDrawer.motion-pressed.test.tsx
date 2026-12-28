import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installMatchMedia } from '@/tests/support/match-media';
import { setupUser } from '@/tests/support/user';
import { SectionNavigation, SectionNavigationProvider, useSectionNavigation } from './';

const MOTION_STORAGE_KEY = 'erik.motion';
const MOTION_STATE = '[data-motion-state]';
const MOTION_REDUCED = 'reduce';

function Trigger() {
  const { openDrawer } = useSectionNavigation();
  return (
    <button type="button" onClick={(event) => openDrawer(event.currentTarget)}>
      open
    </button>
  );
}

describe.each(Object.values(SITE_LOCALE))('the drawer MOTION toggle (%s)', (locale) => {
  beforeEach(() => {
    installIntersectionObserver();
    installMatchMedia(() => false);
    delete document.body.dataset.motion;
    localStorage.removeItem(MOTION_STORAGE_KEY);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete document.body.dataset.motion;
    localStorage.removeItem(MOTION_STORAGE_KEY);
  });

  async function mountToggle(user: ReturnType<typeof setupUser>) {
    render(
      <SectionNavigationProvider chrome={siteNavChrome(locale)} locale={locale}>
        <Trigger />
        <SectionNavigation />
      </SectionNavigationProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'open' }));
    return screen.getByRole('button', { name: NAVIGATION[locale].copy.motionLabel });
  }

  it('carries its state in aria-pressed alone and follows every press, off then on again', async () => {
    const user = setupUser();
    const toggle = await mountToggle(user);
    const copy = NAVIGATION[locale].copy;
    const state = toggle.querySelector(MOTION_STATE) as HTMLElement;

    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(
      state.closest('[aria-hidden="true"]'),
      'the visible state word is hidden from AT',
    ).not.toBe(null);
    expect(toggle.hasAttribute('aria-label')).toBe(false);

    await user.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(state.textContent).toBe(copy.motionOff);
    expect(document.body.dataset.motion).toBe(MOTION_REDUCED);
    expect(
      screen.getByRole('button', { name: NAVIGATION[locale].copy.motionLabel, pressed: false }),
    ).toBe(toggle);

    await user.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(state.textContent).toBe(copy.motionOn);
    expect(document.body.dataset.motion).not.toBe(MOTION_REDUCED);
    expect(
      screen.getByRole('button', { name: NAVIGATION[locale].copy.motionLabel, pressed: true }),
    ).toBe(toggle);
  });
});
