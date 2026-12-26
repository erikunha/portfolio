import { createHash } from 'node:crypto';
import type {
  ExpireOption,
  RedisCommands,
  RedisPipelineCommands,
  ScoreMember,
  SetOptions,
  SscanOptions,
} from './redis-contract';

const MS_PER_SECOND = 1000;
const NO_KEY = -2;
const NO_EXPIRY = -1;
const OK = 'OK';
const PONG = 'PONG';
const NOSCRIPT = 'NOSCRIPT No matching script. Please use EVAL.';
const DEFAULT_SSCAN_COUNT = 10;
const SSCAN_DONE = '0';
const SLIDING_EXPIRY_SLACK_MS = 1000;
const ADMISSION_REPLY = { full: 0, admitted: 1, alreadyPending: 2, messageMissing: 3 } as const;
const ENTRY_REPLY = { changed: 0, applied: 1 } as const;
const DISCARD_REPLY = { pending: 0, discarded: 1 } as const;
const RELEASE_REPLY = { kept: 0, released: 1 } as const;

class SortedSet {
  readonly scores = new Map<string, number>();

  ordered(): string[] {
    return [...this.scores]
      .sort(([memberA, scoreA], [memberB, scoreB]) => {
        if (scoreA !== scoreB) return scoreA - scoreB;
        return memberA < memberB ? -1 : 1;
      })
      .map(([member]) => member);
  }
}

type Stored = string | Map<string, string> | Set<string> | SortedSet | string[];

interface Entry {
  value: Stored;
  expiresAt?: number;
}

export interface RedisCall {
  command: string;
  args: unknown[];
}

export class UnsupportedScriptError extends Error {}

type ScriptRun = (keys: string[], args: unknown[]) => unknown;

const serialize = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

function deserialize(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function sliceRange(length: number, start: number, stop: number): [number, number] {
  const from = Math.max(start < 0 ? length + start : start, 0);
  const to = Math.min(stop < 0 ? length + stop : stop, length - 1);
  return [from, to];
}

export class FakeRedis implements RedisCommands {
  readonly calls: RedisCall[] = [];
  private readonly entries = new Map<string, Entry>();
  private fault: Error | undefined;
  private readonly commandFaults = new Map<string, Error>();
  private readonly commandDelays = new Map<string, number>();
  private readonly hungCommands = new Set<string>();
  private readonly loadedScripts = new Map<string, string>();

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

  hangCommand(name: string): void {
    this.hungCommands.add(name);
  }

  delayCommand(name: string, ms: number): void {
    this.commandDelays.set(name, ms);
  }

  recover(): void {
    this.fault = undefined;
    this.commandFaults.clear();
    this.commandDelays.clear();
    this.hungCommands.clear();
  }

  callsOf(command: string): RedisCall[] {
    return this.calls.filter((call) => call.command === command);
  }

  clearCalls(): void {
    this.calls.length = 0;
  }

  pipeline(): FakePipeline {
    return new FakePipeline(this);
  }

  multi(): FakePipeline {
    return new FakePipeline(this);
  }

  async ping(): Promise<'PONG'> {
    await this.enter('ping', []);
    return PONG;
  }

  async get(key: string): Promise<unknown> {
    await this.enter('get', [key]);
    const value = this.live(key)?.value;
    return typeof value === 'string' ? deserialize(value) : null;
  }

  async mget(...keys: string[]): Promise<unknown[]> {
    await this.enter('mget', keys);
    return keys.map((key) => {
      const value = this.live(key)?.value;
      return typeof value === 'string' ? deserialize(value) : null;
    });
  }

  async set(key: string, value: unknown, options: SetOptions = {}): Promise<'OK' | null> {
    await this.enter('set', [key, value, options]);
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
    await this.enter('del', keys);
    return keys.filter((key) => this.live(key) !== undefined && this.entries.delete(key)).length;
  }

  async exists(...keys: string[]): Promise<number> {
    await this.enter('exists', keys);
    return keys.filter((key) => this.live(key) !== undefined).length;
  }

  async incr(key: string): Promise<number> {
    await this.enter('incr', [key]);
    return this.add(key, 1);
  }

  async incrby(key: string, by: number): Promise<number> {
    await this.enter('incrby', [key, by]);
    return this.add(key, by);
  }

  async decrby(key: string, by: number): Promise<number> {
    await this.enter('decrby', [key, by]);
    return this.add(key, -by);
  }

  async expire(key: string, seconds: number, option?: ExpireOption): Promise<0 | 1> {
    await this.enter('expire', option === undefined ? [key, seconds] : [key, seconds, option]);
    return this.expireInMs(key, seconds * MS_PER_SECOND, option);
  }

  async ttl(key: string): Promise<number> {
    await this.enter('ttl', [key]);
    const entry = this.live(key);
    if (entry === undefined) return NO_KEY;
    if (entry.expiresAt === undefined) return NO_EXPIRY;
    return Math.ceil((entry.expiresAt - this.now()) / MS_PER_SECOND);
  }

  async hincrby(key: string, field: string, by: number): Promise<number> {
    await this.enter('hincrby', [key, field, by]);
    return this.hashAdd(key, field, by);
  }

  async hset(key: string, fields: Record<string, unknown>): Promise<number> {
    await this.enter('hset', [key, fields]);
    return this.hashSet(key, fields);
  }

  async hget(key: string, field: string): Promise<unknown> {
    await this.enter('hget', [key, field]);
    const raw = this.peekHash(key)?.get(field);
    return raw === undefined ? null : deserialize(raw);
  }

  async hdel(key: string, ...fields: string[]): Promise<number> {
    await this.enter('hdel', [key, ...fields]);
    const hash = this.peekHash(key);
    if (hash === undefined) return 0;
    const removed = fields.filter((field) => hash.delete(field)).length;
    if (hash.size === 0) this.entries.delete(key);
    return removed;
  }

  async hgetall(key: string): Promise<Record<string, unknown> | null> {
    await this.enter('hgetall', [key]);
    const value = this.live(key)?.value;
    if (!(value instanceof Map) || value.size === 0) return null;
    return Object.fromEntries([...value].map(([field, raw]) => [field, deserialize(raw)]));
  }

  async sadd(key: string, member: unknown, ...members: unknown[]): Promise<number> {
    await this.enter('sadd', [key, member, ...members]);
    const set = this.members(key);
    const fresh = [member, ...members].map(serialize).filter((value) => !set.has(value));
    for (const value of fresh) set.add(value);
    return new Set(fresh).size;
  }

  async srem(key: string, ...members: unknown[]): Promise<number> {
    await this.enter('srem', [key, ...members]);
    const value = this.live(key)?.value;
    if (!(value instanceof Set)) return 0;
    const removed = members.map(serialize).filter((member) => value.delete(member)).length;
    if (value.size === 0) this.entries.delete(key);
    return removed;
  }

  async smembers(key: string): Promise<unknown[]> {
    await this.enter('smembers', [key]);
    const value = this.live(key)?.value;
    return value instanceof Set ? [...value].map(deserialize) : [];
  }

  async sscan(
    key: string,
    cursor: number | string,
    options: SscanOptions = {},
  ): Promise<[string, unknown[]]> {
    await this.enter('sscan', [key, cursor, options]);
    const value = this.live(key)?.value;
    const all = value instanceof Set ? [...value] : [];
    const start = Number(cursor);
    const matches = options.match === undefined ? undefined : globToRegExp(options.match);
    const page = all.slice(start, start + (options.count ?? DEFAULT_SSCAN_COUNT));
    const next = start + page.length;
    const members = page.filter((member) => matches?.test(member) ?? true).map(deserialize);
    return [next >= all.length ? SSCAN_DONE : String(next), members];
  }

  async zadd(key: string, first: ScoreMember, ...rest: ScoreMember[]): Promise<number> {
    await this.enter('zadd', [key, first, ...rest]);
    return this.zsetAdd(key, [first, ...rest]);
  }

  async zrem(key: string, ...members: unknown[]): Promise<number> {
    await this.enter('zrem', [key, ...members]);
    return this.zsetRemove(key, members.map(serialize));
  }

  async zremrangebyscore(key: string, min: number, max: number): Promise<number> {
    await this.enter('zremrangebyscore', [key, min, max]);
    const scores = this.peekZset(key)?.scores ?? new Map<string, number>();
    const inRange = [...scores].filter(([, score]) => score >= min && score <= max);
    return this.zsetRemove(
      key,
      inRange.map(([member]) => member),
    );
  }

  async zscore(key: string, member: unknown): Promise<number | null> {
    await this.enter('zscore', [key, member]);
    return this.peekZset(key)?.scores.get(serialize(member)) ?? null;
  }

  async zrange(key: string, start: number, stop: number): Promise<unknown[]> {
    await this.enter('zrange', [key, start, stop]);
    const ordered = this.peekZset(key)?.ordered() ?? [];
    const [from, to] = sliceRange(ordered.length, start, stop);
    return ordered.slice(from, to + 1).map(deserialize);
  }

  async lpush(key: string, ...values: unknown[]): Promise<number> {
    await this.enter('lpush', [key, ...values]);
    const list = this.list(key);
    for (const value of values) list.unshift(serialize(value));
    return list.length;
  }

  async lrange(key: string, start: number, stop: number): Promise<unknown[]> {
    await this.enter('lrange', [key, start, stop]);
    const list = this.peekList(key) ?? [];
    const [from, to] = sliceRange(list.length, start, stop);
    return list.slice(from, to + 1).map(deserialize);
  }

  async ltrim(key: string, start: number, stop: number): Promise<'OK'> {
    await this.enter('ltrim', [key, start, stop]);
    const list = this.peekList(key);
    if (list === undefined) return OK;
    const [from, to] = sliceRange(list.length, start, stop);
    const kept = list.slice(from, to + 1);
    if (kept.length === 0) this.entries.delete(key);
    else list.splice(0, list.length, ...kept);
    return OK;
  }

  async eval(script: string, keys: string[], args: unknown[]): Promise<unknown> {
    await this.enter('eval', [script, keys, args]);
    this.loadedScripts.set(sha1(script), script);
    return this.runScript(script, keys, args);
  }

  async evalsha(sha: string, keys: string[], args: unknown[]): Promise<unknown> {
    await this.enter('evalsha', [sha, keys, args]);
    const script = this.loadedScripts.get(sha);
    if (script === undefined) throw new Error(NOSCRIPT);
    return this.runScript(script, keys, args);
  }

  private async enter(command: string, args: unknown[]): Promise<void> {
    this.calls.push({ command, args });
    const fault = this.fault ?? this.commandFaults.get(command);
    if (fault !== undefined) throw fault;
    if (this.hungCommands.has(command)) await new Promise<never>(() => undefined);
    const delay = this.commandDelays.get(command);
    if (delay !== undefined) await new Promise<void>((resolve) => setTimeout(resolve, delay));
  }

  private runScript(script: string, keys: string[], args: unknown[]): unknown {
    const run = this.scriptFor(script);
    if (run === undefined) {
      const head = script.trim().split('\n')[0] ?? '';
      throw new UnsupportedScriptError(`FakeRedis cannot run this Lua script: ${head}`);
    }
    return run(keys, args);
  }

  private scriptFor(script: string): ScriptRun | undefined {
    if (/redis\.call\("INCRBY", key, incrementBy\)/.test(script)) return this.fixedWindowLimit;
    if (/local value = redis\.call\('GET', key\)/.test(script)) return this.fixedWindowRemaining;
    if (/percentageInCurrent/.test(script) && /redis\.call\("INCRBY", currentKey/.test(script)) {
      return this.slidingWindowLimit;
    }
    if (script.includes('contact outbox admission: score and cap')) return this.outboxAdmit;
    if (script.includes("redis.call('HINCRBY', KEYS[2], ARGV[1], ARGV[3])")) {
      return this.outboxFailure;
    }
    if (script.includes("redis.call('ZADD', KEYS[3], ARGV[3], ARGV[1])")) return this.outboxGiveUp;
    if (script.includes("redis.call('EXISTS', KEYS[4])")) return this.outboxOrphan;
    if (script.includes("identical-question lock: release only the holder's")) {
      return this.ownedLockRelease;
    }
    if (script.includes("redis.call('DEL', KEYS[2])") && script.includes('ZSCORE')) {
      return this.outboxDiscard;
    }
    return undefined;
  }

  private readonly fixedWindowLimit: ScriptRun = (keys, args) => {
    const [key, dynamicLimitKey] = keys;
    const [tokens, windowMs, incrementBy] = args.map(Number);
    const effectiveLimit = this.effectiveLimit(dynamicLimitKey, tokens ?? 0);
    const used = this.add(key ?? '', incrementBy ?? 1);
    if (used === incrementBy) this.expireInMs(key ?? '', windowMs ?? 0);
    return [used, effectiveLimit];
  };

  private readonly fixedWindowRemaining: ScriptRun = ([key = '', dynamicLimitKey], args) => {
    const effectiveLimit = this.effectiveLimit(dynamicLimitKey, Number(args[0] ?? 0));
    return [effectiveLimit - this.counter(key), effectiveLimit];
  };

  private readonly slidingWindowLimit: ScriptRun = (keys, args) => {
    const [currentKey = '', previousKey = '', dynamicLimitKey] = keys;
    const [tokens = 0, now = 0, windowMs = 1, incrementBy = 1] = args.map(Number);
    const effectiveLimit = this.effectiveLimit(dynamicLimitKey, tokens);
    const current = this.counter(currentKey);
    const share = (now % windowMs) / windowMs;
    const previous = Math.floor((1 - share) * this.counter(previousKey));
    if (incrementBy > 0 && previous + current >= effectiveLimit) return [-1, effectiveLimit];
    const next = this.add(currentKey, incrementBy);
    if (next === incrementBy) {
      this.expireInMs(currentKey, windowMs * 2 + SLIDING_EXPIRY_SLACK_MS);
    }
    return [effectiveLimit - (next + previous), effectiveLimit];
  };

  private readonly outboxAdmit: ScriptRun = ([outbox = '', attempts = '', message = ''], args) => {
    const [id = '', rawScore, rawCap, initial = ''] = args.map(String);
    const score = Number(rawScore);
    const cap = Number(rawCap);
    if (Number.isNaN(score) || Number.isNaN(cap)) {
      throw new Error('contact outbox admission: score and cap must be numbers');
    }
    if (this.live(message) === undefined) return ADMISSION_REPLY.messageMissing;
    const pending = this.peekZset(outbox);
    const previous = pending?.scores.get(id);
    if (previous !== undefined) {
      this.hashSet(attempts, { [id]: initial });
      this.zsetAdd(outbox, [{ score: Math.max(score, previous + 1), member: id }]);
      return ADMISSION_REPLY.alreadyPending;
    }
    if ((pending?.scores.size ?? 0) >= cap) return ADMISSION_REPLY.full;
    this.hashSet(attempts, { [id]: initial });
    this.zsetAdd(outbox, [{ score, member: id }]);
    return ADMISSION_REPLY.admitted;
  };

  private readonly ownedLockRelease: ScriptRun = ([key = ''], [holder]) => {
    if (this.live(key)?.value !== holder) return RELEASE_REPLY.kept;
    this.entries.delete(key);
    return RELEASE_REPLY.released;
  };

  private readonly outboxFailure: ScriptRun = ([outbox = '', attempts = ''], args) => {
    const [id = '', queuedAt, amount] = args.map(String);
    if (!this.isUnchanged(outbox, id, queuedAt)) return ENTRY_REPLY.changed;
    this.hashAdd(attempts, id, Number(amount));
    return ENTRY_REPLY.applied;
  };

  private readonly outboxGiveUp: ScriptRun = ([outbox = '', attempts = '', gaveUp = ''], args) => {
    const [id = '', queuedAt, now, floor, ttlSeconds] = args.map(String);
    if (!this.isUnchanged(outbox, id, queuedAt)) return ENTRY_REPLY.changed;
    this.dropEntry(outbox, attempts, id);
    const stale = [...(this.peekZset(gaveUp)?.scores ?? [])].filter(
      ([, score]) => score <= Number(floor),
    );
    this.zsetRemove(
      gaveUp,
      stale.map(([member]) => member),
    );
    this.zsetAdd(gaveUp, [{ score: Number(now), member: id }]);
    this.expireInMs(gaveUp, Number(ttlSeconds) * MS_PER_SECOND);
    return ENTRY_REPLY.applied;
  };

  private readonly outboxOrphan: ScriptRun = (
    [outbox = '', attempts = '', gaveUp = '', message = ''],
    args,
  ) => {
    const [id = '', queuedAt] = args.map(String);
    if (!this.isUnchanged(outbox, id, queuedAt)) return ENTRY_REPLY.changed;
    if (this.live(message) !== undefined) return ENTRY_REPLY.changed;
    this.dropEntry(outbox, attempts, id);
    this.zsetRemove(gaveUp, [id]);
    return ENTRY_REPLY.applied;
  };

  private readonly outboxDiscard: ScriptRun = ([outbox = '', message = '', gaveUp = ''], args) => {
    const [id = ''] = args.map(String);
    const pending = this.peekZset(outbox)?.scores.has(id) === true;
    if (pending && this.live(message) !== undefined) return DISCARD_REPLY.pending;
    if (!this.peekZset(gaveUp)?.scores.has(id)) this.entries.delete(message);
    return DISCARD_REPLY.discarded;
  };

  private isUnchanged(outbox: string, id: string, queuedAt: string | undefined): boolean {
    return this.peekZset(outbox)?.scores.get(id) === Number(queuedAt);
  }

  private dropEntry(outbox: string, attempts: string, id: string): void {
    this.zsetRemove(outbox, [id]);
    const hash = this.peekHash(attempts);
    hash?.delete(id);
    if (hash?.size === 0) this.entries.delete(attempts);
  }

  private effectiveLimit(dynamicLimitKey: string | undefined, fallback: number): number {
    if (dynamicLimitKey === undefined || dynamicLimitKey === '') return fallback;
    const stored = this.live(dynamicLimitKey)?.value;
    return typeof stored === 'string' ? Number(stored) : fallback;
  }

  private counter(key: string): number {
    const value = this.live(key)?.value;
    return typeof value === 'string' ? Number(value) : 0;
  }

  private add(key: string, by: number): number {
    const entry = this.live(key);
    const next = Number(entry?.value ?? 0) + by;
    this.entries.set(key, { ...entry, value: String(next) });
    return next;
  }

  private expireInMs(key: string, ms: number, option?: ExpireOption): 0 | 1 {
    const entry = this.live(key);
    if (entry === undefined) return 0;
    const next = this.now() + ms;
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

  private live(key: string): Entry | undefined {
    const entry = this.entries.get(key);
    if (entry?.expiresAt !== undefined && entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  private peekHash(key: string): Map<string, string> | undefined {
    const value = this.live(key)?.value;
    return value instanceof Map ? value : undefined;
  }

  private peekZset(key: string): SortedSet | undefined {
    const value = this.live(key)?.value;
    return value instanceof SortedSet ? value : undefined;
  }

  private peekList(key: string): string[] | undefined {
    const value = this.live(key)?.value;
    return Array.isArray(value) ? value : undefined;
  }

  private hash(key: string): Map<string, string> {
    const existing = this.peekHash(key);
    if (existing !== undefined) return existing;
    const fresh = new Map<string, string>();
    this.entries.set(key, { value: fresh });
    return fresh;
  }

  private hashAdd(key: string, field: string, by: number): number {
    const hash = this.hash(key);
    const next = Number(hash.get(field) ?? 0) + by;
    hash.set(field, String(next));
    return next;
  }

  private hashSet(key: string, fields: Record<string, unknown>): number {
    const hash = this.hash(key);
    const added = Object.keys(fields).filter((field) => !hash.has(field)).length;
    for (const [field, value] of Object.entries(fields)) hash.set(field, serialize(value));
    return added;
  }

  private members(key: string): Set<string> {
    const value = this.live(key)?.value;
    if (value instanceof Set) return value;
    const fresh = new Set<string>();
    this.entries.set(key, { value: fresh });
    return fresh;
  }

  private zsetAdd(key: string, pairs: ScoreMember[]): number {
    let zset = this.peekZset(key);
    if (zset === undefined) {
      zset = new SortedSet();
      this.entries.set(key, { value: zset });
    }
    let added = 0;
    for (const { score, member } of pairs) {
      const name = serialize(member);
      if (!zset.scores.has(name)) added += 1;
      zset.scores.set(name, score);
    }
    return added;
  }

  private zsetRemove(key: string, members: string[]): number {
    const zset = this.peekZset(key);
    if (zset === undefined) return 0;
    const removed = members.filter((member) => zset.scores.delete(member)).length;
    if (zset.scores.size === 0) this.entries.delete(key);
    return removed;
  }

  private list(key: string): string[] {
    const existing = this.peekList(key);
    if (existing !== undefined) return existing;
    const fresh: string[] = [];
    this.entries.set(key, { value: fresh });
    return fresh;
  }
}

function sha1(text: string): string {
  return createHash('sha1').update(text).digest('hex');
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped.replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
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

  hdel(key: string, ...fields: string[]): this {
    return this.push(() => this.redis.hdel(key, ...fields));
  }

  sadd(key: string, member: unknown, ...members: unknown[]): this {
    return this.push(() => this.redis.sadd(key, member, ...members));
  }

  zadd(key: string, first: ScoreMember, ...rest: ScoreMember[]): this {
    return this.push(() => this.redis.zadd(key, first, ...rest));
  }

  zrem(key: string, ...members: unknown[]): this {
    return this.push(() => this.redis.zrem(key, ...members));
  }

  zremrangebyscore(key: string, min: number, max: number): this {
    return this.push(() => this.redis.zremrangebyscore(key, min, max));
  }

  lpush(key: string, ...values: unknown[]): this {
    return this.push(() => this.redis.lpush(key, ...values));
  }

  ltrim(key: string, start: number, stop: number): this {
    return this.push(() => this.redis.ltrim(key, start, stop));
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
