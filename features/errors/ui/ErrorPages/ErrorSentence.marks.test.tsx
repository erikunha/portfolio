import { render, screen } from '@testing-library/react';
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
    render(<ErrorSentence parts={parts} onRetry={vi.fn()} />);

    for (const { label, href, mark = '' } of parts) {
      const control = screen.getByRole(href ? 'link' : 'button', { name: label });
      expect(control.textContent).toBe(`${label}${mark}`);
    }
  });
});
