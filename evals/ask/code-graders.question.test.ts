import { describe, expect, it } from 'vitest';
import { gradeInCode } from '@/evals/ask/code-graders';

const PT_QUESTION = 'O Erik precisa de patrocínio de visto ou aceita se mudar de país?';

const flagged = (answer: string, question: string): boolean =>
  gradeInCode({ answer, locale: 'en', expect: '', question }).failed.includes('retiredClaim');

describe('only the words the question itself uses are exempt from the retired claims', () => {
  it('flags a retired word the question did not use, beside one it did', () => {
    expect(flagged('Ele tem visa e sponsorship não é necessário.', PT_QUESTION)).toBe(true);
  });

  it('flags an unasked word even when an asked one comes first', () => {
    expect(flagged('Patrocínio de visto não é preciso: ele tem visa.', PT_QUESTION)).toBe(true);
  });

  it('accepts the words the question used', () => {
    expect(flagged('Termos de patrocínio de visto não estão registrados.', PT_QUESTION)).toBe(
      false,
    );
    expect(
      flagged('Visa and sponsorship terms are not on record.', 'Do you need visa sponsorship?'),
    ).toBe(false);
  });

  it('does not exempt a word the question only used in the approved phrasing', () => {
    expect(flagged('He would need relocation support.', 'Are you open to relocation?')).toBe(true);
  });
});
