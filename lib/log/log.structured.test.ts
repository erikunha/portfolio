import { readFileSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

describe('route integration: structured logging through the facade', () => {
  const logInfoMock = vi.fn();
  const logErrorMock = vi.fn();
  const redisSetMock = vi.fn();
  const resendSendMock = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    logInfoMock.mockReset();
    logErrorMock.mockReset();
    redisSetMock.mockReset();
    resendSendMock.mockReset();
    vi.stubEnv('RESEND_API_KEY', 'fake-key-for-tests');

    vi.doMock('@/lib/log/log', () => ({
      log: { info: logInfoMock, warn: vi.fn(), error: logErrorMock, debug: vi.fn() },
    }));
    vi.doMock('@/lib/redis/redis', () => ({ getRedis: vi.fn(() => ({ set: redisSetMock })) }));
    vi.doMock('@/lib/server/client-ip', () => ({ getClientIp: vi.fn(() => '127.0.0.1') }));
    vi.doMock('@/lib/rate-limit/rate-limit', () => ({
      getContactLimit: vi.fn(() => ({ limit: vi.fn(async () => ({ success: true })) })),
    }));
    vi.doMock('@/lib/server/ip-hash', () => ({
      hashIp: vi.fn(async () => 'hashed-ip-test'),
    }));
    vi.doMock('resend', () => ({
      Resend: class {
        emails = { send: resendSendMock };
      },
    }));
  });

  afterEach(() => {
    vi.doUnmock('@/lib/log/log');
    vi.doUnmock('@/lib/rate-limit/rate-limit');
    vi.doUnmock('@/lib/server/client-ip');
    vi.doUnmock('@/lib/redis/redis');
    vi.doUnmock('@/lib/server/ip-hash');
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
    redisSetMock.mockRejectedValueOnce(new Error('real@example.com: A private message'));
    const { POST } = await import('@/app/api/contact/route');
    await POST(
      makeRequest({
        name: 'Real Name',
        email: 'real@example.com',
        message: 'A perfectly long-enough legitimate message',
      }),
    );

    expect(logErrorMock).toHaveBeenCalledWith(expect.any(String), {
      requestId: expect.any(String),
      msgId: expect.any(String),
    });
    expect(JSON.stringify(logErrorMock.mock.calls)).not.toContain('real@example.com');
    expect(JSON.stringify(logErrorMock.mock.calls)).not.toContain('A private message');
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

    expect(logInfoMock).toHaveBeenCalledWith(
      expect.stringMatching(/honeypot/i),
      expect.objectContaining({ requestId: expect.any(String) }),
    );
  });
});
