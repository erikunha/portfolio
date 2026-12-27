import { within } from '@testing-library/react';
import { act, createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { STREAM_ERR_SENTINEL } from '@/lib/http/stream-protocol';
import { setupUser } from '@/tests/support/user';

const QUESTION = 'why hire you?';
const WORDS = {
  [SITE_LOCALE.en]: {
    empty: '(empty response. Try again.)',
    complete: 'answer complete',
    noAnswer: 'error: no answer came back. Try again.',
    retry: 'Retry the last question',
    notStarted: 'ask: 500 no answer came back. Try again.',
    cut: 'error: server words',
    writeTo: 'or write to',
  },
  [SITE_LOCALE.pt]: {
    empty: '(resposta vazia. Tente de novo.)',
    complete: 'resposta completa',
    noAnswer: 'erro: a resposta não chegou. Tente de novo.',
    retry: 'Tentar de novo a última pergunta',
    notStarted: 'ask: 500 a resposta não chegou. Tente de novo.',
    cut: 'erro: server words',
    writeTo: 'ou escreva para',
  },
};

let mounted: MountedClient | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

async function ask(locale: SiteLocale, reply: string | (() => Response)) {
  const fetchMock = vi.fn(async () => (typeof reply === 'string' ? new Response(reply) : reply()));
  vi.stubGlobal('fetch', fetchMock);
  const { InteractiveShell } = await import('./InteractiveShell.client');
  mounted = await mountClient(
    createElement(InteractiveShell, { locale, ui: shellUi[locale], chrome: shellChrome[locale] }),
  );
  const view = within(mounted.container);
  const input = view.getByRole<HTMLInputElement>('textbox', { name: shellUi[locale].inputLabel });
  const user = setupUser();
  await user.type(input, QUESTION);
  await act(async () => user.keyboard('{Enter}'));
  return { view, input, user, fetchMock };
}

describe.each(Object.values(SITE_LOCALE))('a question that brought no text (%s)', (locale) => {
  const words = WORDS[locale];

  it('does not call an empty answer complete and gives the question back', async () => {
    const { view, input } = await ask(locale, '');

    expect(view.getByRole('log').textContent).toContain(words.empty);
    expect(view.getByRole('status').textContent).not.toContain(words.complete);
    expect(input.value).toBe(QUESTION);
  });

  it('says no answer came when the server gave up, and asks again from the button', async () => {
    const { view, user, fetchMock } = await ask(locale, `${STREAM_ERR_SENTINEL}server words`);

    expect(view.getByRole('log').textContent).toContain(words.noAnswer);
    await act(async () => user.click(view.getByRole('button', { name: words.retry })));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      'the server gave up after some text',
      () => new Response(`Erik${STREAM_ERR_SENTINEL}server words`),
      'cut',
      false,
    ],
    [
      'the server gave up before any text',
      () => new Response(`${STREAM_ERR_SENTINEL}server words`),
      'noAnswer',
      true,
    ],
    [
      'the stream never started',
      () => Response.json({ error: 'server words' }, { status: 500 }),
      'notStarted',
      true,
    ],
    ['the answer had no body', () => new Response(null), 'noAnswer', false],
  ] as const)('offers to ask again when %s', async (_name, reply, sentence, writeTo) => {
    const { view, user, fetchMock } = await ask(locale, reply);
    const log = view.getByRole('log');

    expect(log.textContent).toContain(words[sentence]);
    expect(log.textContent?.includes(words.writeTo)).toBe(writeTo);
    expect(view.getByRole('status').textContent).not.toContain(words.complete);
    await act(async () => user.click(view.getByRole('button', { name: words.retry })));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
