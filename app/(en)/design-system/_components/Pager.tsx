import type { DsPager } from './ds-nav';

export function Pager({ slug, pager }: { slug: string; pager: DsPager }) {
  const { pages } = pager;
  const index = pages.findIndex((page) => page.slug === slug);
  if (index === -1) return null;

  const prev = index > 0 ? pages[index - 1] : null;
  const next = index < pages.length - 1 ? pages[index + 1] : null;

  return (
    <nav className="pager" aria-label={pager.label}>
      {prev ? (
        <a className="nav-item pager-prev" href={prev.href}>
          <span className="nav-label">{`${pager.prevLabel}${prev.label}`}</span>
        </a>
      ) : null}
      {next ? (
        <a className="nav-item pager-next" href={next.href}>
          <span className="nav-label">{`${pager.nextLabel}${next.label}`}</span>
        </a>
      ) : null}
    </nav>
  );
}
