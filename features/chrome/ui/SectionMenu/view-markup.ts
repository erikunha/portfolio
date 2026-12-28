import { siteNavChrome } from '@/content/navigation';
import {
  type MeasuredRates,
  measuredLine,
  SECTION_MENU_COPY,
  SECTION_MENU_LINES,
} from '@/content/section-menu';
import { stripTile, windowShot } from '@/content/section-shot';
import type { SiteLocale } from '@/content/site-locale';

const DESKTOP_MEDIA = '(min-width: 48rem)';
const WIDE_WINDOW_MEDIA = '(min-width: 64rem)';
const ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
};

const text = (value: string) => value.replace(/[&<>"]/g, (mark) => ESCAPES[mark] ?? mark);

export function menuViewMarkup(
  locale: SiteLocale,
  rates: MeasuredRates | null = null,
  prefix = 'none',
): string {
  const copy = SECTION_MENU_COPY[locale];
  const { stops } = siteNavChrome(locale);
  const each = (part: (stop: (typeof stops)[number], marks: string) => string) =>
    stops
      .map((stop, index) => part(stop, `data-sec="${stop.id}"${index === 0 ? ' data-on' : ''}`))
      .join('');

  const shots = each(({ id, label, href }, marks) => {
    const phone = windowShot({ prefix, locale }, id, 'phone');
    const desktop = windowShot({ prefix, locale }, id, 'desktop');
    return `<a class="wm-shot" href="${href}" tabindex="-1" aria-hidden="true" ${marks}><span class="wm-chrome"><span class="wm-name">${text(label)}</span><span class="wm-path">${href}</span></span><span class="wm-screen"><span class="wm-wait" aria-hidden="true">${text(label)}</span><picture><source media="${WIDE_WINDOW_MEDIA}" srcset="${desktop.src}" width="${desktop.width}" height="${desktop.height}"><img src="${phone.src}" width="${phone.width}" height="${phone.height}" alt="" loading="lazy" decoding="async"></picture></span></a>`;
  });
  const state = `<span class="wm-state"><span class="wm-state-here">${text(copy.youAreHere)}</span><span class="wm-state-preview">${text(copy.preview)}</span><span class="wm-state-tap">${text(copy.tapToGo)}</span></span>`;
  const sentence = (id: string) =>
    id === 'sec-live-metrics' && rates
      ? measuredLine(locale, rates)
      : (SECTION_MENU_LINES[id]?.[locale] ?? '');
  const lines = each(({ id }, marks) => `<span ${marks}>${text(sentence(id))}</span>`);
  const clips = each(({ id, href }, marks) => {
    const tile = stripTile({ prefix, locale }, id, 'desktop');
    return `<a class="wm-clip" href="${href}" tabindex="-1" aria-hidden="true" style="--wm-share:${tile.height}" ${marks}><picture><source media="${DESKTOP_MEDIA}" srcset="${tile.src}"><img alt="" loading="lazy" decoding="async" fetchpriority="low"></picture><span class="wm-you">${text(copy.youAreHere)}</span></a>`;
  });

  return `<div class="wm-view">${shots}${state}</div><p class="wm-line">${lines}</p><div class="wm-strip"><p>${text(copy.wholePage)}</p><div class="wm-clips">${clips}</div></div>`;
}
