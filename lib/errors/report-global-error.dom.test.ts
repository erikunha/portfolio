import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportGlobalError } from '@/lib/errors/report-global-error.client';

const HTTP_NO_CONTENT = 204;

describe('reportGlobalError', () => {
  const fetchSpy = vi.fn(async () => new Response(null, { status: HTTP_NO_CONTENT }));

  beforeEach(() => {
    window.sessionStorage.clear();
    vi.stubGlobal('fetch', fetchSpy);
  });
  afterEach(() => {
    fetchSpy.mockClear();
    vi.unstubAllGlobals();
  });

  it.each([
    ['a string', 'thrown text'],
    ['a number', 42],
    ['a boolean', false],
    ['null', null],
    ['undefined', undefined],
    ['an error', new Error('thrown error')],
  ])('reports %s once', (_label, thrown) => {
    reportGlobalError(thrown);
    reportGlobalError(thrown);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
