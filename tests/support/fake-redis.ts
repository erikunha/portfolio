import type {
  ExpireOption,
  RedisCommands,
  RedisPipelineCommands,
  SetOptions,
} from './redis-contract';

const MS_PER_SECOND = 1000;
const NO_KEY = -2;
const NO_EXPIRY = -1;
const OK = 'OK';

type Stored = string | Map<string, string> | Set<string>;

interface Entry {
  value: Stored;
  expiresAt?: number;
}

const serialize = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

function deserialize(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export class FakeRedis implements RedisCommands {
  private readonly entries = new Map<string, Entry>();
  private fault: Error | undefined;
  private readonly commandFaults = new Map<string, Error>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async flushall(): Promise<void> {
    this.entries.clear();
  }

  failWith(error: Error): void {
    this.fault = error;
  }

  failCommand(name: string, error: Error): void {
    this.commandFaults.set(name, error);
  }

  recover(): void {
    this.fault = undefined;
    this.commandFaults.clear();
  }

  pipeline(): FakePipeline {
    return new FakePipeline(this);
  }

  multi(): FakePipeline {
    return new FakePipeline(this);
  }

  async get(key: string): Promise<unknown> {
    this.check('get');
    const value = this.live(key)?.value;
    return typeof value === 'string' ? deserialize(value) : null;
  }

  async set(key: string, value: unknown, options: SetOptions = {}): Promise<'OK' | null> {
    this.check('set');
    const exists = this.live(key) !== undefined;
    if ((options.nx && exists) || (options.xx && !exists)) return null;
    const ttlMs = options.px ?? (options.ex === undefined ? undefined : options.ex * MS_PER_SECOND);
    this.entries.set(key, {
      value: serialize(value),
      ...(ttlMs === undefined ? {} : { expiresAt: this.now() + ttlMs }),
    });
    return OK;
  }

  async del(...keys: string[]): Promise<number> {
    this.check('del');
    return keys.filter((key) => this.live(key) !== undefined && this.entries.delete(key)).length;
  }

  async exists(...keys: string[]): Promise<number> {
    this.check('exists');
    return keys.filter((key) => this.live(key) !== undefined).length;
  }

  async incr(key: string): Promise<number> {
    this.check('incr');
    return this.incrby(key, 1);
  }

  async incrby(key: string, by: number): Promise<number> {
    this.check('incrby');
    const entry = this.live(key);
    const next = Number(entry?.value ?? 0) + by;
    this.entries.set(key, { ...entry, value: String(next) });
    return next;
  }

  async decrby(key: string, by: number): Promise<number> {
    this.check('decrby');
    return this.incrby(key, -by);
  }

  async expire(key: string, seconds: number, option?: ExpireOption): Promise<0 | 1> {
    this.check('expire');
    const entry = this.live(key);
    if (entry === undefined) return 0;
    const next = this.now() + seconds * MS_PER_SECOND;
    const current = entry.expiresAt;
    const blocked =
      (option === 'NX' && current !== undefined) ||
      (option === 'XX' && current === undefined) ||
      (option === 'GT' && (current === undefined || next <= current)) ||
      (option === 'LT' && current !== undefined && next >= current);
    if (blocked) return 0;
    entry.expiresAt = next;
    return 1;
  }

  async ttl(key: string): Promise<number> {
    this.check('ttl');
    const entry = this.live(key);
    if (entry === undefined) return NO_KEY;
    if (entry.expiresAt === undefined) return NO_EXPIRY;
    return Math.ceil((entry.expiresAt - this.now()) / MS_PER_SECOND);
  }

  async hincrby(key: string, field: string, by: number): Promise<number> {
    this.check('hincrby');
    const hash = this.hash(key);
    const next = Number(hash.get(field) ?? 0) + by;
    hash.set(field, String(next));
    return next;
  }

  async hset(key: string, fields: Record<string, unknown>): Promise<number> {
    this.check('hset');
    const hash = this.hash(key);
    const added = Object.keys(fields).filter((field) => !hash.has(field)).length;
    for (const [field, value] of Object.entries(fields)) hash.set(field, serialize(value));
    return added;
  }

  async hgetall(key: string): Promise<Record<string, unknown> | null> {
    this.check('hgetall');
    const value = this.live(key)?.value;
    if (!(value instanceof Map) || value.size === 0) return null;
    return Object.fromEntries([...value].map(([field, raw]) => [field, deserialize(raw)]));
  }

  async sadd(key: string, member: unknown, ...members: unknown[]): Promise<number> {
    this.check('sadd');
    const set = this.members(key);
    const fresh = [member, ...members].map(serialize).filter((value) => !set.has(value));
    for (const value of fresh) set.add(value);
    return new Set(fresh).size;
  }

  async srem(key: string, ...members: unknown[]): Promise<number> {
    this.check('srem');
    const value = this.live(key)?.value;
    if (!(value instanceof Set)) return 0;
    return members.map(serialize).filter((member) => value.delete(member)).length;
  }

  async smembers(key: string): Promise<unknown[]> {
    this.check('smembers');
    const value = this.live(key)?.value;
    return value instanceof Set ? [...value].map(deserialize) : [];
  }

  private check(command: string): void {
    const fault = this.fault ?? this.commandFaults.get(command);
    if (fault !== undefined) throw fault;
  }

  private live(key: string): Entry | undefined {
    const entry = this.entries.get(key);
    if (entry?.expiresAt !== undefined && entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  private hash(key: string): Map<string, string> {
    const value = this.live(key)?.value;
    if (value instanceof Map) return value;
    const fresh = new Map<string, string>();
    this.entries.set(key, { value: fresh });
    return fresh;
  }

  private members(key: string): Set<string> {
    const value = this.live(key)?.value;
    if (value instanceof Set) return value;
    const fresh = new Set<string>();
    this.entries.set(key, { value: fresh });
    return fresh;
  }
}

export class FakePipeline implements RedisPipelineCommands {
  private readonly queue: Array<() => Promise<unknown>> = [];

  constructor(private readonly redis: FakeRedis) {}

  get(key: string): this {
    return this.push(() => this.redis.get(key));
  }

  set(key: string, value: unknown, options?: SetOptions): this {
    return this.push(() => this.redis.set(key, value, options));
  }

  del(...keys: string[]): this {
    return this.push(() => this.redis.del(...keys));
  }

  incr(key: string): this {
    return this.push(() => this.redis.incr(key));
  }

  incrby(key: string, by: number): this {
    return this.push(() => this.redis.incrby(key, by));
  }

  decrby(key: string, by: number): this {
    return this.push(() => this.redis.decrby(key, by));
  }

  expire(key: string, seconds: number, option?: ExpireOption): this {
    return this.push(() => this.redis.expire(key, seconds, option));
  }

  hincrby(key: string, field: string, by: number): this {
    return this.push(() => this.redis.hincrby(key, field, by));
  }

  sadd(key: string, member: unknown, ...members: unknown[]): this {
    return this.push(() => this.redis.sadd(key, member, ...members));
  }

  async exec(): Promise<unknown[]> {
    const results: unknown[] = [];
    for (const run of this.queue.splice(0)) results.push(await run());
    return results;
  }

  private push(run: () => Promise<unknown>): this {
    this.queue.push(run);
    return this;
  }
}

export const sharedFakeRedis = new FakeRedis();

export function fakeRedisModule(client: FakeRedis = sharedFakeRedis) {
  return { getRedis: () => client, hasRedisCredentials: () => true };
}
