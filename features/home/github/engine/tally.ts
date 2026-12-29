import { type CityPull, monthsBetween } from '@/features/home/github/model/city-record';

const SHARE_PROPERTY = '--now';
const FIX = 'fix';

export type Tally = (built: number) => void;

type Standing = { merged: readonly CityPull[]; checks: number };

export function tally(
  scope: Element | null,
  { merged, checks }: Standing,
  locale: string,
  until: string,
): Tally {
  const [first = until] = merged.map((pull) => pull.day).sort();
  const counts: number[] = [];
  const adjustMonth = (pull: CityPull, change: number) => {
    const month = monthsBetween(first, pull.day);
    counts[month] = (counts[month] ?? 0) + change;
  };
  for (const pull of merged) adjustMonth(pull, 1);
  const busiest = Math.max(1, ...Object.values(counts));
  counts.fill(0);
  const bars = [...(scope?.querySelectorAll<HTMLElement>('ol[aria-label] li') ?? [])];
  const figures = [...(scope?.querySelectorAll('.github-city-total b, dl dd') ?? [])];
  const copies = figures.map(() => {
    const copy = document.createElement('span');
    copy.setAttribute('aria-hidden', 'true');
    copy.dataset['tally'] = '';
    return copy;
  });
  let shown = -1;
  let commits = 0;
  let fixes = 0;

  return (requested) => {
    const built = Math.min(merged.length, Math.max(0, Math.trunc(requested)));
    if (built === shown) return;
    const previous = Math.max(0, shown);
    const change = built < previous ? -1 : 1;
    for (const pull of merged.slice(Math.min(previous, built), Math.max(previous, built))) {
      commits += change * pull.commits;
      if (pull.category === FIX) fixes += change;
      adjustMonth(pull, change);
    }
    shown = built;
    const run = merged.length ? Math.floor((checks * built) / merged.length) : 0;
    const counting = built < merged.length;
    [built, commits, run, fixes].forEach((value, at) => {
      const copy = copies[at];
      if (!copy) return;
      if (!counting) {
        copy.remove();
        return;
      }
      copy.textContent = value.toLocaleString(locale);
      if (!copy.isConnected) figures[at]?.append(copy);
    });
    bars.forEach((bar, month) => {
      const count = counts[month] ?? 0;
      if (counting) bar.style.setProperty(SHARE_PROPERTY, String(count / busiest));
      else bar.style.removeProperty(SHARE_PROPERTY);
      bar.toggleAttribute('data-empty', !count);
    });
  };
}
