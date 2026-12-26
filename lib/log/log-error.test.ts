import { beforeEach, describe, expect, it } from 'vitest';

const LIMIT = 2_000;
const LONG = 'x'.repeat(LIMIT + 1);
const CUT = 'x'.repeat(LIMIT);

let logError: typeof import('@/lib/log/log-error');

beforeEach(async () => {
  logError = await import('@/lib/log/log-error');
});

describe('describeError', () => {
  it('keeps the text of a thrown string and nothing of any other thrown value', () => {
    expect(logError.describeError('kv down')).toStrictEqual({
      name: 'UnknownError',
      message: 'kv down',
    });
    for (const thrown of [undefined, null, 7, { message: 'not an Error' }]) {
      expect(logError.describeError(thrown)).toStrictEqual({ name: 'UnknownError', message: '' });
    }
    expect(logError.describeError(LONG).message).toBe(CUT);
  });

  it('keeps the name, the cut message and a numeric status code of an Error', () => {
    const failed = Object.assign(new TypeError(LONG), { statusCode: 429 });
    expect(logError.describeError(failed)).toStrictEqual({
      name: 'TypeError',
      message: CUT,
      statusCode: 429,
    });
  });

  it.each([{}, { statusCode: '429' }])(
    'leaves the status code out for an Error with %j',
    (extra) => {
      const failed = Object.assign(new Error('refused'), extra);
      expect(logError.describeError(failed)).toStrictEqual({ name: 'Error', message: 'refused' });
    },
  );
});

describe('clampLogContext', () => {
  it('cuts long text inside objects and lists and passes every other value through', () => {
    const at = new Date('2026-11-18T05:00:00.000Z');
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, { text: LONG });
    const kept = { at, count: 3, ok: false, none: null, missing: undefined };
    const clamped = logError.clampLogContext({
      ...kept,
      text: LONG,
      exact: CUT,
      list: [LONG, { text: LONG }],
      bare,
    });
    expect(clamped).toEqual({
      ...kept,
      text: CUT,
      exact: CUT,
      list: [CUT, { text: CUT }],
      bare: { text: CUT },
    });
    expect(clamped.at).toBe(at);
  });

  it.each([
    ['objects', (value: unknown) => ({ in: value })],
    ['lists', (value: unknown) => [value]],
  ])('replaces what lies below the fourth level of nested %s', (_name, wrap) => {
    const fourDown = wrap(wrap(wrap(LONG)));
    const fiveDown = wrap(wrap(wrap(wrap(['sk', 'a1b2'.repeat(6)].join('-')))));
    expect(logError.clampLogContext({ fourDown, fiveDown })).toEqual({
      fourDown: wrap(wrap(wrap(CUT))),
      fiveDown: wrap(wrap(wrap('[too deep]'))),
    });
  });
});

describe('secrets in a logged value that crosses the size limit', () => {
  const key = ['sk', 'a1b2'.repeat(6)].join('-');
  const kept = 'x '.repeat((LIMIT - 10) / 2);

  it('takes the secret out of a logged string before the cut', () => {
    expect(logError.clampLogContext({ text: `${kept}${key}` }).text).toBe(`${kept}<token>`);
  });

  it('takes the secret out of an error message before the cut', () => {
    expect(logError.describeError(new Error(`${kept}${key}`)).message).toBe(`${kept}<token>`);
  });

  it('takes the secret and the URL query out of stack frames before the cut', () => {
    const stackOf = (frame: string) => {
      const failed = Object.assign(new Error('boom'), { stack: `Error: boom\n${frame}` });
      return (logError.clampLogContext({ failed }).failed as { stack: string }).stack;
    };
    const lead = `    at  ${'x '.repeat((LIMIT - 18) / 2)}`;

    expect(stackOf(`${lead}${key}`)).toBe(`\n${lead}<token>`);
    expect(stackOf('    at load (https://site.test/chunk.js?who=visitor:3:7)')).toBe(
      '\n    at load (https://site.test/chunk.js:3:7)',
    );
  });
});

describe('a logged value that is written in its own form', () => {
  const key = ['sk', 'a1b2'.repeat(6)].join('-');
  class Visit {
    note = key;
  }

  it.each([
    ['a class instance', new Visit()],
    ['a URL', new URL(`https://site.test/?api_key=${key}`)],
    ['an object with its own JSON form', { toJSON: () => ({ note: key }) }],
  ])('loses the secrets of %s', (_name, value) => {
    const written = JSON.stringify(logError.clampLogContext({ value }));
    expect(written).toContain('<token>');
    expect(written).not.toContain(key);
  });
});
