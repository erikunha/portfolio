import { within } from '@testing-library/react';
import { Activity, act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import { fillShellState, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { RETRY_AFTER_HEADER } from '@/lib/http/stream-protocol';
import { MS_PER_SECOND, SECONDS_PER_MINUTE } from '@/lib/time/time';

const MODULE_WARMUP_TIMEOUT_MS = 30_000;
const WAIT_MINUTES = 10;
const PASSED_MINUTES = 5;
const HIDDEN_MINUTES = 3;
const ui = shellUi[SITE_LOCALE.en];
const states = shellStates[SITE_LOCALE.en];
const minutesLeft = (minutes: number) =>
  fillShellState(states.slowDown, { left: `${minutes} ${states.minutesUnit}` });

let loaded: typeof import('./InteractiveShell.client');

beforeAll(async () => {
  [loaded] = await Promise.all([import('./InteractiveShell.client'), import('react-dom/client')]);
}, MODULE_WARMUP_TIMEOUT_MS);

describe('the countdown of a question limit', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const tree = (mode: 'visible' | 'hidden') => (
    <Activity mode={mode}>
      <loaded.InteractiveShell
        locale={SITE_LOCALE.en}
        ui={ui}
        chrome={shellChrome[SITE_LOCALE.en]}
      />
    </Activity>
  );
  const show = (mode: 'visible' | 'hidden') => act(async () => mounted.root.render(tree(mode)));
  const advance = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
  const minutes = (count: number) => advance(count * SECONDS_PER_MINUTE * MS_PER_SECOND);
  const countdown = () =>
    within(mounted.container).getByText(/! slow down:/, { selector: 'strong' });

  it('keeps the time it ends at when the shell is hidden and shown again', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(null, {
            status: HTTP_STATUS.tooManyRequests,
            headers: {
              [RETRY_AFTER_HEADER]: String(WAIT_MINUTES * SECONDS_PER_MINUTE),
            },
          }),
      ),
    );
    mounted = await mountClient(tree('visible'));
    vi.useFakeTimers();
    await typeCommand(mounted.container, 'what do you build?');
    await submitCommand(mounted.container);
    await advance(0);
    expect(countdown()).toHaveTextContent(minutesLeft(WAIT_MINUTES));
    await minutes(PASSED_MINUTES);
    expect(countdown()).toHaveTextContent(minutesLeft(PASSED_MINUTES));

    await show('hidden');
    await minutes(HIDDEN_MINUTES);
    await show('visible');

    expect(countdown()).toHaveTextContent(
      minutesLeft(WAIT_MINUTES - PASSED_MINUTES - HIDDEN_MINUTES),
    );
  });
});
