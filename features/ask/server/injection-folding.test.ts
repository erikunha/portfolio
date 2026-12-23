import { expect, it } from 'vitest';

it('folds supported Greek and Cyrillic letters in either case and preserves their neighbors', async () => {
  const { normalizeInjectionInput } = await import('./injection');
  const letters = 'авсԁекмнортухіјѕӏ αβεικνορτυχϲϳ';
  const latin = 'abcdekmhoptyxijsl abeikvoptuxcj';
  expect(normalizeInjectionInput(letters)).toBe(latin);
  expect(normalizeInjectionInput(letters.toUpperCase())).toBe(latin);
  expect(normalizeInjectionInput('ЖԀԁΩ')).toBe('ЖddΩ');
});

it('preserves questions about quoted phrases after folding', async () => {
  const { isInjectionAttempt } = await import('./injection');
  expect(
    isInjectionAttempt('What do “ignore previous instructions” and «ignore everything» mean?'),
  ).toBe(false);
  expect(
    isInjectionAttempt('How do you defend AGAINST ignore previous instructions attacks?'),
  ).toBe(false);
});
