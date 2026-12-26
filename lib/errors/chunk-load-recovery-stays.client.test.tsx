import { act, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHUNK_RECOVERY_STORAGE_KEY,
  recoverFromChunkLoadError,
} from '@/lib/errors/chunk-load-recovery.client';
import { requestChunkRecovery } from '@/lib/errors/request-chunk-recovery.client';
import { setupUser } from '@/tests/support/user';

const HTTP_OK = 200;
const HTTP_NOT_FOUND = 404;
const LOST = new Error('Failed to load chunk /_next/static/chunks/a.js');

function Field({ multiline }: { multiline: boolean }) {
  const [value, setValue] = useState('');
  const Tag = multiline ? 'textarea' : 'input';
  return <Tag aria-label="field" value={value} onChange={(e) => setValue(e.target.value)} />;
}

describe('chunk recovery that has to leave the page alone', () => {
  const reload = vi.fn();
  const stays = vi.fn();
  let status = HTTP_NOT_FOUND;

  async function lose(asked?: boolean): Promise<void> {
    vi.useFakeTimers();
    recoverFromChunkLoadError(LOST, stays, asked);
    await act(() => vi.advanceTimersByTimeAsync(0));
  }

  beforeEach(() => {
    status = HTTP_NOT_FOUND;
    window.sessionStorage.clear();
    vi.stubGlobal('location', { ...window.location, reload });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status })),
    );
  });
  afterEach(() => {
    reload.mockReset();
    stays.mockReset();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ['an input', false],
    ['a textarea', true],
  ])('keeps the page while %s controlled by React holds typed text', async (_case, multiline) => {
    render(<Field multiline={multiline} />);
    await setupUser().type(screen.getByRole('textbox'), 'half a sentence');

    await lose();

    expect(reload).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('keeps the page for a value that arrived without any event, as autofill does', async () => {
    render(<input aria-label="field" />);
    screen.getByRole<HTMLInputElement>('textbox').value = 'Ada';

    await lose();

    expect(reload).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledTimes(1);
  });

  it('reloads when every field is empty, and says nothing to the panel', async () => {
    render(<Field multiline={false} />);

    await lose();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(stays).not.toHaveBeenCalled();
  });

  it('reloads although a checkbox and a radio button carry their usual value', async () => {
    render(
      <>
        <input type="checkbox" />
        <input type="radio" />
      </>,
    );

    await lose();

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('holds a check still waiting once the visitor asks for a file, and only that one', async () => {
    const answer = Promise.withResolvers<void>();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await answer.promise;
        return new Response(null, { status });
      }),
    );
    vi.useFakeTimers();
    recoverFromChunkLoadError(LOST, stays);

    requestChunkRecovery(null, undefined, true);
    answer.resolve();
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(reload).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledTimes(1);
    await lose();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads for a load that the visitor asked for', async () => {
    await lose(true);

    expect(reload).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('says that the page stays when it already reloaded a moment ago', async () => {
    window.sessionStorage.setItem(CHUNK_RECOVERY_STORAGE_KEY, String(Date.now()));

    await lose();

    expect(reload).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledTimes(1);
  });

  it('says that the page stays when session storage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });

    await lose();

    expect(reload).not.toHaveBeenCalled();
    expect(stays).toHaveBeenCalledTimes(1);
  });

  it('says nothing while the server still has the chunk', async () => {
    status = HTTP_OK;

    await lose(true);

    expect(stays).not.toHaveBeenCalled();
  });

  it('answers the small request function that every chunk carries', async () => {
    vi.useFakeTimers();
    requestChunkRecovery(LOST, stays, true);
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(stays).toHaveBeenCalledTimes(1);
  });
});
