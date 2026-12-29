import { afterEach, describe, expect, it, vi } from 'vitest';
import { shellAnswersPath } from '@/content/shell-answers-path';
import { shellResponses } from '@/content/shell-commands';
import { LOCAL_SHELL_COMMANDS } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { loadShellAnswers } from './shell-answers.client';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('shell answers, one file per language', () => {
  it('asks only for the file of its own language, once', async () => {
    const request = vi.fn(async () => Response.json(shellResponses[SITE_LOCALE.pt]));
    vi.stubGlobal('fetch', request);
    await loadShellAnswers(SITE_LOCALE.pt);
    await loadShellAnswers(SITE_LOCALE.pt);
    expect(request.mock.calls).toEqual([
      [shellAnswersPath(SITE_LOCALE.pt), { signal: expect.any(AbortSignal) }],
    ]);
  });

  it('asks again after a failed request', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal('fetch', request);
    await expect(loadShellAnswers(SITE_LOCALE.en)).rejects.toThrow('503');
    await expect(loadShellAnswers(SITE_LOCALE.en)).resolves.toEqual([]);
  });

  it.each(Object.values(SITE_LOCALE))('answers every local command in %s', (locale) => {
    expect(new Set(shellResponses[locale].flatMap((entry) => entry.commands))).toEqual(
      LOCAL_SHELL_COMMANDS,
    );
  });
});
