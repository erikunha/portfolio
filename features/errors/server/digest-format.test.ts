import { describe, expect, it } from 'vitest';
import { digestSubject, digestText, messageOf } from './digest-format';
import type { FingerprintTotal } from './digest-store';

const DAY = '2026-11-17';
const UNAVAILABLE = '(message unavailable)';
const NO_EXTRAS = { taggedCount: 0, capReached: false, truncatedAfterPages: undefined };

function total(
  fingerprint: string,
  count: number,
  extra: Partial<FingerprintTotal> = {},
): FingerprintTotal {
  return {
    fingerprint,
    message: 'boom',
    count,
    releases: new Set(['r1']),
    isNew: true,
    tagged: false,
    ...extra,
  };
}

const DATABASE_URL_WITH_LOGIN = Object.assign(new URL('postgres://db-host:5432/main'), {
  username: 'app',
  password: 'not-a-real-one',
}).href;

describe('messageOf', () => {
  it('reads the message of a record stored as a JSON string', () => {
    expect(messageOf(JSON.stringify({ message: 'x is undefined' }))).toBe('x is undefined');
  });

  it.each([null, undefined, 5, true, '5', 'not json', {}, { message: 7 }])(
    'says the message is unavailable for the record %j',
    (record) => {
      expect(messageOf(record)).toBe(UNAVAILABLE);
    },
  );

  it('folds a message into one line and cuts it to 160 characters', () => {
    expect(messageOf({ message: '  first\n\n\tsecond  ' })).toBe('first second');
    expect(messageOf({ message: 'a'.repeat(500) })).toHaveLength(160);
  });

  it.each([
    [
      'an IP address with a reset token',
      'GET http://10.0.0.5:3000/reset?token=abc123 failed',
      'GET <url> failed',
    ],
    [
      'a database URL with credentials',
      `connect ${DATABASE_URL_WITH_LOGIN} refused`,
      'connect <url> refused',
    ],
    [
      'an extension resource',
      'blocked chrome-extension://abcdefgh/inject.js here',
      'blocked <url> here',
    ],
    ['a local file', 'cannot read file:///Users/jane/cv.pdf now', 'cannot read <url> now'],
  ])('hides %s', (_name, message, expected) => {
    expect(messageOf({ message })).toBe(expected);
  });

  it.each([
    'bit.ly/3xYz',
    'discord.gg/invite',
    'loja.example.com.br/pix',
    'premio.tk',
    'login.banco.ru',
    'attacker.io:8080',
  ])('hides the link %s written without a scheme', (link) => {
    expect(messageOf({ message: `open ${link} now` })).toBe('open <url> now');
  });

  it.each(['Failed to fetch the resource.', 'Render failed. Try again.'])(
    'does not mistake the end of a sentence for a link: %s',
    (message) => {
      expect(messageOf({ message })).toBe(message);
    },
  );
});

describe('digestSubject', () => {
  it('counts the fingerprints it lists', () => {
    expect(digestSubject(DAY, 3)).toContain(`3 client error fingerprints for ${DAY}`);
  });

  it('announces the report cap when it lists none', () => {
    expect(digestSubject(DAY, 0)).toContain(`cap reached for ${DAY}`);
  });
});

describe('digestText', () => {
  it('has a heading, a blank line and one line per fingerprint when nothing else applies', () => {
    const listed = total('f1', 4, { releases: new Set(['r2', 'r1']) });
    expect(digestText(DAY, [listed], NO_EXTRAS).split('\n')).toEqual([
      expect.stringContaining(DAY),
      '',
      'f1  4x  new  [r1,r2]  boom',
    ]);
  });

  it('says a known fingerprint is listed for passing the threshold', () => {
    const text = digestText(DAY, [total('f1', 31, { isNew: false })], NO_EXTRAS);
    expect(text).toContain('f1  31x  over 20  [r1]  boom');
  });

  it.each([
    [25, []],
    [27, ['and 2 more fingerprints']],
  ])('lists the noisiest 25 of %i fingerprints first', (size, overflow) => {
    const flagged = Array.from({ length: size }, (_unused, index) => {
      const count = ((index * 7) % size) + 1;
      return total(`f${count}`, count);
    });
    const body = digestText(DAY, flagged, NO_EXTRAS).split('\n').slice(2);
    expect(body.slice(0, 25).map((line) => line.split('  ')[0])).toEqual(
      Array.from({ length: 25 }, (_unused, rank) => `f${size - rank}`),
    );
    expect(body.slice(25)).toEqual(overflow);
  });
});
