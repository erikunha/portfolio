import { act, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setupUser } from '@/tests/support/user';
import { cityFile } from './ContactTimezone.cities.fake';
import { copy, input, ONLINE_INSTANT, renderAt, setVisibility } from './ContactTimezone.setup';
import { cityStore } from './load-cities';

const elapse = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));
const announcesLoading = () =>
  screen.getAllByRole('status').some((status) => status.textContent === copy.search.loading);

function holdAnswer() {
  const { promise: held, resolve } = Promise.withResolvers<Response>();
  vi.stubGlobal('fetch', () => held);
  return () => act(async () => resolve(cityFile('en')));
}

async function openList() {
  const user = setupUser();
  renderAt(ONLINE_INSTANT);
  act(() => input().focus());
  await user.keyboard('{ArrowDown}');
  return user;
}

beforeEach(() => {
  cityStore.forget();
});

describe('ContactTimezone while the city list is on its way', () => {
  it('says it is loading only once the answer takes 300 ms', async () => {
    holdAnswer();
    await openList();

    await elapse(299);
    expect(announcesLoading()).toBe(false);

    await elapse(1);
    expect(announcesLoading()).toBe(true);
  });

  it('never says it is loading when the answer comes sooner', async () => {
    const answer = holdAnswer();
    await openList();

    await elapse(200);
    await answer();
    await elapse(400);

    expect(announcesLoading()).toBe(false);
    expect(screen.queryAllByRole('option')).not.toHaveLength(0);
  });

  it('keeps the typed text and picks nothing on Enter before the list arrives', async () => {
    const answer = holdAnswer();
    const user = await openList();
    await user.type(input(), 'tokyo');

    await user.keyboard('{Enter}');
    expect((input() as HTMLInputElement).value).toBe('tokyo');

    await answer();
    expect((input() as HTMLInputElement).value).toBe('tokyo');
    expect(screen.getByRole('option', { name: /Tokyo/ })).toBeTruthy();
  });

  it('announces that the list did not load', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
    renderAt(ONLINE_INSTANT);
    await elapse(0);

    const announced = screen.getAllByRole('status').map((status) => status.textContent);
    expect(announced).toContain(copy.location.failed);
  });

  it.each(['the retry button', 'the network coming back'])(
    'moves focus to the search field when %s takes the focused button away',
    async (trigger) => {
      let online = false;
      vi.stubGlobal('fetch', () =>
        online ? Promise.resolve(cityFile('en')) : Promise.reject(new TypeError('offline')),
      );
      const user = setupUser();
      renderAt(ONLINE_INSTANT);
      await elapse(0);
      const retry = screen.getByRole('button', { name: copy.location.retry });
      act(() => retry.focus());

      online = true;
      if (trigger === 'the retry button') await user.click(retry);
      else act(() => void window.dispatchEvent(new Event('online')));
      await elapse(0);

      expect(document.activeElement).toBe(input());
    },
  );

  it('moves focus to the search field on a press that does not focus the button', async () => {
    let online = false;
    vi.stubGlobal('fetch', () =>
      online ? Promise.resolve(cityFile('en')) : Promise.reject(new TypeError('offline')),
    );
    renderAt(ONLINE_INSTANT);
    await elapse(0);

    online = true;
    act(() => screen.getByRole('button', { name: copy.location.retry }).click());
    await elapse(0);

    expect(document.activeElement).toBe(input());
  });

  it('keeps the retry button and its focus when the reader comes back to the tab', async () => {
    const asked = vi.fn(() => Promise.reject(new TypeError('offline')));
    vi.stubGlobal('fetch', asked);
    renderAt(ONLINE_INSTANT);
    await elapse(0);
    act(() => screen.getByRole('button', { name: copy.location.retry }).focus());

    setVisibility('hidden');
    setVisibility('visible');
    await elapse(0);

    expect(asked).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: copy.location.retry }));
  });

  it('loads the list by itself when the browser comes back online', async () => {
    let online = false;
    vi.stubGlobal('fetch', () =>
      online ? Promise.resolve(cityFile('en')) : Promise.reject(new TypeError('offline')),
    );
    renderAt(ONLINE_INSTANT);
    await elapse(0);
    expect(screen.getByRole('button', { name: copy.location.retry })).toBeTruthy();

    online = true;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await elapse(0);

    expect(screen.queryByRole('button', { name: copy.location.retry })).toBeNull();
  });
});
