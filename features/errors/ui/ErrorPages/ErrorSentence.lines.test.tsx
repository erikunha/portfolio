import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { errorsContent } from '@/content/errors';
import { SITE_LOCALES } from '@/content/site-locale';
import { ErrorSentence } from './ErrorSentence';

const linesOf = (paragraph: HTMLElement) =>
  paragraph.innerHTML.split(/<br\s*\/?>/).map((line) => {
    const holder = document.createElement('div');
    holder.innerHTML = line;
    return holder.textContent?.trim();
  });

describe.each(SITE_LOCALES)('the lines of the error sentence, %s', (locale) => {
  it.each(['notFound', 'serverError'] as const)(
    'starts a new line after the second way out of %s',
    (screenName) => {
      const parts = errorsContent[locale][screenName].sentence;
      render(<ErrorSentence parts={parts} />);

      const lines = linesOf(screen.getByRole('paragraph'));

      expect(lines).toHaveLength(2);
      expect(lines[0]).toContain(parts[1]?.label);
      expect(lines[1]).toContain(parts[2]?.label);
    },
  );
});
