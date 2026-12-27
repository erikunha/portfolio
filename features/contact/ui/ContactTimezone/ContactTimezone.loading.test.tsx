import { act, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setupUser } from '@/tests/support/user';
import { cityFile } from './ContactTimezone.cities';
import { copy, input, ONLINE_INSTANT, renderAt } from './ContactTimezone.setup';
import { forgetCities } from './load-cities';

const popup = () => document.querySelector<HTMLElement>('.ctz-popup');
const elapse = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

function answerAfter(milliseconds: number) {
  vi.stubGlobal(
    'fetch',
    () =>
      new Promise<Response>((resolve) => setTimeout(() => resolve(cityFile('en')), milliseconds)),
  );
}

async function openList() {
  const user = setupUser();
  renderAt(ONLINE_INSTANT);
  act(() => input().focus());
  await user.keyboard('{ArrowDown}');
  return user;
}

beforeEach(() => {
  forgetCities();
});

describe('ContactTimezone while the city list is on its way', () => {
  it('says it is loading only once the answer takes 300 ms', async () => {
    answerAfter(5000);
    await openList();

    await elapse(299);
    expect(popup()?.hidden).toBe(true);

    await elapse(1);
    expect(popup()?.hidden).toBe(false);
    expect(popup()?.textContent).toContain(copy.search.loading);
  });

  it('never says it is loading when the answer comes sooner', async () => {
    answerAfter(200);
    await openList();

    await elapse(200);
    await elapse(400);

    expect(popup()?.textContent).not.toContain(copy.search.loading);
    expect(screen.queryAllByRole('option')).not.toHaveLength(0);
  });

  it('keeps the typed text and picks nothing on Enter before the list arrives', async () => {
    answerAfter(5000);
    const user = await openList();
    await user.type(input(), 'tokyo');

    await user.keyboard('{Enter}');
    expect((input() as HTMLInputElement).value).toBe('tokyo');

    await elapse(5000);
    expect((input() as HTMLInputElement).value).toBe('tokyo');
    expect(screen.getByRole('option', { name: /Tokyo/ })).toBeTruthy();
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
