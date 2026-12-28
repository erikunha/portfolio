import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodePlaces } from '@/lib/timezone/place-wire';
import { CITY_FILE_TIMEOUT_MS, cityStore } from './load-cities';

const FILE = encodePlaces({ cities: {}, countries: {}, zones: {} });
const answer = (body: unknown, status = 200) => Promise.resolve(Response.json(body, { status }));

describe('loading the city file', () => {
  const fetchFile = vi.fn<typeof fetch>();

  beforeEach(() => {
    cityStore.forget();
    fetchFile.mockReset();
    vi.stubGlobal('fetch', fetchFile);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks once for every caller of one language', async () => {
    fetchFile.mockReturnValue(answer(FILE));

    await Promise.all([cityStore.load('pt'), cityStore.load('pt')]);

    expect(fetchFile).toHaveBeenCalledTimes(1);
    expect(fetchFile.mock.calls[0]?.[0]).toBe('/cities/pt');
  });

  it.each([
    ['an error status', () => answer(FILE, 500)],
    ['a file it cannot read', () => answer({ zones: 1 })],
  ])('fails on %s and asks again on the next call', async (_name, failure) => {
    fetchFile.mockImplementationOnce(failure).mockReturnValueOnce(answer(FILE));

    await expect(cityStore.load('en')).rejects.toThrow();
    await expect(cityStore.load('en')).resolves.toMatchObject({ countries: {} });
  });

  it('gives up after its time limit', async () => {
    vi.useFakeTimers();
    fetchFile.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );

    const failed = expect(cityStore.load('en')).rejects.toThrow('aborted');
    await vi.advanceTimersByTimeAsync(CITY_FILE_TIMEOUT_MS);

    await failed;
  });
});
