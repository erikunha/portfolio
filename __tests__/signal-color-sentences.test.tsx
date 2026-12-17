import { parse, type Rule } from 'postcss';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { readComponentsCss } from '@/__tests__/helpers/components-css';
import { declValue } from '@/__tests__/helpers/css-rules';
import { SITE_LOCALE } from '@/content/site-locale';
import { ContactSection } from '@/features/contact/ui/ContactSection';
import { About } from '@/features/home/about/ui/About';
import { GitLogSection } from '@/features/home/career/ui/GitLogSection';
import { GuitarSection } from '@/features/home/guitar/ui/GuitarSection';
import { Hero } from '@/features/home/hero/ui/Hero';
import { ProjectsSection } from '@/features/home/projects/ui/ProjectsSection';
import { HottestTakesSection } from '@/features/home/takes/ui/HottestTakesSection';
import { CvPage } from '@/features/reading/ui/CvPage';
import { SummaryPage } from '@/features/reading/ui/SummaryPage';

vi.mock('next/cache', () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock('@/features/contact/ui/ContactForm', () => ({ ContactFormLazy: () => null }));
vi.mock('@/features/ask/ui/InteractiveShell', () => ({ InteractiveShellLazy: () => null }));

const SIGNAL_TOKENS: ReadonlySet<string> = new Set([
  'var(--color-accent)',
  'var(--color-signal-500)',
]);
const SENTENCE_WORDS = 4;
const WORD = /[A-Za-z]{2,}/;
const TERMINAL_STATUS_LINES: ReadonlySet<string> = new Set(['ctz-loading']);

function directText(element: Element): string {
  return Array.from(element.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .trim();
}

function isSentence(text: string): boolean {
  const words = text.split(/\s+/).filter((token) => WORD.test(token));
  return words.length >= SENTENCE_WORDS && text !== text.toUpperCase();
}

function sentenceClasses(document: Document): Set<string> {
  const classes = new Set<string>();
  for (const element of document.querySelectorAll('[class]')) {
    if (!isSentence(directText(element)) || element.closest('h1,h2,h3,h4,h5,h6,[role="heading"]'))
      continue;
    for (const name of element.classList) {
      if (!TERMINAL_STATUS_LINES.has(name)) {
        classes.add(name);
      }
    }
  }
  return classes;
}

function subjectClasses(rule: Rule): string[] {
  return rule.selector.split(',').flatMap((selector) => {
    const subject =
      selector
        .trim()
        .split(/[\s>+~]+/)
        .pop() ?? '';
    return Array.from(subject.matchAll(/\.([\w-]+)/g), (match) => match[1] ?? '');
  });
}

describe('sentence text never uses the signal colour', () => {
  it('colours every class that carries a sentence with the body token, not --color-accent', async () => {
    const sections = [
      Hero,
      About,
      ProjectsSection,
      GitLogSection,
      HottestTakesSection,
      GuitarSection,
      ContactSection,
    ];
    const pages = [CvPage, SummaryPage];
    const markup = [...sections, ...pages]
      .flatMap((Component) =>
        Object.values(SITE_LOCALE).map((locale) =>
          renderToStaticMarkup(createElement(Component, { locale })),
        ),
      )
      .join('');
    const sentences = sentenceClasses(new DOMParser().parseFromString(markup, 'text/html'));

    const offenders: string[] = [];
    parse(readComponentsCss()).walkRules((rule) => {
      if (!SIGNAL_TOKENS.has(declValue(rule, 'color') ?? '')) return;
      for (const name of subjectClasses(rule)) {
        if (sentences.has(name)) offenders.push(`.${name}`);
      }
    });
    expect(
      [...new Set(offenders)].sort(),
      'the design reserves the signal green for headings, accents and large text (it passes contrast at 15.38:1, the rule is visual); use var(--color-text) for sentences',
    ).toEqual([]);
  });
});
