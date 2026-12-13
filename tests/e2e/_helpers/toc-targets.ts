import type { Page } from '@playwright/test';

export const ON_THIS_PAGE = 'On this page';

export interface TocProblem {
  route: string;
  href: string;
  element: string;
  problem: string;
}

export async function tocTargetProblems(
  page: Page,
  route: string,
  navigationName: string = ON_THIS_PAGE,
): Promise<TocProblem[]> {
  return page.evaluate(
    ({ route: path, navigationName: name }) => {
      const problems: TocProblem[] = [];
      const add = (href: string, element: string, problem: string) =>
        problems.push({ route: path, href, element, problem });
      const outline = (node: Element) =>
        `<${node.tagName.toLowerCase()}${node.id ? ` id="${node.id}"` : ''}>`;
      const isHeading = (node: Element | null) => node !== null && /^H[1-6]$/.test(node.tagName);
      const text = (node: Element | null) =>
        (node?.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
      const namedByHeading = (target: Element, label: string) => {
        if (isHeading(target)) return true;
        if (
          /^(SECTION|ARTICLE|ASIDE)$/.test(target.tagName) &&
          target.querySelector('h1,h2,h3,h4,h5,h6')
        )
          return true;
        const labelledBy = (target.getAttribute('aria-labelledby') ?? '')
          .split(/\s+/)
          .filter(Boolean);
        if (labelledBy.some((id) => isHeading(document.getElementById(id)))) return true;
        let previous = target.previousElementSibling;
        while (previous && !isHeading(previous)) previous = previous.previousElementSibling;
        return previous !== null && text(previous) === label;
      };

      const nav = [...document.querySelectorAll('nav')].find(
        (candidate) => candidate.getAttribute('aria-label') === name,
      );
      if (!nav) {
        add('', 'nav', `no navigation named "${name}"`);
        return problems;
      }
      const links = [...nav.querySelectorAll('a')];
      if (links.length === 0) add('', outline(nav), 'the navigation has no links');
      const listed = new Set<string>();
      for (const link of links) {
        const href = link.getAttribute('href') ?? '';
        const label = text(link);
        const anchor = `<a href="${href}">${label}</a>`;
        if (!/^#.+/.test(href)) {
          add(href, anchor, 'the href is not an in-page fragment');
          continue;
        }
        if (listed.has(href)) add(href, anchor, 'the navigation lists this href twice');
        listed.add(href);
        const id = decodeURIComponent(href.slice(1));
        const targets = [...document.querySelectorAll('[id]')].filter((node) => node.id === id);
        if (targets.length === 0) add(href, anchor, 'no element has this id');
        else if (targets.length > 1) {
          add(href, targets.map(outline).join(' '), `${targets.length} elements share this id`);
        } else if (!namedByHeading(targets[0] as Element, label)) {
          add(
            href,
            outline(targets[0] as Element),
            'the target is not a heading and no heading names it',
          );
        }
      }
      return problems;
    },
    { route, navigationName },
  );
}

export function describeTocProblems(problems: readonly TocProblem[]): string {
  return problems
    .map(
      ({ route, href, element, problem }) =>
        `${route} ${href || '(navigation)'} ${element}: ${problem}`,
    )
    .join('\n');
}
