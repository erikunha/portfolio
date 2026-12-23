import { describe, expect, it } from 'vitest';
import { keepTail, splitPeriods, splitTail } from './keep-tail';

const NBSP = ' ';

describe('keepTail', () => {
  it('joins a short last word to the word before it', () => {
    expect(keepTail('IELTS General Training · C1 · 2023')).toBe(
      `IELTS General Training · C1${NBSP}·${NBSP}2023`,
    );
  });

  it('joins a level in parentheses to its language', () => {
    expect(keepTail('PT-BR (native) · EN (C1) · ES (B1) · FR (A2)')).toBe(
      `PT-BR (native) · EN (C1) · ES (B1) · FR${NBSP}(A2)`,
    );
  });

  it('keeps a trailing year with the separator and the word before the separator', () => {
    expect(keepTail('Certified · certificates.dev · 2024')).toBe(
      `Certified · certificates.dev${NBSP}·${NBSP}2024`,
    );
  });

  it('joins the closing word of a sentence to the word before it', () => {
    expect(keepTail('Built the shared form library for the Nx.')).toBe(
      `Built the shared form library for the${NBSP}Nx.`,
    );
  });

  it('leaves a long last word alone, so a long run can still wrap', () => {
    const text = 'Contact me at erikhenriquealvescunha@gmail.com';
    expect(keepTail(text)).toBe(text);
  });

  it('leaves a single word and an empty string unchanged', () => {
    expect(keepTail('atual')).toBe('atual');
    expect(keepTail('')).toBe('');
  });

  it('does not change the words, only the one space before the last one', () => {
    const text = 'jun/2026 - atual';
    expect(keepTail(text).replaceAll(NBSP, ' ')).toBe(text);
  });
});

describe('splitTail', () => {
  it('returns the words that stay together as the tail', () => {
    expect(splitTail('Certified · certificates.dev · 2024')).toEqual({
      head: 'Certified ·',
      tail: 'certificates.dev · 2024',
    });
  });

  it('returns an empty tail when the last word is long or alone', () => {
    expect(splitTail('Contact erikhenriquealvescunha@gmail.com')).toEqual({
      head: 'Contact erikhenriquealvescunha@gmail.com',
      tail: '',
    });
    expect(splitTail('atual').tail).toBe('');
  });
});

describe('splitTail separators', () => {
  it.each([
    ['ano 2024', { head: '', tail: 'ano 2024' }],
    ['alpha beta C++ 2024', { head: 'alpha beta', tail: 'C++ 2024' }],
    ['alpha beta (core) 2024', { head: 'alpha beta', tail: '(core) 2024' }],
    ['alpha beta -- 2024', { head: 'alpha', tail: 'beta -- 2024' }],
  ])('splits %s', (text, parts) => {
    expect(splitTail(text)).toEqual(parts);
  });
});

describe('splitPeriods', () => {
  const plain = (text: string) => ({ text, period: false });
  const period = (text: string) => ({ text, period: true });

  it.each([
    ['2019-2021', [period('2019-2021')]],
    ['Acme 2019-2021', [period('Acme 2019-2021')]],
    [
      'Senior Engineer \u00b7 2019-2021 remote',
      [plain('Senior '), period('Engineer \u00b7 2019-2021'), plain(' remote')],
    ],
    [
      'Lead 2019-2021 and 2022-2024',
      [period('Lead 2019-2021'), plain(' '), period('and 2022-2024')],
    ],
    ['pages 12-34 of 1-2024', [plain('pages 12-34 of 1-2024')]],
    ['since 2019-21', [plain('since 2019-21')]],
    ['', []],
  ])('marks the year ranges of "%s"', (text, spans) => {
    expect(splitPeriods(text)).toEqual(spans);
  });
});
