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
  ])('stops walking nested %s after the fourth level', (_name, wrap) => {
    const fourDown = wrap(wrap(wrap(LONG)));
    const fiveDown = wrap(fourDown);
    expect(logError.clampLogContext({ fourDown, fiveDown })).toEqual({
      fourDown: wrap(wrap(wrap(CUT))),
      fiveDown,
    });
  });
});
