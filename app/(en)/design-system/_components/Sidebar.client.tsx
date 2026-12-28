'use client';
import { usePathname } from 'next/navigation';
import type { DsNav, DsPager } from './ds-nav';
import { Pager } from './Pager';

function isCurrentPage(pathname: string, href: string): boolean {
  return pathname === href;
}

type DsNavLinksProps = {
  nav: DsNav;
  currentPath: string;
  groupIdPrefix: string;
  withHome?: boolean;
};

function DsNavLinks({ nav, currentPath, groupIdPrefix, withHome = true }: DsNavLinksProps) {
  return (
    <>
      {withHome ? (
        <ul className="ds-nav-home">
          <li>
            <a href={nav.home.href} className="ds-nav-item">
              {nav.home.label}
            </a>
          </li>
        </ul>
      ) : null}
      {nav.groups.map(({ id, title, links }) => (
        <div key={id} className="contents">
          {title ? (
            <p className="ds-nav-group-title" id={`${groupIdPrefix}${id}`}>
              {title}
            </p>
          ) : null}
          <ul
            aria-label={title ? undefined : nav.pagesListLabel}
            aria-labelledby={title ? `${groupIdPrefix}${id}` : undefined}
          >
            {links.map(({ href, label }) => (
              <li key={href}>
                <a
                  href={href}
                  className="ds-nav-item"
                  aria-current={isCurrentPage(currentPath, href) ? 'page' : undefined}
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

export function Sidebar({ nav }: { nav: DsNav }) {
  const pathname = usePathname();

  return (
    <nav id={nav.id} tabIndex={-1} aria-label={nav.label} className="ds-sidebar">
      <DsNavLinks nav={nav} currentPath={pathname} groupIdPrefix="nav-g-" />
    </nav>
  );
}

export function DsDrawerNav({ nav }: { nav: DsNav }) {
  const pathname = usePathname();

  return (
    <nav aria-label={nav.drawerLabel} className="ds-drawer-nav">
      <DsNavLinks nav={nav} currentPath={pathname} groupIdPrefix="drawer-nav-g-" withHome={false} />
    </nav>
  );
}

export function DsNavNoScript({ nav }: { nav: DsNav }) {
  const pathname = usePathname();

  return (
    <noscript>
      <nav aria-label={nav.noscriptLabel} className="ds-sidebar ds-sidebar-nojs">
        <DsNavLinks nav={nav} currentPath={pathname} groupIdPrefix="nojs-nav-g-" />
      </nav>
    </noscript>
  );
}

export function PagerNav({ pager }: { pager: DsPager }) {
  const pathname = usePathname();
  const page = pager.pages.find(({ href }) => href === pathname);
  if (!page) return null;
  return <Pager slug={page.slug} pager={pager} />;
}
