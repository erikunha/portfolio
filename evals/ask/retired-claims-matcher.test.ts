import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Phrase, RETIRED_CLAIMS, stated, withheldHits, wordDigest } from './retired-claims';

const hashed = vi.hoisted((): string[] => []);

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>();
  const recording = (algorithm: string) => {
    const hash = real.createHash(algorithm);
    return {
      update: (input: string) => {
        hashed.push(input);
        return hash.update(input);
      },
    };
  };
  return { ...real, default: { ...real, createHash: recording }, createHash: recording };
});

beforeEach(() => {
  hashed.length = 0;
});

type Slot = Phrase['slots'][number];
type Case = [text: string, hits: string[]];

const of = (...words: string[]): string[] => words.map(wordDigest);

const one = (at: Slot['at'], word: string, accents?: Phrase['accents']): Phrase => ({
  slots: [{ at, oneOf: of(word) }],
  ...(accents && { accents }),
});

const read = (phrases: () => Phrase[], cases: Case[]) =>
  expect(cases.map(([text]) => [text, withheldHits(phrases(), text)])).toEqual(cases);

describe('a word digest', () => {
  it('is the SHA-256 of the prefixed word in lower case and without accents', () => {
    const made = createHash('sha256').update('retired-claim:vorlat').digest('hex');
    expect(wordDigest('V\u00d3rlat')).toBe(made);
  });
});

describe('where in a word a part is looked for', () => {
  const text = 'zorp xzorp zorpx xzorpx';

  it.each<[Slot['at'], string[]]>([
    ['whole', ['zorp']],
    ['start', ['zorp', 'zorp']],
    ['end', ['zorp', 'zorp']],
    ['inside', ['zorp', 'zorp', 'zorp', 'zorp']],
  ])('%s', (at, hits) => {
    read(() => [one(at, 'zorp')], [[text, hits]]);
  });

  it('finds a part at the start only at the start, and at the end only at the end', () => {
    read(() => [one('start', 'zorp')], [['xzorp', []]]);
    read(() => [one('end', 'zorp')], [['zorpx', []]]);
  });

  it('reads a part of four letters but none of three, unless it is the whole word', () => {
    read(
      () => [one('inside', 'zor')],
      [
        ['xzorx', []],
        ['zor', []],
      ],
    );
    read(() => [one('whole', 'zo')], [['a zo', ['zo']]]);
    read(() => [one('start', 'zor')], [['zor', []]]);
    read(() => [one('end', 'zor')], [['zor', []]]);
  });

  it('reads a part of 32 letters but none of 33, unless it is the whole word', () => {
    const longest = 'q'.repeat(31).concat('z');
    const tooLong = `k${longest}`;
    read(() => [one('inside', longest)], [[`ab${longest}cd`, [longest]]]);
    read(() => [one('inside', tooLong)], [[`ab${tooLong}cd`, []]]);
    read(() => [one('whole', tooLong)], [[tooLong, [tooLong]]]);
  });
});

describe('accents', () => {
  const folded = () => [one('inside', 'zorpil')];
  const kept = () => [one('inside', 'zorpil', 'kept')];

  it('folds them away unless the phrase keeps them', () => {
    read(folded, [['XZ\u00d3RPIL', ['z\u00f3rpil']]]);
    read(kept, [
      ['z\u00f3rpil', []],
      ['ZORPIL', ['zorpil']],
    ]);
  });

  it('answers each phrase its own way for the same word, in either order', () => {
    const word = 'z\u00f3rpilq';
    expect(withheldHits(folded(), word)).toEqual(['z\u00f3rpil']);
    expect(withheldHits(kept(), word)).toEqual([]);
    const other = 'z\u00f3rpilw';
    expect(withheldHits(kept(), other)).toEqual([]);
    expect(withheldHits(folded(), other)).toEqual(['z\u00f3rpil']);
  });

  it('answers each phrase its own way even when two of them share a slot', () => {
    const slot: Slot = { at: 'inside', oneOf: of('zorpil') };
    const word = 'z\u00f3rpile';
    expect(withheldHits([{ slots: [slot] }], word)).toEqual(['z\u00f3rpil']);
    expect(withheldHits([{ slots: [slot], accents: 'kept' }], word)).toEqual([]);
  });

  it('reads an accent typed as a separate mark as the same letter', () => {
    const text = 'e\u0301zorpil zo\u0301rpil zorpil\u0301 ate\u0301 quimbar';
    const phrases = [
      one('inside', 'zorpil'),
      one('whole', 'ezorpil'),
      one('inside', 'zorpil', 'kept'),
      one('whole', 'ate', 'kept'),
    ];
    expect(withheldHits(phrases, text.normalize('NFD'))).toEqual(
      withheldHits(phrases, text.normalize('NFC')),
    );
    read(folded, [['zorpil\u0301', ['zorpi\u013a']]]);
    read(kept, [['zorpil\u0301', []]]);
  });

  it('cuts the text where the part is when one letter unfolds into several', () => {
    read(() => [one('inside', 'ζορπιλ')], [['\uac00ζορπιλx\u0302', ['ζορπιλ']]]);
    read(() => [one('inside', 'ζο\uac00πι')], [['ξζο\uac00πι', ['ζο\uac00πι']]]);
    read(() => [one('inside', 'ζορπιλ', 'kept')], [['\u0130ζορπιλ', ['ζορπιλ']]]);
  });
});

describe('a word that is allowed', () => {
  const phrases = (): Phrase[] => [
    { slots: [{ at: 'inside', oneOf: of('zorpil'), unless: of('zorpilate') }] },
  ];

  it('excuses only the part it starts at', () => {
    read(phrases, [
      ['zorpilates', []],
      ['zorpilxzorpilate', ['zorpil']],
      ['zorpilatexzorpil', ['zorpil']],
    ]);
  });
});

describe('the words of a phrase', () => {
  it('are joined when the phrase does not say how they follow', () => {
    const phrase: Phrase = {
      slots: [
        { at: 'whole', oneOf: of('quimbar') },
        { at: 'whole', oneOf: of('flendo') },
      ],
    };
    read(
      () => [phrase],
      [
        ['a quimbar \u2013 flendo', ['quimbar \u2013 flendo']],
        ['a quimbar and flendo', []],
      ],
    );
  });

  it('are not looked for after a first word that the text does not have', () => {
    const later = of('flendo');
    const asked = vi.spyOn(later, 'includes');
    const phrase: Phrase = {
      slots: [
        { at: 'whole', oneOf: of('quimbar') },
        { at: 'whole', oneOf: later },
      ],
    };
    expect(withheldHits([phrase], 'no such word, only flendo')).toEqual([]);
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('the ways a text splits into words', () => {
  it.each<[split: string, text: string, word: string, hit: string]>([
    ['a run of letters in any alphabet', 'a V\u00f3rlatKey', 'vorlatkey', 'v\u00f3rlatkey'],
    ['capitals before a capitalised word', 'the QZXVorlat', 'qzx', 'qzx'],
    ['a capitalised word after capitals', 'the QZXVorlat', 'vorlat', 'vorlat'],
    ['camel case', 'theVorlatKey', 'vorlat', 'vorlat'],
    ['digits', 'vorlat22 here', 'vorlat22', 'vorlat22'],
    ['plain letters beside accented ones', '\u00e9vorlat', 'vorlat', 'vorlat'],
  ])('reads %s', (_, text, word, hit) => {
    read(() => [one('whole', word)], [[text, [hit]]]);
  });
});

describe('the hits', () => {
  it('come once each, in the order of the text', () => {
    read(
      () => [one('whole', 'flendo'), one('inside', 'quimbar'), one('start', 'quimbar')],
      [['Quimbar, FLENDO, quimbar', ['quimbar', 'flendo', 'quimbar']]],
    );
  });

  it('of a stated claim are every match, in lower case', () => {
    const claim = stated('zorp', /zorp\b/i, 'a reason');
    expect(claim.hits('ZORP, Zorp and zorps')).toEqual(['zorp', 'zorp']);
  });
});

describe('the work of matching', () => {
  it('hashes each part once, in whichever words it turns up', () => {
    const look = () => [one('inside', 'nothing')];
    const phrases = look();
    hashed.length = 0;
    withheldHits(phrases, 'abcglorpim glorpimxyz');
    withheldHits(phrases, 'glorpimxyz');
    expect(hashed.length).toBeGreaterThan(0);
    expect(hashed.length).toBe(new Set(hashed).size);
  });

  it('looks a word up once for a list of phrases, however often it comes back', () => {
    const phrases = [one('whole', 'vorlat')];
    withheldHits(phrases, 'vorlat quimbar');
    const looked = vi.spyOn(Set.prototype, 'has');
    const hits = withheldHits(phrases, 'quimbar vorlat vorlat');
    const lookups = looked.mock.calls.length;
    looked.mockRestore();
    expect({ hits, lookups }).toEqual({ hits: ['vorlat', 'vorlat'], lookups: 0 });
  });

  it('folds a word by its letters, not again for each of its parts', () => {
    const word = 'mnbvcxzlkjhgfdsapoiuytrewq';
    const phrase = one('inside', 'nothing');
    const normalize = vi.spyOn(String.prototype, 'normalize');
    withheldHits([phrase], word);
    const folds = normalize.mock.calls.filter(([form]) => form === 'NFD').length;
    normalize.mockRestore();
    expect(folds).toBeLessThanOrEqual(word.length + 1);
  });
});

describe('the list of retired claims', () => {
  it('names each claim once', () => {
    const names = RETIRED_CLAIMS.map(({ name }) => name);
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
    expect(names.filter((name) => name !== name.trim() || name === '')).toEqual([]);
  });

  it('gives each a reason a person can act on when it fails', () => {
    const tooShort = RETIRED_CLAIMS.filter(
      ({ reason }) => reason !== reason.trim() || reason.split(/\s+/).length < 4,
    ).map(({ name }) => name);
    expect(tooShort).toEqual([]);
  });
});
