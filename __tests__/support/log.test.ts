import { describe, expect, it } from 'vitest';
import { log } from '@/lib/log/log';
import { spyOnLog } from '@/tests/support/log';

describe('the shared log spy', () => {
  it('records the message and context of each level', () => {
    const spy = spyOnLog();
    log.info('hello', { a: 1 });
    log.warn('careful');
    log.error('boom', { code: 7 });

    expect(spy.info).toHaveBeenCalledWith('hello', { a: 1 });
    expect(spy.warn).toHaveBeenCalledWith('careful');
    expect(spy.error).toHaveBeenCalledWith('boom', { code: 7 });
    spy.restore();
  });

  it('silences output while spying', () => {
    const written: unknown[] = [];
    const stdout = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: unknown) => {
      written.push(chunk);
      return true;
    }) as typeof process.stdout.write;
    const spy = spyOnLog();
    try {
      log.error('silent');
    } finally {
      spy.restore();
      process.stdout.write = stdout;
    }
    expect(written).toEqual([]);
  });

  it('restores the real logger methods', () => {
    const before = log.info;
    const spy = spyOnLog();
    expect(log.info).not.toBe(before);
    spy.restore();
    expect(log.info).toBe(before);
  });
});
