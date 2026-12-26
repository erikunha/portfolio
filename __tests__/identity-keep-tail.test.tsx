import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import CvPageEn from '@/app/(en)/cv/page';
import SummaryPageEn from '@/app/(en)/summary/page';
import CvPagePt from '@/app/(pt)/pt/cv/page';
import SummaryPagePt from '@/app/(pt)/pt/summary/page';
import { aboutContent } from '@/content/about';
import { SITE_LOCALE } from '@/content/site-locale';
import { About } from '@/features/home/about/ui/About';

const TAIL_WORDS = 2;
const SHORT_TAIL_MAX_CHARS = 8;
const PAGES = [
  { name: 'cv', locale: SITE_LOCALE.en, page: CvPageEn },
  { name: 'cv', locale: SITE_LOCALE.pt, page: CvPagePt },
  { name: 'summary', locale: SITE_LOCALE.en, page: SummaryPageEn },
  { name: 'summary', locale: SITE_LOCALE.pt, page: SummaryPagePt },
] as const;

function parse(markup: string): Document {
  return new DOMParser().parseFromString(markup, 'text/html');
}

describe('the role line of the reading views', () => {
  for (const { name, locale, page } of PAGES) {
    it(`${locale} ${name}: a short last word stays with the word before it`, () => {
      const role = parse(renderToStaticMarkup(page())).querySelector('.reading-role');
      const tail = role?.querySelector('.keep-together');
      const kept = tail?.textContent ?? '';
      const last = role?.textContent?.split(' ').at(-1) ?? '';
      if (last.length > SHORT_TAIL_MAX_CHARS) {
        expect(tail, `"${role?.textContent}" ends on a long word`).toBeNull();
        return;
      }
      expect(kept.split(' ').length).toBeGreaterThanOrEqual(TAIL_WORDS);
      expect(role?.textContent?.endsWith(kept)).toBe(true);
    });
  }
});

describe('the About prose', () => {
  for (const locale of Object.values(SITE_LOCALE)) {
    it(`${locale}: every bullet keeps its last two words together`, () => {
      const prose = parse(renderToStaticMarkup(<About locale={locale} />));
      const lines = [...prose.querySelectorAll('.ab-prose p')];
      const written = aboutContent[locale].whoami.details;
      expect(lines.length).toBeGreaterThan(written.length);
      for (const line of lines) {
        const words = (line.textContent ?? '').split(' ');
        const last = words.at(-1) ?? '';
        const tail = line.querySelector('.keep-together');
        if (last.length > SHORT_TAIL_MAX_CHARS) {
          expect(tail, `"${line.textContent}" ends on a long word`).toBeNull();
          continue;
        }
        expect(tail, `"${line.textContent}" keeps a tail`).not.toBeNull();
        expect(line.textContent?.endsWith(tail?.textContent ?? '\u0000')).toBe(true);
      }
    });
  }
});
