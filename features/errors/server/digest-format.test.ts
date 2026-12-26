import { beforeEach, describe, expect, it } from 'vitest';
import type { FingerprintTotal } from './digest-store';

const DAY = '2026-11-17';
const UNAVAILABLE = '(message unavailable)';
const NO_EXTRAS = { taggedCount: 0, cappedSources: [], truncatedAfterPages: undefined };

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

const LINK_SUFFIXES = [
  'com net org edu gov biz io dev app ai xyz tv cc gg ly cloud tech online shop example invalid',
  'localhost ru cn tk ml ga cf gq uk de fr br jp kr nl eu ws su pw',
].flatMap((row) => row.split(' '));

let format: typeof import('./digest-format');

beforeEach(async () => {
  format = await import('./digest-format');
});

describe('what a stored record puts in the mail', () => {
  it('carries no link in any spelling and folds the rest into one line', () => {
    for (const suffix of LINK_SUFFIXES) {
      expect(format.messageOf({ message: `open WWW.Evil.${suffix.toUpperCase()} now` })).toBe(
        'open <url> now',
      );
    }
    expect(
      format.messageOf({
        message: 'a.com\n\n and b.net blocked CHROME-EXTENSION://abcdefgh/inject.js',
      }),
    ).toBe('<url> and <url> blocked <url>');
    expect(format.messageOf('not json')).toBe(UNAVAILABLE);
  });
});

describe('messageOf', () => {
  it('reads the message of a record stored as a JSON string', () => {
    expect(format.messageOf(JSON.stringify({ message: 'x is undefined' }))).toBe('x is undefined');
  });

  it.each([null, undefined, 5, true, '5', 'not json', {}, { message: 7 }])(
    'says the message is unavailable for the record %j',
    (record) => {
      expect(format.messageOf(record)).toBe(UNAVAILABLE);
    },
  );

  it('folds a message into one line and cuts it to 160 characters', () => {
    expect(format.messageOf({ message: '  first\n\n\tsecond  ' })).toBe('first second');
    expect(format.messageOf({ message: 'a'.repeat(500) })).toHaveLength(160);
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
    ['a local file', 'cannot read file:///srv/jane/cv.pdf now', 'cannot read <url> now'],
  ])('hides %s', (_name, message, expected) => {
    expect(format.messageOf({ message })).toBe(expected);
  });

  it.each([
    'bit.ly/3xYz',
    'discord.gg/invite',
    'loja.example.com.br/pix',
    'premio.tk',
    'login.banco.ru',
    'attacker.io:8080',
  ])('hides the link %s written without a scheme', (link) => {
    expect(format.messageOf({ message: `open ${link} now` })).toBe('open <url> now');
  });

  it.each(['Failed to fetch the resource.', 'Render failed. Try again.'])(
    'does not mistake the end of a sentence for a link: %s',
    (message) => {
      expect(format.messageOf({ message })).toBe(message);
    },
  );
});

describe('digestSubject', () => {
  it('counts the fingerprints it lists', () => {
    expect(format.digestSubject(DAY, 3)).toContain(`3 error fingerprints for ${DAY}`);
  });

  it('announces the report cap when it lists none', () => {
    expect(format.digestSubject(DAY, 0)).toContain(`cap reached for ${DAY}`);
  });
});

describe('digestText', () => {
  it('has a heading, a blank line and one line per fingerprint when nothing else applies', () => {
    const listed = total('f1', 4, { releases: new Set(['r2', 'r1']) });
    expect(format.digestText(DAY, [listed], NO_EXTRAS).split('\n')).toEqual([
      expect.stringContaining(DAY),
      '',
      'f1  4x  new  [r1,r2]  boom',
    ]);
  });

  it('defuses a release that a sender chose, so the mail holds no link', () => {
    const releases = new Set(['evil.example', 'https://evil.example/x', 'abc1234']);

    const text = format.digestText(DAY, [total('f1', 4, { releases })], NO_EXTRAS);

    expect(text).toContain('f1  4x  new  [abc1234,<url>,<url>]  boom');
  });

  it('says a known fingerprint is listed for passing the threshold', () => {
    const text = format.digestText(DAY, [total('f1', 31, { isNew: false })], NO_EXTRAS);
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
    const body = format.digestText(DAY, flagged, NO_EXTRAS).split('\n').slice(2);
    expect(body.slice(0, 25).map((line) => line.split('  ')[0])).toEqual(
      Array.from({ length: 25 }, (_unused, rank) => `f${size - rank}`),
    );
    expect(body.slice(25)).toEqual(overflow);
  });

  it('lists a server fingerprint in its own block ahead of 30 noisier client ones', () => {
    const noisy = Array.from({ length: 30 }, (_unused, index) => total(`f${index}`, 100));

    const lines = format.digestText(DAY, [...noisy, total('srv-a1', 1)], NO_EXTRAS).split('\n');

    expect(lines.slice(0, 5)).toEqual([
      `Server error fingerprints for ${DAY} (UTC).`,
      '',
      'srv-a1  1x  new  [r1]  boom',
      '',
      expect.stringContaining(`Client error fingerprints for ${DAY}`),
    ]);
    expect(lines.slice(6)).toHaveLength(26);
    expect(lines.at(-1)).toBe('and 5 more fingerprints');
  });

  it('gives the server block 25 lines of its own', () => {
    const server = Array.from({ length: 27 }, (_unused, index) => total(`srv-${index}`, 1));

    const lines = format.digestText(DAY, [...server, total('f1', 4)], NO_EXTRAS).split('\n');

    expect(lines.filter((line) => line.startsWith('srv-'))).toHaveLength(25);
    expect(lines).toContain('and 2 more fingerprints');
    expect(lines).toContain('f1  4x  new  [r1]  boom');
  });

  it('explains after the list what was left out of it and why it may be partial', () => {
    const text = format.digestText(DAY, [total('f1', 4)], {
      taggedCount: 3,
      cappedSources: ['client'],
      truncatedAfterPages: 50,
    });
    expect(text.split('\n').slice(3)).toEqual([
      expect.stringContaining('3 fingerprints from foreign stacks or crawlers'),
      expect.stringContaining(`cap for client errors was reached on ${DAY}`),
      '',
      expect.stringContaining('after 50 pages'),
    ]);
  });
});

describe('digestText report caps', () => {
  const capLines = (cappedSources: readonly ('client' | 'server')[]) =>
    format
      .digestText(DAY, [], { ...NO_EXTRAS, cappedSources })
      .split('\n')
      .filter((line) => line.includes('daily report cap'));

  it('names the server cap without blaming the client one', () => {
    expect(capLines(['server'])).toEqual([
      expect.stringContaining(`cap for server errors was reached on ${DAY}`),
    ]);
  });

  it('gives each reached cap its own line', () => {
    expect(capLines(['client', 'server'])).toEqual([
      expect.stringContaining('for client errors'),
      expect.stringContaining('for server errors'),
    ]);
  });
});
