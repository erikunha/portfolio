import { performance } from 'node:perf_hooks';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_STACK_LENGTH } from '@/lib/errors/report-limits';
import {
  MAX_CLEANED_CHARS,
  withoutCredentials,
  withoutCutTail,
  withoutSecrets,
  withoutUrlQueries,
} from '@/lib/log/redact';

const FRAME = '    at onClick@https://www.erikunha.dev/_next/static/chunks/a1b2c3.js:1:2';
const JWT = [`eyJ${'h'.repeat(17)}`, 'p'.repeat(14), 's'.repeat(14)].join('.');
const PREFIXED_KEY = `sk-ant-${'x1'.repeat(11)}`;
const WEBHOOK_KEY = `whsec_${'w1'.repeat(16)}`;
const VALUE = 'z9'.repeat(8);
const SHORT_VALUE = 'z9'.repeat(3);
const LETTERS_CREDENTIAL = 'dXNl'.repeat(4);
const HOSTILE_BUDGET_MS = 250;
const AWS_KEY = `AKIA${'Q7'.repeat(8)}`;
const AWS_TEMPORARY_KEY = `ASIA${'R8'.repeat(8)}`;
const GITLAB_KEY = `glpat-${'a1'.repeat(10)}`;
const NPM_KEY = `npm_${'b2'.repeat(18)}`;
const GOOGLE_KEY = `AIza${'Sy1234567890'.repeat(3).slice(0, 35)}`;
const LONG_PHRASE = 'correct horse '.repeat(30);
const escapedJson = (name: string, value: string) =>
  JSON.stringify(JSON.stringify({ [name]: value, next: 1 }));
const deeperJson = (name: string, value: string) =>
  JSON.stringify(JSON.stringify(escapedJson(name, value)));
const TRAILING = ['abc', VALUE].join('\\"');
const QUOTED_SECRET = `correct ${VALUE}`;
const BEYOND_LIMIT_CHARS = 6_000_000;
const CUT_MARK_CHARS = 16;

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
  ['call (11) 91234 5678 now', 'call <phone> now'],
  ['call (11) 912345678 now', 'call <phone> now'],
  ['call 11 99999-9999 now', 'call <phone> now'],
  ['call 11999999999 now', 'call <phone> now'],
  ['call 11 99999 9999 now', 'call <phone> now'],
  ['call 11 999999999 now', 'call <phone> now'],
  ['call 11-99999-9999 now', 'call <phone> now'],
  ['call 11 9 9999-9999 now', 'call <phone> now'],
  ['call 11 - 99999 - 9999 now', 'call <phone> now'],
  ['liga 99999-9999.', 'liga <phone>.'],
  ['tel:11999999999', 'tel:<phone>'],
  ['call 11 3333-4444 now', 'call <phone> now'],
  ['call 21-2222-3333 now', 'call <phone> now'],
  ['cpf 123456789-09 refused', 'cpf <id> refused'],
  [`senha=${SHORT_VALUE} recusada`, 'senha=<token> recusada'],
  [`body {"senha": "correta ${VALUE}"}`, 'body {"senha": "<token>"}'],
  [`nova_senha=${VALUE}`, 'nova_senha=<token>'],
  [`senha_atual: ${VALUE}`, 'senha_atual: <token>'],
  [`segredo=${VALUE}`, 'segredo=<token>'],
  [`chave_api=${VALUE}`, 'chave_api=<token>'],
  [`chave de acesso: ${VALUE}`, 'chave de acesso: <token>'],
  [`chave_secreta: ${VALUE}`, 'chave_secreta: <token>'],
  [`chave=${VALUE}`, 'chave=<token>'],
  [`sessão=${VALUE}`, 'sessão=<token>'],
  [`sessao_id: ${VALUE}`, 'sessao_id: <token>'],
  [`credencial=${VALUE}`, 'credencial=<token>'],
  [`assinatura=${VALUE}`, 'assinatura=<token>'],
  [`falhou, código=${VALUE}`, 'falhou, código=<token>'],
  [`GET /a?codigo=${'Q'.repeat(12)}`, 'GET /a?codigo=<token>'],
  ["mail joana.d'avila@example.com now", 'mail <email> now'],
  ["mail 'jane@example.com' now", "mail '<email>' now"],
  ['call (11) 3333 4444 now', 'call <phone> now'],
  ['chave=abc12.def34 recusada', 'chave=<token> recusada'],
  ['chave_api=home.hero.title', 'chave_api=<token>'],
  ['senha=9876 5432 1098', 'senha=<token>'],
  ['senha=(11)9 8765 4321', 'senha=<token>'],
  ['senha: 9876 5432 1098 recusada', 'senha: <token> recusada'],
  ['password=98 76 54.', 'password=<token>'],
  ['pwd=9876-5432 - 1098, again', 'pwd=<token>, again'],
  ['password=9876 5432abc', 'password=<token>abc'],
  [escapedJson('password', VALUE), escapedJson('password', '<token>')],
  [escapedJson('password', `correct ${VALUE} staple`), escapedJson('password', '<token>')],
  [escapedJson('password', `a"b ${VALUE}`), escapedJson('password', '<token>')],
  [escapedJson('token', VALUE), escapedJson('token', '<token>')],
  [
    escapedJson('authorization', `Basic ${LETTERS_CREDENTIAL}`),
    escapedJson('authorization', 'Basic <token>'),
  ],
  [`body {"password":"ab\\"cd ${VALUE}"}`, 'body {"password":"<token>"}'],
  [`key ${AWS_KEY} refused`, 'key <token> refused'],
  [`id_${AWS_KEY}`, 'id_<token>'],
  [`key ${AWS_TEMPORARY_KEY} refused`, 'key <token> refused'],
  [`key ${GITLAB_KEY} refused`, 'key <token> refused'],
  [`key ${NPM_KEY} refused`, 'key <token> refused'],
  [`key ${GOOGLE_KEY} refused`, 'key <token> refused'],
  [`password="${LONG_PHRASE}" rejected`, 'password="<token>" rejected'],
  [`senha_atual="correta ${VALUE}"`, 'senha_atual="<token>"'],
  ['Bearer token-basedX9q1 sent', 'Bearer <token> sent'],
  ['password=esquecida', 'password=<token>'],
  ['password: passkeys4ever', 'password: <token>'],
  ['whatsapp_11999999999 sent', 'whatsapp_<phone> sent'],
  ['fone-11-99999-9999', 'fone-<phone>'],
  ['Whatsapp-11999999999', 'Whatsapp-<phone>'],
  ['my_phone_11 3333-4444', 'my_phone_<phone>'],
  [`password="C:\\dir\\" and senha="${QUOTED_SECRET}"`, 'password="<token>"<token>"'],
  [`password="abc and senha="${QUOTED_SECRET}"`, 'password="<token>"<token>"'],
  [`password="C:\\dir\\" pwd='${QUOTED_SECRET}' end`, 'password="<token>'],
  [`password="C:\\dir\\" and token=${VALUE}`, 'password="<token>'],
  [`password=${TRAILING}`, 'password=<token>'],
  [`password=abc\\" rejected`, 'password=<token>" rejected'],
  [deeperJson('password', `correct ${VALUE}`), deeperJson('password', '<token>')],
  [deeperJson('token', VALUE), deeperJson('token', '<token>')],
  [`password="pin pwd='abcd" ${VALUE}' end`, 'password="<token>\' end'],
  [`password="a pwd='${VALUE}' ${VALUE}" end`, 'password="<token>" end'],
  [`password=password="${QUOTED_SECRET}" end`, 'password=<token>"<token>" end'],
  [`senha= password: "${QUOTED_SECRET}"`, 'senha= <token> "<token>"'],
  [`token= password= ${VALUE}`, 'token= <token> <token>'],
  [`senha\\":\\"secret\n: ${VALUE}`, 'senha\\":\\"<token>\n: <token>'],
  [`password=${VALUE} 2024 30`, 'password=<token> 2024 30'],
  ['password="open quote\nnext line stays', 'password="<token>\nnext line stays'],
  ['senha=9876, 5432 1098', 'senha=<token>'],
  ['senha=9876\t5432\t1098', 'senha=<token>'],
  ['senha=#9876 5432 1098', 'senha=<token>'],
  ['senha=9876/5432 1098', 'senha=<token>'],
  ['senha=1234 in 2024', 'senha=<token> in 2024'],
  [`token=${VALUE} 2024 30`, 'token=<token> 2024 30'],
];

const KEPT: readonly string[] = [
  'Error (42) 20261225 rows',
  'chave=home.hero.title',
  'falta a chave=projects.0.title, veja',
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
  'token: inválido',
  'credentials: obrigatórias',
  'session: indisponível',
  'sessão: expirada, faça login',
  'assinatura: inválida.',
  'senha: obrigatória',
  'password: required',
  'chave: obrigatória',
  'chave: home.hero.title ausente',
  'código: 404 não encontrado',
  'erro com código=ECONNREFUSED',
  'CEP 01310-100',
  'from 2019 to 2024, or 2019-2024',
  'R$ 15.000 - 25.000',
  'react@19.2.0 and next@16.0.1',
  'commit 4f3a9c2b1d7e8f901234567890123456789012ab',
  'id 3f2b8c1e-4567-4890-a123-99999999999',
  'how do I reset a password?',
  'pi is 3.11999999999',
  'build ab11999999999 and 11999999999x',
  'run 411999999999 and 119999999990',
  'range 10 90000 100000',
  'rows 12 2019-2024',
  'ref 1123456789-09',
  'total 11999999999.5',
  'took 10 999999999 ns',
  'slots 10 3333-4444',
  'sum 3.11 3333-4444',
  'run 11 3333-44445',
  'run a11 3333-4444',
  'sum 11 3333-4444.5',
  'password: passkeys/WebAuthn',
  'password: passkeys?',
  'senha: esquecida, como recuperar?',
  'password: forgotten.',
  'Bearer token-based auth?',
  'the npm_config_registry_url variable',
  'AKIA and glpat- are key prefixes, like npm_ and AIza',
  'password="" was sent',
  'job-11999999999 failed',
  'order_91234-5678',
  'queue-12-3000-4000',
  'ramal_11 3333-4444_fim',
  'hotel-11999999999',
  '11999999999-whatsapp',
  'failed to load chunk-91952-1862.js',
  'at /_next/static/chunks/91952-1862.js:1:2',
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
  'a(',
  ':1:',
  '?key=',
  'x/',
  "'/",
  '?a="',
  'a:',
  '(11) ',
  '11 9',
  '99999-',
  '11 - ',
  '+1 1 ',
  'password: ',
  'password=1 ',
  'password=password=',
  'password= ',
  'token: secret: ',
  'password=1 - (',
  'password="\\"',
  '\\"password\\":\\"',
  'token\\\\\\',
  'AKIA',
  'glpat-',
  'npm_',
  'AIza',
  '_11 9',
  '-11 3',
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
    ['Klass/this.#m@https://h.dev/a.js:1:2', 'Klass/this.#m@https://h.dev/a.js:1:2'],
    [
      'Klass.prototype.#m/<@https://h.dev/a.js?v=1:1:2',
      'Klass.prototype.#m/<@https://h.dev/a.js:1:2',
    ],
    ['[#k]/<@https://h.dev/a.js:1:2', '[#k]/<@https://h.dev/a.js:1:2'],
    ['get #x@https://h.dev/a.js:1:2', 'get #x@https://h.dev/a.js:1:2'],
    ['async*#load@https://h.dev/a.js:1:2', 'async*#load@https://h.dev/a.js:1:2'],
    ['#m@https://h.dev/a.js?v=1:1:2', '#m@https://h.dev/a.js:1:2'],
    ['global code@https://h.dev/a.js?v=1:1:2', 'global code@https://h.dev/a.js:1:2'],
    ['@https://h.dev/a.js?v=1 line 2 > eval:1:2', '@https://h.dev/a.js line 2 > eval:1:2'],
    ["GET '/api/contact?name=Maria' failed", "GET '/api/contact' failed"],
    ['GET "/api/contact?name=Maria": 500', 'GET "/api/contact": 500'],
    ['{"url":"/a?n=Maria","next":"/b?m=Maria","s":1}', '{"url":"/a","next":"/b","s":1}'],
    ["GET /a?name=O'Brien failed", 'GET /a failed'],
    ['to=/login?next=https://h.dev/x failed', 'to=/login failed'],
    ['GET /?q=Maria failed', 'GET / failed'],
    ['Invalid regular expression: /(?<year>x)/', 'Invalid regular expression: /(?<year>x)/'],
    ["'#__next' is not a valid selector", "'#__next' is not a valid selector"],
    ['GET //h.dev/a?name=Maria failed', 'GET //h.dev/a failed'],
    ['GET /área?nome=Maria failed', 'GET /área failed'],
    ['GET /[id]/edit?name=Maria failed', 'GET /[id]/edit failed'],
    ['GET /[[...slug]]?name=Maria failed', 'GET /[[...slug]] failed'],
    ['GET /(group)/a?name=Maria failed', 'GET /(group)/a failed'],
    ['GET /@slot/a?name=Maria failed', 'GET /@slot/a failed'],
    ['GET app/[id]/edit?name=Maria failed', 'GET app/[id]/edit failed'],
    ['    at f (/[root]/a.js?name=Maria:1:2)', '    at f (/[root]/a.js:1:2)'],
    ['bad pattern /[a-z]+?/ here', 'bad pattern /[a-z]+?/ here'],
    ['bad pattern /(?:ab)?c/ here', 'bad pattern /(?:ab)?c/ here'],
  ])('turns %s into %s', (text, cleaned) => {
    expect(withoutUrlQueries(text)).toBe(cleaned);
  });
});

const PRIVATE_CHARS = [...'QZWXV0123456789'];
const privateText = (minLength: number, extra = '') =>
  fc.string({
    unit: fc.constantFrom(...PRIVATE_CHARS, ...extra),
    minLength,
    maxLength: 24,
  });
const leadText = fc.string({
  unit: fc.constantFrom(...'abcde .,;:(){}[]"\'|?#=/-', ' erro ', ' token ', '://'),
  maxLength: 40,
});
const PUNCTUATED = ',;:(){}[]|!#?.-_';
const secret = fc.oneof(
  fc.tuple(privateText(3, '._+-'), privateText(2)).map(([name, host]) => `Q${name}@Z${host}.QZ`),
  fc
    .tuple(privateText(4), privateText(4), privateText(4))
    .map(([head, body, sign]) => [`eyJ${head}`, body, sign].join('.')),
  privateText(16).map((body) => `sk-${body}1`),
  privateText(3).map((name) => `Q'Q${name}@ZQ.QZ`),
  fc
    .tuple(
      fc.constantFrom('password=', 'token: ', 'senha: ', '"secret":"', 'Authorization: Basic '),
      privateText(1),
      privateText(8, PUNCTUATED),
    )
    .map(([key, start, rest]) => `${key}Q${start}${rest}`),
  privateText(8, PUNCTUATED).map((pass) => `redis://u:Q${pass}@h.example`),
  fc.constantFrom(
    '+55 11 91234 5678',
    '+55 (11) 91234-5678',
    '(11) 91234 5678',
    '%2B5511912345678',
    '123.456.789-09',
    '123456789-09',
    '11912345678',
  ),
);
const PUBLIC_PARTS = /password=|token: |senha: |"secret":"|Authorization: Basic |redis:\/\/u:|%2B/g;
const PRIVATE_LEFT = /[QZWXV0-9]|eyJ/;

describe('a secret that the field limit cut', () => {
  it('leaves no part of itself, wherever it starts and wherever it was cut', () => {
    fc.assert(
      fc.property(
        leadText,
        fc.constantFrom('', ' ', ':', '"'),
        secret,
        fc.nat(),
        (lead, joint, whole, at) => {
          const text = `${lead}${joint}${whole.slice(0, 1 + (at % (whole.length - 1)))}`;

          const stored = withoutSecrets(withoutCutTail(text, text.length));

          expect(stored.replace(PUBLIC_PARTS, '')).not.toMatch(PRIVATE_LEFT);
        },
      ),
      { numRuns: 3000 },
    );
  });
});

describe('withoutCutTail', () => {
  const cut = (text: string) => withoutCutTail(text, text.length);

  it.each([
    ['call +55 11 91234 567', 'call <cut>'],
    ['call +55 11 91234 ', 'call <cut>'],
    ['call (11) 91234 56', 'call <cut>'],
    ['tel:+55(11)9123', 'tel:<cut>'],
    ['call 11 91234 567', 'call <cut>'],
    ['call 11 91234 ', 'call <cut>'],
    ['call 11 9 1234 56', 'call <cut>'],
    ['senha=9876 5432 10', 'senha=9876 5432 <cut>'],
    ['whatsapp_11 91234 567', 'whatsapp_<cut>'],
    ['fone-11 91234 567', 'fone-<cut>'],
    ['queue-12 91234 567', 'queue-12 91234 <cut>'],
    ['took 2.11 9999 5', 'took 2.11 9999 <cut>'],
    ['{"kind":"RangeError","detail":"xxxx', '{"kind":"RangeError","detail":"<cut>'],
    ['RangeError:yyyy', 'RangeError:<cut>'],
    ['mail jane.doe@exam', 'mail <cut>'],
    ['{"email":"jane.doe@exam', '{"email":"<cut>'],
    ['password=ab,cd;ef', 'password=<cut>'],
    ['password: ab(cd', 'password: <cut>'],
    ['open redis://u:ab,cd', 'open redis://<cut>'],
    ['open https://h.dev/list,abc', 'open https://h.dev/list,<cut>'],
    ['xxxxxxxx', '<cut>'],
    ['ends on a space ', 'ends on a space <cut>'],
    ["mail joana.d'avila@exam", 'mail <cut>'],
    ["mail joana.d'", 'mail <cut>'],
    ["{'detail':'xxxx", "{'detail':'<cut>"],
  ])('cuts %s to %s', (text, cleaned) => {
    expect(cut(text)).toBe(cleaned);
  });

  it('keeps a text below the limit', () => {
    expect(withoutCutTail('password=ab', 20)).toBe('password=ab');
  });
});

describe('cleaning hostile input of the largest report size', () => {
  it.each([...HOSTILE_UNITS, HOSTILE_UNITS.join('')])(
    `takes under ${HOSTILE_BUDGET_MS} ms for %j repeated`,
    (unit) => {
      const text = hostile(unit);
      const startedAt = performance.now();

      withoutSecrets(withoutUrlQueries(withoutCutTail(text, MAX_STACK_LENGTH)));

      expect(performance.now() - startedAt).toBeLessThan(HOSTILE_BUDGET_MS);
    },
  );
});

describe('text longer than a cleaner reads', () => {
  it.each([
    ['password="', 'a'],
    ['password=', 'a'],
    ['password=1', ' 1'],
    ['Bearer ', 'a'],
    ['authorization: ', 'a'],
    ['sk-1', 'a'],
    ['AIza', 'a'],
    ['?key=', 'a'],
    ['code=', 'a1'],
    ['', '1.'],
  ])('never throws and keeps nothing past the limit for %j then %j', (lead, unit) => {
    const text = `${lead}${unit.repeat(BEYOND_LIMIT_CHARS / unit.length)} tail-marker`;

    for (const clean of [withoutSecrets, withoutCredentials, withoutUrlQueries]) {
      const cleaned = clean(text);

      expect(cleaned.length).toBeLessThanOrEqual(MAX_CLEANED_CHARS + CUT_MARK_CHARS);
      expect(cleaned).not.toContain('tail-marker');
    }
  });

  it('leaves no part of a secret that the limit falls inside', () => {
    const lead = 'a '.repeat(MAX_CLEANED_CHARS / 2 - 6);

    expect(withoutSecrets(`${lead}password=${VALUE}`)).toBe(`${lead}password=<cut>`);
  });

  it('removes the whole of a quoted password longer than the limit', () => {
    const text = `password="${'correct horse '.repeat(BEYOND_LIMIT_CHARS / 10)}" tail-marker`;

    expect(withoutSecrets(text)).toBe('password="<token>');
  });
});
