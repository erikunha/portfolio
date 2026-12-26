import { describe, expect, it } from 'vitest';
import { withoutSecrets } from '@/lib/log/redact';

const FRAME = '    at onClick@https://www.erikunha.dev/_next/static/chunks/a1b2c3.js:1:2';
const JWT = [`eyJ${'h'.repeat(17)}`, 'p'.repeat(14), 's'.repeat(14)].join('.');
const PREFIXED_KEY = `sk-ant-${'x1'.repeat(11)}`;

describe('withoutSecrets', () => {
  it.each([
    ['an email address', 'no user jane.doe+x@example.co.uk', 'no user <email>'],
    ['an encoded email address', 'GET /?q=jane%40example.com failed', 'GET /?q=<email> failed'],
    ['a bearer token', 'sent Bearer abc.DEF-123_456 twice', 'sent Bearer <token> twice'],
    ['a JSON web token', `bad ${JWT}`, 'bad <token>'],
    ['a prefixed key', `key ${PREFIXED_KEY} refused`, 'key <token> refused'],
    ['a named secret', 'url ?access_token=0123456789abcdef&x=1', 'url ?access_token=<token>&x=1'],
    ['a quoted secret', 'body {"password": "hunter2hunter2"}', 'body {"password": "<token>"}'],
  ])('leaves out %s', (_label, text, cleaned) => {
    expect(withoutSecrets(text)).toBe(cleaned);
  });

  it.each([
    ['a parser message', 'Unexpected token \'<\', "<!DOCTYPE" is not valid JSON'],
    ['a stack frame', FRAME],
    ['a package path', 'in node_modules/.pnpm/next@16.0.1/dist'],
  ])('keeps %s as it is', (_label, text) => {
    expect(withoutSecrets(text)).toBe(text);
  });
});
