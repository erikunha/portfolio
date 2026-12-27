import { describe, expect, it, vi } from 'vitest';
import { DESCRIPTION_PHRASES, NAME_PHRASES, type Phrase, RETIRED_CLAIMS } from './retired-claims';

const standIns = vi.hoisted(() => new Map<string, string>());

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  const standingIn = (algorithm: string) => ({
    update: (input: string) => {
      const planted = standIns.get(input);
      return planted === undefined
        ? real.createHash(algorithm).update(input)
        : { digest: () => planted };
    },
  });
  return { ...real, default: { ...real, createHash: standingIn }, createHash: standingIn };
});

type Slot = Phrase['slots'][number];

const WITHHELD: [name: string, phrases: readonly Phrase[]][] = [
  ['withheld client name', NAME_PHRASES],
  ['withheld client description', DESCRIPTION_PHRASES],
];

const DIGEST = /^[0-9a-f]{64}$/;
const POSITIONS: Slot['at'][] = ['whole', 'start', 'end', 'inside'];
const GAPS: Slot['follows'][] = [undefined, 'joined', 'near'];
const ACCENT_RULES: Phrase['accents'][] = [undefined, 'kept'];
const LETTERS = 26;
const CODE_LENGTH = 3;

const phrases = WITHHELD.flatMap(([, list]) => [...list]);
const slots = phrases.flatMap((phrase): readonly Slot[] => phrase.slots);

const code = (index: number): string =>
  Array.from({ length: CODE_LENGTH }, (_, place) =>
    String.fromCharCode(97 + (Math.floor(index / LETTERS ** place) % LETTERS)),
  ).join('');

const words = new Map<string, string>();

const plant = (digest: string, word: string): void => {
  if (words.has(digest)) return;
  words.set(digest, word);
  standIns.set(`retired-claim:${word}`, digest);
};

slots
  .flatMap((slot) => slot.oneOf)
  .forEach((digest, index) => {
    plant(digest, `zq${code(index)}`);
  });
slots.forEach((slot) => {
  slot.unless?.forEach((digest, index) => {
    plant(digest, `${words.get(slot.oneOf[0] as string)}w${code(index)}`);
  });
});

const word = (digest: string | undefined): string => words.get(digest ?? '') ?? '';

const hitsOf = (name: string, text: string): string[] =>
  RETIRED_CLAIMS.find((claim) => claim.name === name)?.hits(text) ?? [];

const sentences = (phrase: Phrase): string[] =>
  phrase.slots.flatMap((slot, position) =>
    slot.oneOf.map((digest) =>
      phrase.slots
        .map((other, index) => word(index === position ? digest : other.oneOf[0]))
        .join(' '),
    ),
  );

const alone = new Set(
  phrases.flatMap((phrase) => (phrase.slots.length === 1 ? phrase.slots[0].oneOf : [])),
);

describe('the withheld word lists', () => {
  it('hold well formed digests in well formed rules', () => {
    expect(WITHHELD.filter(([, list]) => list.length === 0)).toEqual([]);
    expect(phrases.filter(({ accents }) => !ACCENT_RULES.includes(accents))).toEqual([]);
    expect(phrases.filter((phrase) => !phrase.slots?.length)).toEqual([]);
    expect(
      slots.filter(
        ({ at, follows, oneOf, unless }) =>
          !POSITIONS.includes(at) ||
          !GAPS.includes(follows) ||
          !oneOf?.length ||
          unless?.length === 0 ||
          ![...oneOf, ...(unless ?? [])].every((digest) => DIGEST.test(digest)),
      ),
    ).toEqual([]);
  });

  it.each(WITHHELD)('report every word listed for the %s', (name, list) => {
    const missed = list
      .flatMap(sentences)
      .filter((sentence) => !hitsOf(name, `a ${sentence} here`).includes(sentence));
    expect(missed).toEqual([]);
  });

  it('report no word that only counts beside others when it stands alone', () => {
    const partners = phrases
      .filter((phrase) => phrase.slots.length > 1)
      .flatMap((phrase) => phrase.slots.flatMap((slot) => slot.oneOf))
      .filter((digest) => !alone.has(digest));
    expect(partners.length).toBeGreaterThan(0);
    expect(
      partners.map(word).filter((one) => hitsOf('withheld client description', one).length > 0),
    ).toEqual([]);
  });
});

describe('the withheld client name', () => {
  const name = 'withheld client name';
  const rules = NAME_PHRASES.flatMap((phrase): readonly Slot[] => phrase.slots);

  it('is reported inside labels, branch keys, slugs and anchors', () => {
    const missed = rules
      .flatMap((slot) => slot.oneOf.map(word))
      .flatMap((one) => [`x${one}y`, `feat/${one}-42`, `#${one}_section`])
      .filter((text) => hitsOf(name, text).length === 0);
    expect(missed).toEqual([]);
  });

  it('is not reported in a word that only looks like it', () => {
    const lookalikes = rules.flatMap((slot) => [
      ...(slot.unless ?? []).map(word),
      ...slot.oneOf.map((digest) => word(digest).replace('z', '\u017a')),
    ]);
    expect(lookalikes.length).toBeGreaterThan(0);
    expect(lookalikes.filter((one) => hitsOf(name, one).length > 0)).toEqual([]);
  });
});

describe('the withheld client description', () => {
  it('is reported with or without its accents', () => {
    const missed = DESCRIPTION_PHRASES.flatMap(sentences).filter(
      (sentence) =>
        hitsOf('withheld client description', sentence.replaceAll('z', '\u017a')).length === 0,
    );
    expect(missed).toEqual([]);
  });
});
