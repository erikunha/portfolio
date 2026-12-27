import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { HOME_SECTION_ID } from '@/lib/dom/section-spy';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installMatchMedia } from '@/tests/support/match-media';
import {
  SectionNavigationProvider,
  useSectionNavigation,
} from './SectionNavigationProvider.client';

function HomeLink() {
  const { jump } = useSectionNavigation();
  return (
    <a href={`/#${HOME_SECTION_ID}`} onClick={(event) => jump(event, HOME_SECTION_ID)}>
      home
    </a>
  );
}

function clickHome(withHero: boolean) {
  render(
    <SectionNavigationProvider chrome={siteNavChrome(SITE_LOCALE.en)} locale={SITE_LOCALE.en}>
      <HomeLink />
      <main id="main-content" tabIndex={-1}>
        {withHero ? <section id={HOME_SECTION_ID} /> : null}
      </main>
    </SectionNavigationProvider>,
  );
  const link = screen.getByRole('link', { name: 'home' });
  const click = new MouseEvent('click', { bubbles: true, cancelable: true });
  act(() => {
    link.dispatchEvent(click);
  });
  return click;
}

describe('Home in the section navigation', () => {
  beforeEach(() => {
    installIntersectionObserver();
    installMatchMedia(false);
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('leaves the click to the browser on a page without the hero', () => {
    expect(clickHome(false).defaultPrevented).toBe(false);
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('scrolls to the top in place on the page that has the hero', () => {
    expect(clickHome(true).defaultPrevented).toBe(true);
    expect(window.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  });
});
