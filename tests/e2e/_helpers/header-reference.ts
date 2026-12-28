import type { Page } from '@playwright/test';
import { brandByLocale } from '@/content/brand';
import { TOPBAR_MOTION_LABEL } from '@/content/motion-toggle';
import {
  HIRE_ACCESSIBLE_NAME,
  TOPBAR_HIRE_LINK,
  TOPBAR_NAV,
  TOPBAR_READING_LINK,
} from '@/content/nav';
import { NAVIGATION } from '@/content/navigation';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';

export type Control = { tag: string; name: string; href: string | null };
type Seen = Control & { hreflang: string | null; inSwitch: boolean };

async function bannerControls(page: Page): Promise<Seen[]> {
  return page
    .getByRole('banner')
    .locator('a, button')
    .evaluateAll((nodes) =>
      nodes.map((node) => ({
        tag: node.tagName,
        name: (node.getAttribute('aria-label') ?? node.textContent ?? '').trim(),
        href: node.getAttribute('href'),
        hreflang: node.getAttribute('hreflang'),
        inSwitch: node.closest('[data-lang-switch]') !== null,
      })),
    );
}

export async function headerControls(page: Page): Promise<Control[]> {
  const seen = await bannerControls(page);
  return seen.map(({ tag, name, href, inSwitch }) => ({
    tag,
    name,
    href: inSwitch ? null : href,
  }));
}

export interface HeaderReference {
  locale: SiteLocale;
  languageHrefs: Readonly<Partial<Record<SiteLocale, string>>>;
  wide: boolean;
}

const withoutHash = (href: string | null) => (href ?? '').replace(/#.*$/, '');

export async function headerReferenceProblems(
  page: Page,
  { locale, languageHrefs, wide }: HeaderReference,
): Promise<string[]> {
  const seen = await bannerControls(page);
  const problems: string[] = [];
  const link = (name: string, href: string) => {
    const found = seen.find((control) => control.tag === 'A' && control.name === name);
    if (!found) problems.push(`missing link "${name}" to ${href}`);
    else if (found.href !== href) {
      problems.push(`link "${name}" goes to ${found.href}, expected ${href}`);
    }
  };

  const openMenu = NAVIGATION[locale].copy.openMenu;
  if (!seen.some((control) => control.tag === 'BUTTON' && control.name === openMenu)) {
    problems.push(`missing button "${openMenu}"`);
  }
  const brand = brandByLocale[locale];
  link(brand.accessibleName, brand.homeHref);
  for (const target of Object.values(SITE_LOCALE)) {
    const expected = languageHrefs[target];
    const found = seen.find((control) => control.inSwitch && control.hreflang === target);
    if (!found)
      problems.push(`missing the ${target} language link${expected ? ` to ${expected}` : ''}`);
    else if (expected !== undefined && withoutHash(found.href) !== expected) {
      problems.push(`the ${target} language link goes to ${found.href}, expected ${expected}`);
    }
  }
  if (!wide) return problems;

  for (const { label, href } of TOPBAR_NAV[locale]) link(label, href);
  link(TOPBAR_READING_LINK[locale].label, TOPBAR_READING_LINK[locale].href);
  link(HIRE_ACCESSIBLE_NAME[locale], TOPBAR_HIRE_LINK(locale).href);
  if (
    !seen.some(
      (control) => control.tag === 'BUTTON' && control.name.startsWith(TOPBAR_MOTION_LABEL),
    )
  ) {
    problems.push(`missing the ${TOPBAR_MOTION_LABEL} switch`);
  }
  return problems;
}
