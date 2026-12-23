import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shellInput, submitQuestion } from '@/__tests__/helpers/InteractiveShell.setup';
import { flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { renderShell } from '@/__tests__/helpers/shell';
import { setupUser } from '@/tests/support/user';

const QUESTION = 'what does erik build';

describe('the shell puts a failed question back in the prompt', () => {
  let mounted: MountedClient;
  let failRequest: () => void = () => undefined;

  afterEach(() => {
    mounted?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function askAndHoldRequest(): Promise<HTMLElement> {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((_resolve, reject) => {
            failRequest = () => reject(new TypeError('Failed to fetch'));
          }),
      ),
    );
    mounted = await renderShell();
    await submitQuestion(mounted.container, QUESTION);
    return mounted.container;
  }

  async function failTheRequest(): Promise<void> {
    await act(async () => {
      failRequest();
    });
    await flushMicrotasks();
  }

  it('restores the question when the prompt was left alone', async () => {
    const container = await askAndHoldRequest();
    expect(shellInput(container).value).toBe('');

    await failTheRequest();

    expect(shellInput(container).value).toBe(QUESTION);
  });

  it('keeps what the visitor typed while the request was failing', async () => {
    const container = await askAndHoldRequest();
    await setupUser().type(shellInput(container), 'zzz test');

    await failTheRequest();

    expect(shellInput(container).value).toBe('zzz test');
  });

  it('does not refill a prompt the visitor typed into and emptied again', async () => {
    const container = await askAndHoldRequest();
    await setupUser().type(shellInput(container), 'x');
    await setupUser().clear(shellInput(container));

    await failTheRequest();

    expect(
      shellInput(container).value,
      'an emptied prompt is a choice: refilling it a moment later makes the next command append to the old question',
    ).toBe('');
  });

  it('restores again for the next failed question after an earlier edit', async () => {
    const container = await askAndHoldRequest();
    await setupUser().type(shellInput(container), 'x');
    await setupUser().clear(shellInput(container));
    await failTheRequest();

    await submitQuestion(container, 'second question');
    await failTheRequest();

    expect(shellInput(container).value).toBe('second question');
  });
});
