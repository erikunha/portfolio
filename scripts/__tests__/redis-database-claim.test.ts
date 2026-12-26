import { type AddressInfo, createServer, type Server, type Socket } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claimDatabase, DATABASE_COUNT, type DatabaseClaim } from '@/tests/redis/database-claim';

const COMMAND = /\*\d+\r\n((?:\$\d+\r\n[^\r\n]*\r\n)+)/g;

interface Client {
  name: string;
  db: string;
}

let server: Server;
let url = '';
const clients = new Map<Socket, Client>();

function answer(socket: Socket, [verb, first, second]: string[]): string {
  const client = clients.get(socket) ?? { name: '', db: '0' };
  if (verb === 'PING') return '+PONG\r\n';
  if (verb === 'SELECT') client.db = first ?? '0';
  if (verb === 'CLIENT' && first === 'SETNAME') client.name = second ?? '';
  if (verb === 'CLIENT' && first === 'LIST') {
    const list = [...clients.values()].map(({ name, db }) => `id=1 name=${name} db=${db} \n`);
    return `$${list.join('').length}\r\n${list.join('')}\r\n`;
  }
  return '+OK\r\n';
}

beforeEach(async () => {
  server = createServer((socket) => {
    clients.set(socket, { name: '', db: '0' });
    socket.on('close', () => clients.delete(socket));
    socket.on('end', () => clients.delete(socket));
    socket.on('data', (chunk) => {
      for (const [, body = ''] of chunk.toString().matchAll(COMMAND)) {
        const words = body.split('\r\n').filter((_, index) => index % 2 === 1);
        socket.write(answer(socket, words));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `redis://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  server.close();
});

describe('claiming the database of a Redis test run', () => {
  it('gives each live run a database of its own', async () => {
    const first = await claimDatabase(url);
    const second = await claimDatabase(url);

    expect([first.url, second.url]).toEqual([`${url}/0`, `${url}/1`]);
    await Promise.all([first.release(), second.release()]);
  });

  it('frees the database once its run ends', async () => {
    const first = await claimDatabase(url);
    await first.release();
    const next = await claimDatabase(url);

    expect(next.url).toBe(`${url}/0`);
    await next.release();
  });

  it('says why when every database is held', async () => {
    const held: DatabaseClaim[] = [];
    for (let taken = 0; taken < DATABASE_COUNT; taken++) held.push(await claimDatabase(url));

    await expect(claimDatabase(url)).rejects.toThrow('held by other test runs');

    await Promise.all(held.map((claim) => claim.release()));
  });

  it('never connects to a server that is not on this machine', async () => {
    await expect(claimDatabase('redis://redis.example.com:6379')).rejects.toThrow(
      'must point at a disposable Redis on this machine',
    );
  });
});
