import { createServer, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { redisCommand } from '@/tests/redis/redis-bridge';

const PASSWORD = 'hunter2-secret';
const USERNAME = 'ops-user';
const REFUSED_SETUP_REPLY = '-WRONGPASS invalid username-password pair\r\n';
const ANSWERED_COMMANDS = 3;

const servers: Server[] = [];
const sockets: Socket[] = [];

function listen(onConnection: (socket: Socket) => void): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer((socket) => {
      sockets.push(socket);
      onConnection(socket);
    });
    servers.push(server);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve(typeof address === 'object' && address ? address.port : 0);
    });
  });
}

async function closedPort(): Promise<number> {
  const port = await listen(() => undefined);
  const [server] = servers.splice(-1);
  await new Promise((resolve) => server?.close(resolve));
  return port;
}

function urlFor(port: number): string {
  const url = new URL('redis://127.0.0.1');
  url.username = USERNAME;
  url.password = PASSWORD;
  url.port = String(port);
  url.pathname = '/3';
  return url.toString();
}

async function failureOf(url: string): Promise<Error> {
  try {
    await redisCommand(url, 'PING');
  } catch (error) {
    return error as Error;
  }
  throw new Error('the command was expected to fail');
}

describe('redis bridge failures name the target without its credentials', () => {
  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.destroy();
    await Promise.all(
      servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
    );
  });

  it('names the host and port of an unreachable Redis and leaves the password out', async () => {
    const port = await closedPort();

    const error = await failureOf(urlFor(port));

    expect(error.message).toContain(`redis://127.0.0.1:${port}`);
    expect(error.message).not.toContain(PASSWORD);
    expect(error.message).not.toContain(USERNAME);
  });

  it('names the host and port of a Redis that closes before it answers and leaves the password out', async () => {
    const port = await listen((socket) => socket.end());

    const error = await failureOf(urlFor(port));

    expect(error.message).toContain(`redis://127.0.0.1:${port}`);
    expect(error.message).toContain('closed the connection before it answered');
    expect(error.message).not.toContain(PASSWORD);
    expect(error.message).not.toContain(USERNAME);
  });

  it('names the host and port of a Redis that refuses the credentials and leaves the password out', async () => {
    const port = await listen((socket) => {
      socket.on('data', () => socket.write(REFUSED_SETUP_REPLY.repeat(ANSWERED_COMMANDS)));
    });

    const error = await failureOf(urlFor(port));

    expect(error.message).toContain(`redis://127.0.0.1:${port}`);
    expect(error.message).toContain('WRONGPASS');
    expect(error.message).not.toContain(PASSWORD);
    expect(error.message).not.toContain(USERNAME);
  });
});
