'use client';

import type { CSSProperties } from 'react';
import { ExternalLink } from '@/components/ExternalLink';
import type { DockKey } from '@/content/navigation';
import {
  DRAWER_ID,
  MENU_ICON_PATH,
  NavIcon,
  useCurrentSection,
  useDrawerOpen,
  useSectionNavigation,
} from '@/features/chrome/ui/SectionNavigation';

const ICON_PATHS: Record<DockKey, string> = {
  home: 'M3 11l9-8 9 8v10H3zM9 21V12h6v9',
  work: 'M3 7l3-3h5l2 3h8v13H3z',
  shell: 'M4 4h16v16H4zM7 9l3 3-3 3M12 16h5',
  hire: 'M7 17L17 7M9 7h8v8',
  menu: MENU_ICON_PATH,
};

function DockIcon({ control }: { control: DockKey }) {
  return <NavIcon path={ICON_PATHS[control]} />;
}

export function Dock() {
  const { openDrawer, closeDrawer, jump, copy, chrome } = useSectionNavigation();
  const currentId = useCurrentSection();
  const drawerOpen = useDrawerOpen();
  const active = chrome.dockKeyBySection[currentId];
  const navigation = chrome.navigation;

  return (
    <nav
      className="dock"
      aria-label={copy.dockLabel}
      data-position-target=""
      style={{ '--dock-columns': navigation.dock.length } as CSSProperties}
    >
      {navigation.dock.map(({ key, label, sectionId, href, accessibleName, lang }) => {
        const current = active === key ? 'location' : undefined;
        if (key === 'menu') {
          return (
            <button
              key={key}
              type="button"
              aria-haspopup="dialog"
              ref={(node) => node?.setAttribute('aria-expanded', `${drawerOpen}`)}
              aria-controls={DRAWER_ID}
              data-current={current ? '' : undefined}
              popoverTarget={DRAWER_ID}
              onClick={(event) => {
                event.preventDefault();
                if (drawerOpen) closeDrawer(true);
                else openDrawer(event.currentTarget);
              }}
            >
              <DockIcon control={key} />
              {label}
            </button>
          );
        }
        if (href) {
          return (
            <ExternalLink key={key} href={href} className="dock-hire" aria-label={accessibleName}>
              <DockIcon control={key} />
              {label}
            </ExternalLink>
          );
        }
        return (
          <a
            key={key}
            lang={lang}
            href={sectionId ? (chrome.sectionHrefs[sectionId] ?? '/') : '/'}
            aria-current={current}
            onClick={(event) => sectionId && jump(event, sectionId)}
          >
            <DockIcon control={key} />
            {label}
          </a>
        );
      })}
    </nav>
  );
}
