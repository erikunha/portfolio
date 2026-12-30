import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SECTION_ID } from '@/content/section-registry';
import { shellLoadingLabel, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { InteractiveShellLazy } from './InteractiveShellLazy.client';
import { runWhenIdle } from './when-idle.client';

const REQUEST = 7;

describe('work that waits for an idle page', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('runs on a timer where the browser has no idle callback', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    const task = vi.fn(() => Promise.resolve());

    runWhenIdle(task);
    await vi.runAllTimersAsync();

    expect(task).toHaveBeenCalledTimes(1);
  });

  it('never runs when it is cancelled before the timer fires', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    const task = vi.fn(() => Promise.resolve());

    runWhenIdle(task)();
    await vi.runAllTimersAsync();

    expect(task).not.toHaveBeenCalled();
  });

  it('handles a task whose chunk does not load', async () => {
    const task = Promise.reject(new Error('the chunk did not load'));
    const handled = vi.spyOn(task, 'catch');
    vi.stubGlobal('requestIdleCallback', (run: () => void) => run());

    runWhenIdle(() => task);

    expect(handled).toHaveBeenCalledTimes(1);
    await expect(handled.mock.results[0]?.value).resolves.toBeUndefined();
  });

  it('is cancelled when the shell that asked for it leaves', () => {
    const cancel = vi.fn();
    vi.stubGlobal('requestIdleCallback', () => REQUEST);
    vi.stubGlobal('cancelIdleCallback', cancel);

    render(
      <InteractiveShellLazy
        hostId={SECTION_ID.shell}
        locale={SITE_LOCALE.en}
        ui={shellUi[SITE_LOCALE.en]}
        chrome={shellChrome[SITE_LOCALE.en]}
        loadingLabel={shellLoadingLabel[SITE_LOCALE.en]}
      />,
    ).unmount();

    expect(cancel).toHaveBeenCalledWith(REQUEST);
  });
});
