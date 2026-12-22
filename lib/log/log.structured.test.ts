import { readFileSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import type { LoggerOptions } from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeRedisModule, sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

describe('lib/log/log.ts foundation', () => {
  it('declares pino as a runtime dep and pino-pretty as a dev dep', () => {
    // behavioral-test-allow: reads package.json to assert installed deps, not source structure
    const pkg = JSON.parse(readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    expect(pkg.dependencies?.pino).toBeDefined();
    expect(pkg.devDependencies?.['pino-pretty']).toBeDefined();
  });

  it('exports a log object with callable info/warn/error methods', async () => {
    const { log } = await import('@/lib/log/log');
    expect(typeof log.info).toBe('function');
    expect(typeof log.warn).toBe('function');
    expect(typeof log.error).toBe('function');
    expect(() => log.info('test message')).not.toThrow();
    expect(() => log.warn('test message', { requestId: 'rid' })).not.toThrow();
    expect(() => log.error('test message', { err: new Error('x') })).not.toThrow();
  });

  it('does NOT export withRequestContext or currentRequestId', async () => {
    const mod = await import('@/lib/log/log');
    expect('withRequestContext' in mod).toBe(false);
    expect('currentRequestId' in mod).toBe(false);
  });

  it('falls back to a JSON console line under the Edge runtime', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    vi.resetModules();
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { log } = await import('@/lib/log/log');
    log.info('edge message', { requestId: 'rid-edge' });
    expect(consoleSpy).toHaveBeenCalledOnce();
    const emitted = JSON.parse(String(consoleSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(emitted.level).toBe('info');
    expect(emitted.msg).toBe('edge message');
    expect(emitted.requestId).toBe('rid-edge');
    consoleSpy.mockRestore();
    vi.unstubAllEnvs();
  });

  it('log.warn falls back to JSON console line under Edge runtime', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    vi.resetModules();
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { log } = await import('@/lib/log/log');
    log.warn('edge warn', { requestId: 'rid-warn' });
    expect(consoleSpy).toHaveBeenCalledOnce();
    const emitted = JSON.parse(String(consoleSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(emitted.level).toBe('warn');
    expect(emitted.msg).toBe('edge warn');
    consoleSpy.mockRestore();
    vi.unstubAllEnvs();
  });

  it('log.error falls back to JSON console line under Edge runtime', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    vi.resetModules();
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { log } = await import('@/lib/log/log');
    log.error('edge error', { requestId: 'rid-err' });
    expect(consoleSpy).toHaveBeenCalledOnce();
    const emitted = JSON.parse(String(consoleSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(emitted.level).toBe('error');
    expect(emitted.msg).toBe('edge error');
    consoleSpy.mockRestore();
    vi.unstubAllEnvs();
  });
});

async function loadNodeLog(nodeEnv: string | undefined) {
  const lines: string[] = [];
  const transports: unknown[] = [];
  vi.resetModules();
  vi.stubEnv('NODE_ENV', nodeEnv);
  vi.doMock('pino', async () => {
    const { default: pino } = await vi.importActual<typeof import('pino')>('pino');
    const capture = ({ transport, ...options }: LoggerOptions) => {
      transports.push(transport);
      return pino(options, { write: (line: string) => void lines.push(line) });
    };
    return { default: Object.assign(capture, { stdSerializers: pino.stdSerializers }) };
  });
  const { log } = await import('@/lib/log/log');
  const records = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  return { log, records, transports };
}

describe('log records on the Node runtime', () => {
  afterEach(() => {
    vi.doUnmock('pino');
  });

  it.each([
    ['info', 30],
    ['warn', 40],
    ['error', 50],
  ] as const)('writes %s with its message, context and environment', async (method, level) => {
    const { log, records } = await loadNodeLog('production');
    log[method]('with context', { requestId: 'rid', err: new Error('kv down') });
    log[method]('without context');

    expect(records()).toEqual([
      expect.objectContaining({
        level,
        msg: 'with context',
        env: 'production',
        requestId: 'rid',
        err: expect.objectContaining({ message: 'kv down' }),
      }),
      expect.objectContaining({ level, msg: 'without context', env: 'production' }),
    ]);
  });

  it('labels a record unknown when the environment is not set', async () => {
    const { log, records } = await loadNodeLog(undefined);
    log.info('event');
    expect(records()).toEqual([expect.objectContaining({ env: 'unknown' })]);
  });

  it('prettifies output in development only', async () => {
    expect((await loadNodeLog('development')).transports).toEqual([
      expect.objectContaining({ target: 'pino-pretty' }),
    ]);
    expect((await loadNodeLog('production')).transports).toEqual([undefined]);
  });
});

describe('route integration: structured logging through the facade', () => {
  const resendSendMock = vi.fn();
  let logs: LogSpy;

  beforeEach(async () => {
    vi.resetModules();
    logs = (await import('@/tests/support/log')).spyOnLog();
    redis.recover();
    await redis.flushall();
    resendSendMock.mockReset();
    vi.stubEnv('RESEND_API_KEY', 'fake-key-for-tests');

    vi.doMock('@/lib/redis/redis', () => fakeRedisModule(redis));
    vi.doMock('resend', () => ({
      Resend: class {
        emails = { send: resendSendMock };
      },
    }));
  });

  afterEach(() => {
    logs.restore();
    vi.doUnmock('@/lib/redis/redis');
    vi.doUnmock('resend');
  });

  function makeRequest(body: Record<string, unknown>): NextRequest {
    return new NextRequest('http://localhost/api/contact', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    });
  }

  it('/api/contact emits a structured log carrying requestId on the KV-failure path', async () => {
    redis.failCommand('set', new Error('real@example.com: A private message'));
    const { POST } = await import('@/app/api/contact/route');
    await POST(
      makeRequest({
        name: 'Real Name',
        email: 'real@example.com',
        message: 'A perfectly long-enough legitimate message',
      }),
    );

    expect(logs.error).toHaveBeenCalledWith(expect.any(String), {
      requestId: expect.any(String),
      msgId: expect.any(String),
    });
    expect(JSON.stringify(logs.error.mock.calls)).not.toContain('real@example.com');
    expect(JSON.stringify(logs.error.mock.calls)).not.toContain('A private message');
  });

  it('/api/contact emits a structured honeypot log carrying requestId', async () => {
    const { POST } = await import('@/app/api/contact/route');
    await POST(
      makeRequest({
        name: 'Real Name',
        email: 'real@example.com',
        message: 'A perfectly long-enough legitimate message',
        field_company: 'bot-filled',
      }),
    );

    expect(logs.info).toHaveBeenCalledWith(
      expect.stringMatching(/honeypot/i),
      expect.objectContaining({ requestId: expect.any(String) }),
    );
  });
});
