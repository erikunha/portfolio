import { type MockInstance, vi } from 'vitest';
import { log } from '@/lib/log/log';

export interface LogSpy {
  info: MockInstance<typeof log.info>;
  warn: MockInstance<typeof log.warn>;
  error: MockInstance<typeof log.error>;
  restore: () => void;
}

export function spyOnLog(): LogSpy {
  const info = vi.spyOn(log, 'info').mockImplementation(() => undefined);
  const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined);
  const error = vi.spyOn(log, 'error').mockImplementation(() => undefined);
  return {
    info,
    warn,
    error,
    restore: () => {
      info.mockRestore();
      warn.mockRestore();
      error.mockRestore();
    },
  };
}
