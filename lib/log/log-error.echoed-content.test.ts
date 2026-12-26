import { Redis } from '@upstash/redis';
import { JSONParseError, TypeValidationError } from 'ai';
import type { LoggerOptions } from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { log } from '@/lib/log/log';
import { clampLogContext, describeError } from '@/lib/log/log-error';

const drain = vi.hoisted(() => ({ lines: [] as string[] }));

vi.mock('pino', async (importOriginal) => {
  const { default: pino } = await importOriginal<{ default: typeof import('pino').default }>();
  const factory = (options: LoggerOptions) =>
    pino(options, { write: (line: string) => drain.lines.push(line) });
  return { default: Object.assign(factory, { stdSerializers: pino.stdSerializers }) };
});

const SECRET = 'where does the visitor live';
const CONVERSATION = '0b9f6c3e-5d1a-4f43-9f0d-2a4d7b1c9e55';

function storeAnswering(status: number, body: string): Redis {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(body, { status })),
  );
  return new Redis({ url: 'https://redis.test', token: 'test-token', retry: false });
}

async function failedWrite(store: Redis): Promise<Error> {
  const written = store.set(`ask:conv:${CONVERSATION}`, JSON.stringify({ question: SECRET }));
  return written.then(
    () => {
      throw new Error('the write did not fail');
    },
    (error: Error) => error,
  );
}

const refusedByStore = () =>
  failedWrite(storeAnswering(400, JSON.stringify({ error: 'ERR max request size exceeded' })));

afterEach(() => {
  drain.lines.length = 0;
  vi.unstubAllGlobals();
});

const written = () => drain.lines.join('');

describe('errors from the store or the model never carry their content into a log', () => {
  it('drops the command body of a refused store write and keeps the reason', async () => {
    const described = describeError(await refusedByStore());

    expect(described.message).toContain('ERR max request size exceeded');
    expect(described.message).not.toContain(SECRET);
    expect(described.message).not.toContain(CONVERSATION);
  });

  it('drops the response body of a store reply that is not JSON', async () => {
    const failed = await failedWrite(storeAnswering(500, `<html>${SECRET}</html>`));

    const described = describeError(failed);

    expect(described.message).toContain('Unable to parse response body');
    expect(described.message).not.toContain(SECRET);
  });

  it('drops the snippet a JSON parser quotes, also when it is only the cause', async () => {
    const short = 'my address';
    const failed = await failedWrite(storeAnswering(500, short));

    log.error('write failed', { err: failed });

    expect(written()).toContain('is not valid JSON');
    expect(written()).not.toContain(short);
  });

  it.each([
    [
      'an invalid part',
      new TypeValidationError({ value: { text: SECRET }, cause: new Error('x') }),
    ],
    ['unreadable text', new JSONParseError({ text: SECRET, cause: new Error('x') })],
    ['a thrown string', `Upstash said no, command was: ["set","k","${SECRET}"]`],
  ])('drops the content a model error echoes for %s', (_name, error) => {
    expect(describeError(error).message).not.toContain(SECRET);
  });

  it('writes no content when a whole error object is logged, on the server logger', async () => {
    const failed = await refusedByStore();
    const wrapped = new Error('reservation failed', { cause: failed });
    Object.assign(wrapped, { requestBodyValues: { prompt: SECRET } });

    log.error('write failed', { err: failed });
    log.error('write failed', { refundErr: wrapped });
    log.error('several failed', { errors: [failed] });

    expect(written()).toContain('ERR max request size exceeded');
    expect(written()).toContain('UpstashError');
    expect(written()).toContain('reservation failed');
    expect(written()).toMatch(/\\n\s+at /);
    expect(written()).not.toContain(SECRET);
    expect(written()).not.toContain(CONVERSATION);
  });

  it('writes no content when a whole error object is serialised as the edge logger does', async () => {
    const line = JSON.stringify(clampLogContext({ err: await refusedByStore() }));

    expect(line).toContain('ERR max request size exceeded');
    expect(line).not.toContain(SECRET);
  });

  it('drops the command body from store text a caller put in a string or a message', async () => {
    const failed = await refusedByStore();

    log.error('psi-refresh failed', { errors: `mobile: ${failed.message}` });
    log.warn('KV write failed', { reasons: [{ text: failed.message }] });
    log.info(`KV write failed: ${failed.message}`);

    expect(written()).toContain('mobile: ERR max request size exceeded');
    expect(written()).toContain('KV write failed: ERR max request size exceeded');
    expect(written()).not.toContain(SECRET);
    expect(written()).not.toContain(CONVERSATION);
  });
});

describe('a crafted text cannot steer the redaction', () => {
  it('cannot remove the marker that the rest of a command is cut at', () => {
    const text = `write of "answer" failed, command was: ["set","k","x" is not valid JSON ${SECRET}"]`;

    expect(describeError(new Error(text)).message).not.toContain(SECRET);
  });

  it('cannot keep the start of a parser snippet by putting a marker inside it', () => {
    const text = `Unexpected token 'w', "${SECRET} Value: x" is not valid JSON`;

    expect(describeError(new Error(text)).message).toBe(
      "Unexpected token 'w', [removed] is not valid JSON",
    );
  });
});

describe('a store error is reported by its class, code and command', () => {
  it('names the refused command and none of its arguments', async () => {
    const described = describeError(await refusedByStore());

    expect(described).toMatchObject({ name: 'UpstashError', code: 'ERR', command: 'set' });
    expect(JSON.stringify(described)).not.toContain(CONVERSATION);
    expect(JSON.stringify(described)).not.toContain(SECRET);
  });
});

function withCode(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

describe('the reason of a network failure reaches the log', () => {
  it('keeps the code of the cause behind a failed fetch', () => {
    const failed = new TypeError('fetch failed', {
      cause: withCode('connect refused', 'ECONNREFUSED'),
    });

    expect(describeError(failed)).toMatchObject({
      message: 'fetch failed',
      causedBy: { message: 'connect refused', code: 'ECONNREFUSED' },
    });
  });

  it('keeps and cleans the errors an aggregate carries', () => {
    const failed = new AggregateError(
      [withCode('v6 refused', 'ENETUNREACH'), new Error(`command was: ["set","k","${SECRET}"]`)],
      'all attempts failed',
    );

    log.error('fetch failed', { err: new TypeError('fetch failed', { cause: failed }) });

    expect(written()).toContain('ENETUNREACH');
    expect(written()).toContain('command was: [removed]');
    expect(written()).not.toContain(SECRET);
  });

  it('keeps only the first few nested errors', () => {
    const many = Array.from({ length: 40 }, (_, index) => new Error(`attempt ${index}`));

    const described = describeError(new AggregateError(many, 'all attempts failed'));

    expect(described.errors).toHaveLength(5);
  });

  it('stops following a chain that goes too deep', () => {
    let chain = new Error('level 0');
    for (let level = 1; level < 40; level += 1) {
      chain = new AggregateError([chain], `level ${level}`, { cause: chain });
    }

    const text = JSON.stringify(describeError(chain));

    expect(text).toContain('level 37');
    expect(text).not.toContain('level 34');
  });

  it('drops a code that is free text', () => {
    const failed = withCode('refused', SECRET);

    expect(describeError(failed)).not.toHaveProperty('code');
  });
});

describe('an error about a header never carries the header value', () => {
  const token = 'Bearer sk-live-0123456789';
  const refusedHeader = () =>
    new TypeError(`Headers.append: "${token}\n" is an invalid header value.`);

  it('cuts the value when the error is only the cause', () => {
    log.error('gateway call failed', {
      err: new TypeError('fetch failed', { cause: refusedHeader() }),
    });

    expect(written()).toContain('is an invalid header value');
    expect(written()).not.toContain('sk-live');
  });

  it('cuts the value from text a caller put in a string', () => {
    log.warn(`gateway call failed: ${refusedHeader().message}`, {
      reason: refusedHeader().message,
    });

    expect(written()).toContain('Headers.append: [removed] is an invalid header value');
    expect(written()).not.toContain('sk-live');
  });
});
