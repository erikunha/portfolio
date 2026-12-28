import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shellResponses } from '@/content/shell-commands';
import { SHELL_LIMITS, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { setupUser } from '@/tests/support/user';
import { InteractiveShell } from './InteractiveShell.client';

const LOCALE = SITE_LOCALE.en;
const QUESTION = 'slow question';
const DRAFT = 'a second thought';

describe('retry after a timeout', () => {
  const posts: string[] = [];
  const field = () => screen.getByRole<HTMLInputElement>('textbox');
  const retry = () => screen.getByRole('button', { name: shellStates[LOCALE].retryLabel });
  const expire = () => act(() => vi.advanceTimersByTimeAsync(SHELL_LIMITS.requestTimeoutMs));

  async function timedOut() {
    render(<InteractiveShell locale={LOCALE} ui={shellUi[LOCALE]} chrome={shellChrome[LOCALE]} />);
    const user = setupUser();
    await user.type(field(), `${QUESTION}{Enter}`);
    await expire();
    return user;
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    posts.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        posts.push((JSON.parse(String(init.body)) as { question: string }).question);
        return new Promise<Response>(() => undefined);
      }),
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the draft the reader typed, and still keeps it when the retry fails', async () => {
    const user = await timedOut();
    await user.clear(field());
    await user.type(field(), DRAFT);

    await user.click(retry());

    expect(posts).toEqual([QUESTION, QUESTION]);
    expect(field().value).toBe(DRAFT);

    await expire();

    expect(field().value).toBe(DRAFT);
  });

  it.each([
    ['a toolbar button', () => screen.getByRole('button', { name: 'help' })],
    ['retry', retry],
  ])('leaves the draft one Down away when %s runs after Up', async (_case, control) => {
    const user = await timedOut();
    await user.clear(field());
    await user.type(field(), `${DRAFT}{ArrowUp}`);
    expect(field().value).toBe(QUESTION);

    await user.click(control());
    await user.type(field(), '{ArrowDown}');

    expect(field().value).toBe(DRAFT);
  });

  it('empties the field that only holds the question being retried', async () => {
    const user = await timedOut();
    expect(field().value).toBe(QUESTION);

    await user.click(retry());

    expect(field().value).toBe('');

    await expire();

    expect(field().value).toBe(QUESTION);
  });
});

describe('a toolbar button pressed while the field holds something', () => {
  const field = () => screen.getByRole<HTMLInputElement>('textbox');
  const button = (name: string) => screen.getByRole('button', { name });
  const log = () => screen.getByRole('log').textContent;
  const ran = (command: string) => `${shellUi[LOCALE].prompt} ${command}`;

  beforeEach(() => {
    vi.stubGlobal('fetch', async () => Response.json(shellResponses[LOCALE]));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function open() {
    render(<InteractiveShell locale={LOCALE} ui={shellUi[LOCALE]} chrome={shellChrome[LOCALE]} />);
    return setupUser();
  }

  it('runs its command and keeps the draft the reader typed', async () => {
    const user = open();
    await user.type(field(), DRAFT);

    await user.click(button('help'));

    expect(log()).toContain(ran('help'));
    expect(field().value).toBe(DRAFT);

    await user.type(field(), '{ArrowUp}');
    expect(field().value).toBe('help');
  });

  it('still records a recalled command that is sent from the field', async () => {
    const user = open();
    await user.type(field(), 'help{Enter}');
    await user.type(field(), 'whois{Enter}');

    await user.type(field(), '{ArrowUp}{Enter}');
    await user.type(field(), '{ArrowUp}');

    expect(field().value).toBe('whois');
  });

  it('counts a field with only spaces as empty', async () => {
    const user = open();
    await user.type(field(), '   ');

    await user.click(button('help'));

    expect(field().value).toBe('help');
    expect(log()).not.toContain(ran('help'));
  });

  it('only fills an empty field, and swaps one button command for another', async () => {
    const user = open();

    await user.click(button('help'));
    expect(field().value).toBe('help');

    await user.click(button('whois'));
    expect(field().value).toBe('whois');
    expect(log()).not.toContain(ran('help'));
    expect(log()).not.toContain(ran('whois'));
  });
});
