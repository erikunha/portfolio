import type { CSSProperties } from 'react';
import { externalLinkProps } from '@/components/ExternalLink';
import { LINKS_PATH } from '@/content/links.constants';
import { HIRE_ACCESSIBLE_NAME } from '@/content/nav';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import { READING_PATHS } from '@/content/reading-paths';
import { SECTION_MENU_COPY, SECTION_MENU_LINES } from '@/content/section-menu';
import { stripTile, windowShot } from '@/content/section-shot';
import { localizedPath, type SiteLocale } from '@/content/site-locale';
import { LINKEDIN_URL } from '@/content/social-urls';
import { NavItem } from '@/design-system';

const DESKTOP_MEDIA = '(min-width: 48rem)';
const DESIGN_SYSTEM_PATH = '/design-system';
const NAME_COLUMNS = 2;
const FIRST = 0;

const initial = (index: number) => (index === FIRST ? '' : undefined);

type PartProps = {
  locale: SiteLocale;
  stops: ReturnType<typeof siteNavChrome>['stops'];
};

function SectionNames({ locale, stops }: PartProps) {
  const copy = SECTION_MENU_COPY[locale];
  const rows = { '--rows': Math.ceil(stops.length / NAME_COLUMNS) } as CSSProperties;
  return (
    <nav id="section-nav" className="wm-names" aria-label={NAVIGATION[locale].copy.navLabel}>
      <ul style={rows}>
        {stops.map(({ id, label, href, prominent }, index) => (
          <li key={id}>
            <NavItem
              className="wm-item"
              href={href}
              data-sec={id}
              data-on={initial(index)}
              data-prominent={prominent ? '' : undefined}
              label={
                <>
                  <span className="wm-label">{label}</span>
                  <span className="wm-you" aria-hidden="true">
                    {copy.youAreHere}
                  </span>
                </>
              }
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

function SectionWindow({ locale, stops }: PartProps) {
  const copy = SECTION_MENU_COPY[locale];
  return (
    <div className="wm-view" aria-hidden="true">
      {stops.map(({ id, label, href }, index) => {
        const phone = windowShot(locale, id, 'phone');
        return (
          <a
            key={id}
            className="wm-shot"
            href={href}
            tabIndex={-1}
            data-sec={id}
            data-on={initial(index)}
          >
            <span className="wm-chrome">
              <span className="wm-name">{label}</span>
              <span className="wm-path">{href}</span>
            </span>
            <span className="wm-screen">
              <picture>
                <source media={DESKTOP_MEDIA} srcSet={windowShot(locale, id, 'desktop').src} />
                <img
                  src={phone.src}
                  width={phone.width}
                  height={phone.height}
                  alt=""
                  loading="lazy"
                  decoding="async"
                />
              </picture>
            </span>
          </a>
        );
      })}
      <span className="wm-state">
        <span className="wm-state-here">{copy.youAreHere}</span>
        <span className="wm-state-preview">{copy.preview}</span>
        <span className="wm-state-tap">{copy.tapToGo}</span>
      </span>
    </div>
  );
}

function SectionStrip({ locale, stops }: PartProps) {
  const copy = SECTION_MENU_COPY[locale];
  return (
    <div className="wm-strip" aria-hidden="true">
      <p>{copy.wholePage}</p>
      <div className="wm-clips">
        {stops.map(({ id, href }, index) => {
          const tile = stripTile(locale, id, 'desktop');
          return (
            <a
              key={id}
              className="wm-clip"
              href={href}
              tabIndex={-1}
              data-sec={id}
              data-on={initial(index)}
              style={{ '--h': tile.height } as CSSProperties}
            >
              <picture>
                <source media={DESKTOP_MEDIA} srcSet={tile.src} />
                <img alt="" loading="lazy" decoding="async" />
              </picture>
              <span className="wm-you">{copy.youAreHere}</span>
            </a>
          );
        })}
      </div>
    </div>
  );
}

export function SectionMenuBody({ locale }: { locale: SiteLocale }) {
  const { stops } = siteNavChrome(locale);
  return (
    <>
      <SectionNames locale={locale} stops={stops} />
      <SectionWindow locale={locale} stops={stops} />
      <p className="wm-line">
        {stops.map(({ id }, index) => (
          <span key={id} data-sec={id} data-on={initial(index)}>
            {SECTION_MENU_LINES[id]?.[locale]}
          </span>
        ))}
      </p>
      <SectionStrip locale={locale} stops={stops} />
    </>
  );
}

export function SectionMenuFoot({ locale }: { locale: SiteLocale }) {
  const copy = SECTION_MENU_COPY[locale];
  return (
    <>
      <div className="wm-hire">
        <a className="wm-act wm-cv" href={localizedPath(locale, READING_PATHS.cv)}>
          {copy.viewCv}
        </a>
        <a
          className="wm-act wm-linkedin"
          href={LINKEDIN_URL}
          aria-label={HIRE_ACCESSIBLE_NAME[locale]}
          {...externalLinkProps(true)}
        >
          {copy.linkedin} <span aria-hidden="true">{'\u2197'}</span>
        </a>
      </div>
      <nav className="wm-others" aria-label={copy.otherPages}>
        <a href={localizedPath(locale, READING_PATHS.summary)}>{copy.summary}</a>
        <a href={LINKS_PATH[locale]}>{copy.links}</a>
        <a href={DESIGN_SYSTEM_PATH}>{copy.designSystem}</a>
      </nav>
    </>
  );
}
