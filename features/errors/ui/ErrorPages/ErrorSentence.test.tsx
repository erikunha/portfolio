import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ErrorSentencePart } from '@/content/errors.schema';
import { setupUser } from '@/tests/support/user';
import { ErrorSentence } from './ErrorSentence';

const PARTS: ErrorSentencePart[] = [
  { label: 'Try again', mark: ',', gap: ' ' },
  { label: 'open my CV', href: '/cv', gap: ' or ' },
  { label: 'go home', href: '/', mark: '.' },
];

const action = (name: string) =>
  screen.getByRole(name === 'Try again' ? 'button' : 'link', { name });

describe('the error page sentence', () => {
  it('reads as one sentence, each mark kept with the words before it', () => {
    render(<ErrorSentence parts={PARTS} />);

    expect(action('Try again').closest('p')?.textContent).toBe('Try again, open my CV or go home.');
    expect(
      ['Try again', 'open my CV', 'go home'].map((name) => action(name).parentElement?.textContent),
    ).toEqual(['Try again,', 'open my CV', 'go home.']);
  });

  it('marks the first way out, and only that one, as the lead', () => {
    render(<ErrorSentence parts={PARTS} />);

    expect(
      ['Try again', 'open my CV', 'go home'].map((name) =>
        action(name).classList.contains('err-say-lead'),
      ),
    ).toEqual([true, false, false]);
  });

  it('links each place and retries from the button', async () => {
    const user = setupUser();
    const onRetry = vi.fn();
    render(<ErrorSentence parts={PARTS} onRetry={onRetry} />);

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: 'open my CV' })).toHaveAttribute('href', '/cv');
    expect(screen.getByRole('link', { name: 'go home' })).toHaveAttribute('href', '/');
  });
});
