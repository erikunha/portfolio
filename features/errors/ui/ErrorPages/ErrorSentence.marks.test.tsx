import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { errorsContent } from '@/content/errors';
import { SITE_LOCALES } from '@/content/site-locale';
import { ErrorSentence } from './ErrorSentence';

const SENTENCES = SITE_LOCALES.flatMap((locale) => [
  { screen: '404', locale, parts: errorsContent[locale].notFound.sentence },
  { screen: '500', locale, parts: errorsContent[locale].serverError.sentence },
]);

describe.each(SENTENCES)('the marks of the $screen sentence, $locale', ({ parts }) => {
  it('flow inside their control, after the last word, and stay out of its name', () => {
    const { container } = render(<ErrorSentence parts={parts} onRetry={vi.fn()} />);
    const controls = [...container.querySelectorAll('.err-say')];

    expect(controls).toHaveLength(parts.length);
    for (const [index, { label, mark = '' }] of parts.entries()) {
      const control = controls[index] as HTMLElement;
      expect(control.textContent).toBe(`${label}${mark}`);
      expect(control).toHaveAccessibleName(label);
    }
  });
});
