import { render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LOCALE, setup } from '@/__tests__/helpers/SectionNavigation.setup';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { LanguageSwitch, SectionNavigationProvider } from './';

describe('SectionNavigation', () => {
  const fixture = setup();

  describe('LanguageSwitch', () => {
    function renderSwitch(locale: SiteLocale) {
      return render(
        <SectionNavigationProvider chrome={siteNavChrome(locale)} locale={locale}>
          <LanguageSwitch />
        </SectionNavigationProvider>,
      );
    }

    it.each([
      ['/', SITE_LOCALE.en, ['/', '/pt'], ['page', null]],
      ['/pt', SITE_LOCALE.pt, ['/', '/pt'], [null, 'page']],
      ['/cv', SITE_LOCALE.en, ['/cv', '/pt/cv'], ['page', null]],
      ['/pt/cv', SITE_LOCALE.pt, ['/cv', '/pt/cv'], [null, 'page']],
      ['/summary', SITE_LOCALE.en, ['/summary', '/pt/summary'], ['page', null]],
      ['/pt/summary', SITE_LOCALE.pt, ['/summary', '/pt/summary'], [null, 'page']],
    ] as const)(
      'on %s links both locales and marks the current one',
      (path, locale, hrefs, current) => {
        fixture.mockPathname = path;
        renderSwitch(locale);
        const nav = screen.getByRole('navigation', {
          name: NAVIGATION[locale].copy.langSwitchLabel,
        });
        const links = within(nav).getAllByRole('link');

        expect(links.map((link) => link.getAttribute('hreflang'))).toEqual(['en', 'pt']);
        expect(links.map((link) => link.getAttribute('href'))).toEqual(hrefs);
        expect(links.map((link) => link.getAttribute('aria-current'))).toEqual(current);
      },
    );

    it('names each language for assistive tech and renders no text separator', () => {
      fixture.mockPathname = '/';
      renderSwitch(LOCALE);
      const nav = screen.getByRole('navigation', { name: NAVIGATION[LOCALE].copy.langSwitchLabel });

      expect(within(nav).getByRole('link', { name: /EN\s*English/ })).toBeTruthy();
      expect(within(nav).getByRole('link', { name: /PT\s*Portugu/ })).toBeTruthy();
      expect(nav.textContent).not.toContain('\u00b7');
    });

    it.each([
      ['/links', SITE_LOCALE.pt, ['/links/en', '/links'], [null, 'page']],
      ['/links/en', SITE_LOCALE.en, ['/links/en', '/links'], ['page', null]],
    ] as const)('on %s serves the pair the links page owns', (path, locale, hrefs, current) => {
      fixture.mockPathname = path;
      renderSwitch(locale);
      const nav = screen.getByRole('navigation', { name: NAVIGATION[locale].copy.langSwitchLabel });
      const links = within(nav).getAllByRole('link');

      expect(links.map((link) => link.getAttribute('href'))).toEqual(hrefs);
      expect(links.map((link) => link.getAttribute('aria-current'))).toEqual(current);
    });

    it.each([
      ['/design-system', SITE_LOCALE.en, ['/design-system', '/pt']],
      ['/design-system/tokens', SITE_LOCALE.en, ['/design-system/tokens', '/pt']],
      ['/no-such-page', SITE_LOCALE.en, ['/no-such-page', '/pt']],
      ['/pt/no-such-page', SITE_LOCALE.pt, ['/', '/pt/no-such-page']],
    ] as const)(
      'on %s keeps the switch and sends the other language to its home',
      (path, locale, hrefs) => {
        fixture.mockPathname = path;
        renderSwitch(locale);
        const nav = screen.getByRole('navigation', {
          name: NAVIGATION[locale].copy.langSwitchLabel,
        });

        expect(
          within(nav)
            .getAllByRole('link')
            .map((link) => link.getAttribute('href')),
        ).toEqual(hrefs);
      },
    );

    describe('in the server HTML, before the pathname resolves', () => {
      function serverSwitch(locale: SiteLocale, route?: string) {
        fixture.pathnameSuspended = true;
        const host = document.createElement('div');
        host.innerHTML = renderToString(
          <SectionNavigationProvider
            chrome={siteNavChrome(locale)}
            locale={locale}
            {...(route === undefined ? {} : { route })}
          >
            <LanguageSwitch />
          </SectionNavigationProvider>,
        );
        const nav = within(host).getByRole('navigation', {
          name: NAVIGATION[locale].copy.langSwitchLabel,
        });
        const links = within(nav).getAllByRole('link');
        return {
          hrefs: links.map((link) => link.getAttribute('href')),
          current: links.map((link) => link.getAttribute('aria-current')),
        };
      }

      it.each([
        ['/', SITE_LOCALE.en, ['/', '/pt'], ['page', null]],
        ['/pt', SITE_LOCALE.pt, ['/', '/pt'], [null, 'page']],
        ['/cv', SITE_LOCALE.en, ['/cv', '/pt/cv'], ['page', null]],
        ['/pt/cv', SITE_LOCALE.pt, ['/cv', '/pt/cv'], [null, 'page']],
        ['/summary', SITE_LOCALE.en, ['/summary', '/pt/summary'], ['page', null]],
        ['/pt/summary', SITE_LOCALE.pt, ['/summary', '/pt/summary'], [null, 'page']],
        ['/links', SITE_LOCALE.pt, ['/links/en', '/links'], [null, 'page']],
        ['/links/en', SITE_LOCALE.en, ['/links/en', '/links'], ['page', null]],
        ['/design-system', SITE_LOCALE.en, ['/design-system', '/pt'], ['page', null]],
      ] as const)(
        'serves the pair of the route %s a no-JavaScript visitor lands on',
        (route, locale, hrefs, current) => {
          const html = serverSwitch(locale, route);

          expect(
            html.hrefs,
            'a fallback built from the locale homes sends a /cv or /links visitor to the wrong page until hydration',
          ).toEqual(hrefs);
          expect(html.current).toEqual(current);
        },
      );

      it('falls back to each language home when the route is not known', () => {
        expect(serverSwitch(SITE_LOCALE.en).hrefs).toEqual(['/', '/pt']);
      });
    });

    it('renders nothing while the pathname is unknown', () => {
      fixture.mockPathname = null;
      const { container } = renderSwitch(LOCALE);

      expect(container.querySelector('[data-lang-switch]')).toBeNull();
    });
  });
});
