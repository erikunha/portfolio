import { connect } from 'node:net';

export const REDIS_TEST_URL_ENV = 'REDIS_TEST_URL';

const REDIS_PROTOCOL = 'redis:';
const DEFAULT_PORT = 6379;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);
const CRLF = '\r\n';
const CRLF_BYTES = 2;
const ABSENT_LENGTH = 0;
const PIPELINE_PATH = '/pipeline';
const TRANSACTION_PATH = '/multi-exec';
const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;

export class RespError extends Error {}

export type RespReply = string | number | null | RespError | RespReply[];

export interface RedisTarget {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
}

export function parseRedisTestUrl(raw: string): RedisTarget {
  const url = new URL(raw);
  if (url.protocol !== REDIS_PROTOCOL) {
    throw new Error(`${REDIS_TEST_URL_ENV} must use redis://, got ${url.protocol}`);
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    throw new Error(
      `${REDIS_TEST_URL_ENV} must point at a disposable Redis on this machine (127.0.0.1, localhost or [::1]), because the redis project flushes the database; got ${url.hostname}`,
    );
  }
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: url.port === '' ? DEFAULT_PORT : Number(url.port),
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ''),
  };
}

function describeTarget(target: RedisTarget): string {
  const host = target.host.includes(':') ? `[${target.host}]` : target.host;
  return `${REDIS_PROTOCOL}//${host}:${target.port}`;
}

function encode(command: readonly string[]): string {
  return `*${command.length}${CRLF}${command
    .map((arg) => `$${Buffer.byteLength(arg)}${CRLF}${arg}${CRLF}`)
    .join('')}`;
}

type Parsed = { value: RespReply; next: number } | undefined;

function parseReply(buffer: Buffer, offset: number): Parsed {
  const lineEnd = buffer.indexOf(CRLF, offset);
  if (lineEnd === -1) return undefined;
  const type = String.fromCharCode(buffer[offset] ?? 0);
  const line = buffer.toString('utf8', offset + 1, lineEnd);
  const after = lineEnd + CRLF_BYTES;
  if (type === '+') return { value: line, next: after };
  if (type === '-') return { value: new RespError(line), next: after };
  if (type === ':') return { value: Number(line), next: after };
  if (type === '$') {
    const length = Number(line);
    if (length < ABSENT_LENGTH) return { value: null, next: after };
    if (buffer.length < after + length + CRLF_BYTES) return undefined;
    return {
      value: buffer.toString('utf8', after, after + length),
      next: after + length + CRLF_BYTES,
    };
  }
  if (type === '*') {
    const count = Number(line);
    if (count < ABSENT_LENGTH) return { value: null, next: after };
    const items: RespReply[] = [];
    let next = after;
    for (let index = 0; index < count; index++) {
      const item = parseReply(buffer, next);
      if (item === undefined) return undefined;
      items.push(item.value);
      next = item.next;
    }
    return { value: items, next };
  }
  throw new Error(`the Redis reply starts with an unknown type byte ${JSON.stringify(type)}`);
}

function setupCommands(target: RedisTarget): string[][] {
  const setup: string[][] = [];
  if (target.password !== '') {
    setup.push(
      target.username === ''
        ? ['AUTH', target.password]
        : ['AUTH', target.username, target.password],
    );
  }
  if (target.database !== '') setup.push(['SELECT', target.database]);
  return setup;
}

export function redisCommands(url: string, commands: readonly string[][]): Promise<RespReply[]> {
  const target = parseRedisTestUrl(url);
  const setup = setupCommands(target);
  const where = describeTarget(target);
  const expected = setup.length + commands.length;
  return new Promise((resolve, reject) => {
    const socket = connect({ host: target.host, port: target.port });
    let buffer = Buffer.alloc(0);
    const replies: RespReply[] = [];
    socket.on('error', (error) =>
      reject(
        new Error(`cannot reach the Redis at ${where}: ${error.message}`, {
          cause: error,
        }),
      ),
    );
    socket.on('close', () => {
      if (replies.length < expected) {
        reject(new Error(`the Redis at ${where} closed the connection before it answered`));
      }
    });
    socket.on('connect', () => socket.write([...setup, ...commands].map(encode).join('')));
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      let parsed = parseReply(buffer, 0);
      while (parsed !== undefined) {
        replies.push(parsed.value);
        buffer = buffer.subarray(parsed.next);
        parsed = buffer.length === 0 ? undefined : parseReply(buffer, 0);
      }
      if (replies.length < expected) return;
      socket.end();
      const failedSetup = replies
        .slice(0, setup.length)
        .find((reply) => reply instanceof RespError);
      if (failedSetup instanceof RespError) {
        reject(
          new Error(`the Redis at ${where} refused the connection setup: ${failedSetup.message}`),
        );
        return;
      }
      resolve(replies.slice(setup.length));
    });
  });
}

export async function redisCommand(url: string, ...command: string[]): Promise<RespReply> {
  const [reply] = await redisCommands(url, [command]);
  if (reply instanceof RespError) throw reply;
  return reply ?? null;
}

type RestReply = { result: RespReply } | { error: string };

const asRestReply = (reply: RespReply): RestReply =>
  reply instanceof RespError ? { error: reply.message } : { result: reply };

const asCommand = (command: readonly unknown[]): string[] => command.map(String);

export function upstashRestBridge(url: string) {
  const sent: string[][] = [];

  const run = (commands: string[][]): Promise<RespReply[]> => {
    sent.push(...commands);
    return redisCommands(url, commands);
  };

  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    const body = JSON.parse(String(init?.body)) as unknown[];
    if (path === PIPELINE_PATH) {
      const replies = await run((body as unknown[][]).map(asCommand));
      return Response.json(replies.map(asRestReply), { status: HTTP_OK });
    }
    if (path === TRANSACTION_PATH) {
      const commands = (body as unknown[][]).map(asCommand);
      sent.push(...commands);
      const replies = await redisCommands(url, [['MULTI'], ...commands, ['EXEC']]);
      const executed = replies.at(-1) ?? null;
      if (!Array.isArray(executed)) {
        const message = executed instanceof RespError ? executed.message : 'EXECABORT';
        return Response.json({ error: message }, { status: HTTP_BAD_REQUEST });
      }
      return Response.json(executed.map(asRestReply), { status: HTTP_OK });
    }
    const [reply = null] = await run([asCommand(body)]);
    return Response.json(asRestReply(reply), {
      status: reply instanceof RespError ? HTTP_BAD_REQUEST : HTTP_OK,
    });
  };

  return { fetch, sent: () => sent };
}
