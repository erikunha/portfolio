import { afterEach, describe, expect, it, vi } from 'vitest';
import { cardDay } from './card-day';

afterEach(() => vi.unstubAllEnvs());

describe('city card day', () => {
  it('writes day and month in the language of the page, also west of UTC', () => {
    vi.stubEnv('TZ', 'America/Sao_Paulo');
    expect(cardDay('en-US', '2026-05-01', '2026-12-26')).toBe('May 1');
    expect(cardDay('pt-BR', '2026-05-01', '2026-12-26')).toBe('1 mai');
    expect(cardDay('en-US', '2026-12-26', '2026-12-26')).toBe('Dec 26');
    expect(cardDay('pt-BR', '2026-12-26', '2026-12-26')).toBe('26 dez');
    expect(cardDay('pt-BR', '2026-12-31', '2027-01-02')).toBe('31 dez 2026');
  });

  it('adds the year once the data is from another one', () => {
    expect(cardDay('en-US', '2026-12-31', '2027-01-02')).toBe('Dec 31, 2026');
    expect(cardDay('en-US', '2027-01-02', '2027-01-02')).toBe('Jan 2');
  });
});
