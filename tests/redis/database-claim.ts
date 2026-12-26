import { once } from 'node:events';
import { connect, type Socket } from 'node:net';
import type { TestProject } from 'vitest/node';
import { REDIS_TEST_URL_ENV, redisCommand } from './redis-bridge';

export const DATABASE_COUNT = 16;

const HOLDER_NAME = 'portfolio-redis-tests';
const DEFAULT_PORT = 6379;
const CRLF = '\r\n';
const BULK_REPLY = '$';
const ERROR_REPLY = '-';

export interface DatabaseClaim {
  url: string;
  release: () => Promise<void>;
}

const encode = (command: readonly string[]): string =>
  `*${command.length}${CRLF}${command
    .map((arg) => `$${Buffer.byteLength(arg)}${CRLF}${arg}${CRLF}`)
    .join('')}`;

function readReplies(text: string, expected: number): string[] | undefined {
  const replies: string[] = [];
  let rest = text;
  while (replies.length < expected) {
    const end = rest.indexOf(CRLF);
    if (end === -1) return undefined;
    const head = rest.slice(0, end);
    rest = rest.slice(end + CRLF.length);
    if (head.startsWith(ERROR_REPLY)) throw new Error(`the Redis refused: ${head.slice(1)}`);
    if (!head.startsWith(BULK_REPLY)) {
      replies.push(head.slice(1));
      continue;
    }
    const length = Number(head.slice(1));
    if (Buffer.byteLength(rest) < length + CRLF.length) return undefined;
    replies.push(rest.slice(0, length));
    rest = rest.slice(length + CRLF.length);
  }
  return replies;
}

function send(socket: Socket, commands: readonly string[][]): Promise<string[]> {
  return new Promise((resolve, reject) => {
    let text = '';
    const settle = (chunk: Buffer) => {
      text += chunk.toString('utf8');
      try {
        const replies = readReplies(text, commands.length);
        if (replies === undefined) return;
        socket.off('data', settle);
        resolve(replies);
      } catch (error) {
        reject(error);
      }
    };
    socket.on('data', settle);
    socket.on('error', reject);
    socket.write(commands.map(encode).join(''));
  });
}

async function release(socket: Socket): Promise<void> {
  socket.ref();
  const closed = once(socket, 'close');
  socket.end();
  await closed;
}

async function hold(target: URL, database: number): Promise<Socket | undefined> {
  const [user, password] = [target.username, target.password].map(decodeURIComponent);
  const auth = password ? [['AUTH', ...(user ? [user] : []), password]] : [];
  const socket = connect({
    host: target.hostname.replace(/^\[|\]$/g, ''),
    port: Number(target.port || DEFAULT_PORT),
  });
  const replies = await send(socket, [
    ...auth,
    ['SELECT', String(database)],
    ['CLIENT', 'SETNAME', HOLDER_NAME],
    ['CLIENT', 'LIST'],
  ]);
  const holders = (replies.at(-1) ?? '')
    .split('\n')
    .filter((line) => line.includes(` name=${HOLDER_NAME} `) && line.includes(` db=${database} `));
  if (holders.length === 1) {
    socket.unref();
    return socket;
  }
  await release(socket);
  return undefined;
}

export async function claimDatabase(url: string): Promise<DatabaseClaim> {
  await redisCommand(url, 'PING');
  const target = new URL(url);
  const first = Number(target.pathname.slice(1));
  for (let offset = 0; offset < DATABASE_COUNT; offset++) {
    const database = (first + offset) % DATABASE_COUNT;
    const socket = await hold(target, database);
    if (socket === undefined) continue;
    target.pathname = `/${database}`;
    return { url: target.href, release: () => release(socket) };
  }
  throw new Error(
    `all ${DATABASE_COUNT} databases of the Redis at ${target.host} are held by other test runs. ` +
      'Wait for one to end, or start another disposable Redis.',
  );
}

export default async function setup(project: TestProject): Promise<(() => Promise<void>) | void> {
  const url = process.env[REDIS_TEST_URL_ENV];
  if (!url) return;
  const claim = await claimDatabase(url);
  project.provide('redisTestUrl', claim.url);
  return claim.release;
}
