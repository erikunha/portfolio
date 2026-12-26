import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { MAX_STACK_LENGTH } from '@/lib/errors/report-limits';
import { withoutSecrets, withoutUrlQueries } from '@/lib/log/redact';

const FRAME = '    at onClick@https://www.erikunha.dev/_next/static/chunks/a1b2c3.js:1:2';
const JWT = [`eyJ${'h'.repeat(17)}`, 'p'.repeat(14), 's'.repeat(14)].join('.');
const PREFIXED_KEY = `sk-ant-${'x1'.repeat(11)}`;
const WEBHOOK_KEY = `whsec_${'w1'.repeat(16)}`;
const VALUE = 'z9'.repeat(8);
const SHORT_VALUE = 'z9'.repeat(3);
const LETTERS_CREDENTIAL = 'dXNl'.repeat(4);
const HOSTILE_BUDGET_MS = 250;

const REMOVED: readonly (readonly [string, string])[] = [
  ['no user jane.doe+x@example.co.uk', 'no user <email>'],
  ['GET /?q=jane%40example.com failed', 'GET /?q=<email> failed'],
  ['no user josé.conceição@exemplo.com.br', 'no user <email>'],
  ['no user jane@bücher.example', 'no user <email>'],
  ['no user 测试@例子.公司', 'no user <email>'],
  ['bounce for user@163.com', 'bounce for <email>'],
  ['sent Bearer abc.DEF-123_456 twice', 'sent Bearer <token> twice'],
  [`bad ${JWT}`, 'bad <token>'],
  [`key ${PREFIXED_KEY} refused`, 'key <token> refused'],
  [`key ${WEBHOOK_KEY} refused`, 'key <token> refused'],
  [`url ?access_token=${VALUE}&x=1`, 'url ?access_token=<token>&x=1'],
  [`body {"password": "${VALUE}"}`, 'body {"password": "<token>"}'],
  [`body {"password": "correct ${VALUE} staple"}`, 'body {"password": "<token>"}'],
  [`body {"token":"${VALUE}"}`, 'body {"token":"<token>"}'],
  [`body {"password": "correct horse <cut>`, 'body {"password": "<token>'],
  [`secret_key=${VALUE}`, 'secret_key=<token>'],
  [`AWS_SECRET_ACCESS_KEY=${VALUE}`, 'AWS_SECRET_ACCESS_KEY=<token>'],
  [`secretAccessKey: ${VALUE}`, 'secretAccessKey: <token>'],
  [`client_secret=${VALUE}`, 'client_secret=<token>'],
  [`x-api-key: ${VALUE}`, 'x-api-key: <token>'],
  [`connect pwd=${SHORT_VALUE} failed`, 'connect pwd=<token> failed'],
  [`Cookie: session=${VALUE}; theme=dark`, 'Cookie: session=<token>; theme=dark'],
  [`session_id: ${VALUE}`, 'session_id: <token>'],
  [`callback ?code=${'Q'.repeat(12)}&state=1`, 'callback ?code=<token>&state=1'],
  [`exchange failed, code=${VALUE}`, 'exchange failed, code=<token>'],
  [`authorization_code=${VALUE}`, 'authorization_code=<token>'],
  [`GET /maps?key=${VALUE}&sid=${VALUE}`, 'GET /maps?key=<token>&sid=<token>'],
  [`next=%2Fa%3Ftoken%3D${VALUE}`, 'next=%2Fa%3Ftoken%3D<token>'],
  [`next=%2Fa%3Fcode%3D${VALUE}`, 'next=%2Fa%3Fcode%3D<token>'],
  [`Authorization: Basic ${LETTERS_CREDENTIAL}`, 'Authorization: Basic <token>'],
  [`{"authorization":"Basic ${LETTERS_CREDENTIAL}"}`, '{"authorization":"Basic <token>"}'],
  [`Proxy-Authorization: ${VALUE}`, 'Proxy-Authorization: <token>'],
  [`password=ab,${VALUE}`, 'password=<token>'],
  [`password: a;${VALUE} rejected`, 'password: <token> rejected'],
  ['password: correcthorse', 'password: <token>'],
  [
    `connect redis://default:${VALUE}@db.example.io:6379`,
    'connect redis://<token>@db.example.io:6379',
  ],
  ['call +55 11 91234-5678 now', 'call <phone> now'],
  ['send?to=%2B5511912345678', 'send?to=<phone>'],
  ['call (11) 91234-5678 now', 'call <phone> now'],
  ['cpf 123.456.789-09 refused', 'cpf <id> refused'],
];

const KEPT: readonly string[] = [
  'Unexpected token \'<\', "<!DOCTYPE" is not valid JSON',
  'Unexpected token: identifier',
  'Unexpected token: punctuator, expected: name',
  'Failed to restore session: QuotaExceededError',
  'Invalid signature: mismatched.',
  'missing credentials: same-origin',
  "fetch with credentials: 'include' failed",
  'at Session::Unavailable',
  'token: undefined',
  "Property 'password' is missing in type '{ password: string }'",
  'Expected a Bearer authorization header',
  'request failed with code=ECONNREFUSED',
  'statusCode=404 error_code=ERR_HTTP2_PROTOCOL_ERROR',
  'preload of logo@2x.png failed',
  'preload of /icons/mark@1.5x-hash.webp failed',
  'Cannot find module react-dom@19.0.0-rc.abc',
  'in react@0.0.0-experimental-4f3a.tgz',
  'render@app.bundle.js:1:2',
  FRAME,
  'in node_modules/.pnpm/next@16.0.1/dist',
  'at https://unpkg.com/react@19.0.0/umd/react.js:1:2',
  'release 1.0.0+20261225120000 started at 1798200000000',
  'GMT+0000 offset 12345678901',
  'sessionStorage: access denied for tokens: 4096',
];

const HOSTILE_UNITS: readonly string[] = [
  'a',
  'a.',
  'a@',
  '@a.',
  '%40a.',
  'eyJ',
  'eyJaaaa.',
  '-eyJ',
  '-sk-',
  'Bearer ',
  'sk-',
  'token ',
  'token=',
  'token_key',
  'password="',
  'password="a',
  'authorization:',
  'code=',
  'a://',
  'a://b:',
  '://',
  '/a',
  '/?',
  ':1',
  '+1 ',
  '+1',
  '1.',
  '(11) 1111-',
  ' ',
];

const hostile = (unit: string) =>
  unit.repeat(Math.ceil(MAX_STACK_LENGTH / unit.length)).slice(0, MAX_STACK_LENGTH);

describe('withoutSecrets', () => {
  it.each(REMOVED)('cleans %s', (text, cleaned) => {
    expect(withoutSecrets(text)).toBe(cleaned);
  });

  it.each(KEPT)('keeps %s', (text) => {
    expect(withoutSecrets(text)).toBe(text);
  });
});

describe('withoutUrlQueries', () => {
  it.each([
    ['    at f (https://h.dev/a.js?user=jane:1:2)', '    at f (https://h.dev/a.js:1:2)'],
    ['    at https://h.dev/a.js?v=1#frag:10:5', '    at https://h.dev/a.js:10:5'],
    ['f@https://h.dev/a.js?r=https://x.dev:443/p:3:4', 'f@https://h.dev/a.js:3:4'],
    ['f@https://h.dev/a.js#state=abc:3:4', 'f@https://h.dev/a.js:3:4'],
    [
      '    at eval (eval at g (https://h.dev/a.js?k=1:1:2), <anonymous>:3:4)',
      '    at eval (eval at g (https://h.dev/a.js:1:2), <anonymous>:3:4)',
    ],
    ['    at g (/var/task/a.js?k=(1)&s=2:1:2)', '    at g (/var/task/a.js:1:2)'],
    [
      '    at g (webpack-internal:///(rsc)/./a.ts?12:1:2)',
      '    at g (webpack-internal:///(rsc)/./a.ts:1:2)',
    ],
    ['    at g (.next/server/a.js?k=1:1:2)', '    at g (.next/server/a.js:1:2)'],
    ['GET https://h.dev/v1?email=x failed', 'GET https://h.dev/v1 failed'],
    ['    at Foo.#load (https://h.dev/a.js:1:2)', '    at Foo.#load (https://h.dev/a.js:1:2)'],
    ['Error: why? a/b is #1', 'Error: why? a/b is #1'],
  ])('turns %s into %s', (text, cleaned) => {
    expect(withoutUrlQueries(text)).toBe(cleaned);
  });
});

describe('cleaning hostile input of the largest report size', () => {
  it.each(HOSTILE_UNITS)(`takes under ${HOSTILE_BUDGET_MS} ms for %j repeated`, (unit) => {
    const text = hostile(unit);
    const startedAt = performance.now();

    withoutUrlQueries(withoutSecrets(text));

    expect(performance.now() - startedAt).toBeLessThan(HOSTILE_BUDGET_MS);
  });
});
