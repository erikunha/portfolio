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
  },
  [SITE_LOCALE.pt]: {
    empty: '(resposta vazia. Tente de novo.)',
    complete: 'resposta completa',
    noAnswer: 'erro: a resposta não chegou. Tente de novo.',
    retry: 'Tentar de novo a última pergunta',
  },
};

let mounted: MountedClient | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

async function ask(locale: SiteLocale, body: string) {
  const fetchMock = vi.fn(async () => new Response(body));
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
});
