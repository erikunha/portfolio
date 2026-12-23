import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import type { FingerprintInput } from '@/lib/errors/error-fingerprint';

const UUID = '3f2a9c1e-7bde-4a1f-b2cd-9e8f7a6b5c4d';
const HOST = 'https://erikunha.dev';
const DIGEST_CHARS = 16;
const MESSAGE_LIMIT = 200;

function digestOf(...material: string[]): string {
  return createHash('sha256').update(material.join('\n')).digest('hex').slice(0, DIGEST_CHARS);
}

function framed(frame: string, normalized: string): readonly [FingerprintInput, string] {
  return [{ message: 'm', stack: frame }, digestOf('m', normalized)];
}

function hashed(file: string, normalized: string): readonly [FingerprintInput, string] {
  return framed(`    at f (${HOST}/${file}:10:20)`, `at f (${normalized})`);
}

const ROWS: readonly (readonly [FingerprintInput, string])[] = [
  [{ message: '  Network\n\n   ERROR  ' }, digestOf('network error')],
  [{ message: `Session ${UUID} expired` }, digestOf('session <id> expired')],
  [{ message: 'commit deadbeefcafe is missing' }, digestOf('commit <id> is missing')],
  [{ message: 'commit deadbee and xdeadbeefcafe' }, digestOf('commit deadbee and xdeadbeefcafe')],
  [{ message: 'Order 4821 of 77 not found' }, digestOf('order <n> of <n> not found')],
  [{ message: 'x'.repeat(MESSAGE_LIMIT + 1) }, digestOf('x'.repeat(MESSAGE_LIMIT))],
  [{ message: 'm', stack: '' }, digestOf('m')],
  [{ message: 'm', stack: 'TypeError: x is undefined' }, digestOf('m')],
  framed('  at   render   (a.js)  ', 'at render (a.js)'),
  framed('render@https://erikunha.dev/a.js:1:2', 'render@a.js'),
  framed('    at render (http://localhost:3000/chunks/app.js:10)', 'at render (app.js)'),
  framed(`    at f (${HOST}/a.js?dpl=abc123:1:2)`, 'at f (a.js)'),
  framed(`    at f (${HOST}/dir/:1:2)`, 'at f ()'),
  framed(`    at f (${HOST}/a.js:1:2) ${HOST}/b.js:3:4`, 'at f (a.js) b.js'),
  hashed('app-4f3a9c2b1d.js', 'app-<hash>.js'),
  hashed('app.4f3a9c2b1d.js', 'app.<hash>.js'),
  hashed('_4f3a9c2b1d7e._.js', '_<hash>._.js'),
  hashed('4f3a9c2b1d7e8f90.js', '<hash>.js'),
  hashed('webpack-Ab12Cd34Ef56.js', 'webpack-<hash>.js'),
  hashed('app-deadbeef.js', 'app-<hash>.js'),
  hashed('app-zzzzzzz1.js', 'app-<hash>.js'),
  hashed('turbopack-runtime.js', 'turbopack-runtime.js'),
  hashed('app-4f3a9c2.js', 'app-4f3a9c2.js'),
  hashed('chunk4f3a9c2b1dzz~.js', 'chunk4f3a9c2b1dzz~.js'),
  [
    {
      message: 'm',
      stack: [
        'Error: m',
        '    at a (x.js)',
        '    at b (x.js)',
        '    at c (x.js)',
        '    at d (x.js)',
      ].join('\n'),
    },
    digestOf('m', 'at a (x.js)', 'at b (x.js)', 'at c (x.js)'),
  ],
];

it('digests each row in a copy of the module that this test loads', async () => {
  const { errorFingerprint } = await import('@/lib/errors/error-fingerprint');
  expect(ROWS.map(([input]) => [input, errorFingerprint(input)])).toEqual(ROWS);
});
