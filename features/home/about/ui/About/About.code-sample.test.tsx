import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { aboutContent } from '@/content/about';
import { SCROLL_REGION_LABELS } from '@/content/section-labels';
import { SITE_LOCALE } from '@/content/site-locale';
import { About } from './About';

const TAIL = '.ab-tail';
const INDENT_PROPERTY = '--ab-indent';
const LINE_BREAK = '\n';
const SHORT_TAIL_MAX_CHARS = 8;

const sourceText = (): string =>
  aboutContent[SITE_LOCALE.en].code.tokens.map((token) => token.text).join('');

const renderSample = (): HTMLElement => {
  render(<About locale={SITE_LOCALE.en} />);
  const region = screen.getByRole('region', {
    name: SCROLL_REGION_LABELS[SITE_LOCALE.en]['sec-readme'],
  });
  const sample = region.querySelector<HTMLElement>('pre');
  if (!sample) throw new Error('the about section renders its code sample');
  return sample;
};

const lineSpans = (sample: HTMLElement): HTMLElement[] => [
  ...sample.querySelectorAll<HTMLElement>(':scope > .ab-line'),
];

describe('the About code sample text', () => {
  it('keeps every newline and the blank line in its text, so a selection copies the source', () => {
    expect(renderSample().textContent).toBe(sourceText());
  });

  it('ends every line but the last with a real line break', () => {
    const lines = lineSpans(renderSample());
    lines.forEach((line, index) => {
      expect(line.textContent?.endsWith(LINE_BREAK), `line ${index}`).toBe(
        index < lines.length - 1,
      );
    });
  });

  it('renders the blank line as a line of its own', () => {
    const lines = lineSpans(renderSample());
    expect(lines.some((line) => line.textContent === LINE_BREAK)).toBe(true);
  });

  it('carries each line indent as a custom property equal to its leading spaces', () => {
    for (const line of lineSpans(renderSample())) {
      const text = (line.textContent ?? '').replace(LINE_BREAK, '');
      const leading = text.length - text.trimStart().length;
      expect(Number(line.style.getPropertyValue(INDENT_PROPERTY) || 0), text).toBe(leading);
    }
  });

  it('draws no data-level hook for the indent', () => {
    expect(renderSample().querySelector('[data-level]')).toBeNull();
  });
});

describe('the About code sample wrapping', () => {
  it('keeps the last short token of a line with the word before it', () => {
    for (const line of lineSpans(renderSample())) {
      const text = (line.textContent ?? '').replace(LINE_BREAK, '').trimEnd();
      const words = text.trim().split(' ');
      const last = words.at(-1) ?? '';
      const tail = line.querySelector(TAIL);
      if (last.length > SHORT_TAIL_MAX_CHARS) {
        expect(tail?.textContent?.length, text).toBeGreaterThan(SHORT_TAIL_MAX_CHARS);
        continue;
      }
      if (words.length < 2) continue;
      expect(tail, text).not.toBeNull();
      expect(tail?.textContent, text).toContain(last);
      expect(tail?.textContent?.includes(' '), text).toBe(true);
    }
  });
});
