import type { Page } from '@playwright/test';
import { DS_NAV_GROUPS, DS_NAV_ID } from '@/app/(en)/design-system/_components/ds-nav';
import { WIDTH } from './geometry';
import { describeTocProblems, ON_THIS_PAGE, tocTargetProblems } from './toc-targets';

const SIDEBAR_MIN_WIDTH = WIDTH.LAPTOP;
const OVERVIEW_PATH = '/design-system';
const OVERVIEW_HEADING = 'DESIGN SYSTEM';

export interface DesignSystemRoute {
  path: string;
  heading: string;
}

export const ALL_ROUTES: readonly DesignSystemRoute[] = DS_NAV_GROUPS.flatMap((group) =>
  group.links.map((link) => ({
    path: link.href,
    heading: link.href === OVERVIEW_PATH ? OVERVIEW_HEADING : link.label,
  })),
);

export const PILOT_PATHS: readonly string[] = [
  '/design-system/primitives/button',
  '/design-system/foundations/colors',
];

export type PassiveRead = (page: Page, route: DesignSystemRoute) => Promise<string[]>;

export const readHeadingAndTree: PassiveRead = async (page, { path, heading }) => {
  const problems: string[] = [];
  const title = page.getByRole('heading', { name: heading, exact: true, level: 1 });
  if (!(await title.isVisible()))
    problems.push(`${path}: heading: no visible h1 named "${heading}"`);
  const sidebar = page.locator(`#${DS_NAV_ID}`);
  if ((await sidebar.count()) !== 1) {
    problems.push(`${path}: page tree: expected one #${DS_NAV_ID}, found ${await sidebar.count()}`);
    return problems;
  }
  const wide = (page.viewportSize()?.width ?? 0) >= SIDEBAR_MIN_WIDTH;
  if ((await sidebar.isVisible()) !== wide) {
    problems.push(`${path}: page tree: the sidebar should be ${wide ? 'visible' : 'hidden'} here`);
  }
  return problems;
};

export const readCurrentAndToc: PassiveRead = async (page, { path }) => {
  const problems: string[] = [];
  const current = await page
    .locator(`#${DS_NAV_ID} a[aria-current="page"]`)
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')));
  if (current.length !== 1 || current[0] !== path) {
    problems.push(
      `${path}: current page: the sidebar marks [${current.join(', ')}], expected only ${path}`,
    );
  }
  const toc = page.getByRole('navigation', { name: ON_THIS_PAGE });
  if (!(await toc.isVisible())) problems.push(`${path}: on-this-page list: not visible`);
  else if ((await toc.getByRole('link').count()) === 0) {
    problems.push(`${path}: on-this-page list: no links`);
  }
  return problems;
};

export const readTocTargets: PassiveRead = async (page, { path }) => {
  const found = await tocTargetProblems(page, path);
  return found.length === 0 ? [] : [`on-this-page targets: ${describeTocProblems(found)}`];
};

export const readUniqueIds: PassiveRead = async (page, { path }) => {
  const duplicates = await page.evaluate(() => {
    const seen = new Map<string, number>();
    for (const node of document.querySelectorAll('[id]')) {
      seen.set(node.id, (seen.get(node.id) ?? 0) + 1);
    }
    return [...seen].filter(([, count]) => count > 1).map(([id]) => id);
  });
  return duplicates.length === 0
    ? []
    : [
        `${path}: ids: each in-page jump link needs one target, repeated ids: ${duplicates.join(', ')}`,
      ];
};

export const PASSIVE_READS: ReadonlyArray<readonly [string, PassiveRead]> = [
  ['heading and page tree', readHeadingAndTree],
  ['current page and on-this-page list', readCurrentAndToc],
  ['on-this-page targets', readTocTargets],
  ['unique ids', readUniqueIds],
];
