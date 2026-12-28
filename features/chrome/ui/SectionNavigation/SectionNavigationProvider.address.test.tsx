import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE } from '@/content/site-locale';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { installMatchMedia } from '@/tests/support/match-media';
import { SectionNavigationProvider } from './SectionNavigationProvider.client';

const address = () => `${location.pathname}${location.search}${location.hash}`;
const mount = () =>
  render(
    <SectionNavigationProvider chrome={siteNavChrome(SITE_LOCALE.en)} locale={SITE_LOCALE.en} />,
  );

describe('the address a section link without scripts leaves behind', () => {
  beforeEach(() => {
    installMatchMedia(false);
    installIntersectionObserver({ supported: false });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['/?menu=bio#bio', '/#bio'],
    ['/pt?a=1%202&menu=sec-projects&b#sec-projects', '/pt?a=1%202&b#sec-projects'],
    ['/?menus=1#bio', '/?menus=1#bio'],
  ])('turns %s into %s and keeps the history state', async (before, after) => {
    history.replaceState({ kept: true }, '', before);
    mount();

    await vi.waitFor(() => expect(address()).toBe(after));
    expect(history.state).toEqual({ kept: true });
  });
});
