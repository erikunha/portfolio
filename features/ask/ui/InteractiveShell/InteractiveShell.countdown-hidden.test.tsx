import { within } from '@testing-library/react';
import { Activity, act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { accessibleChanges, recordMutations } from '@/__tests__/helpers/accessibility-tree';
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
const SHORT_WAIT_S = 3;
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
    within(mounted.container).getByText(/! question limit reached:/, { selector: 'strong' });

  async function askLimited(waitSeconds: number) {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(null, {
            status: HTTP_STATUS.tooManyRequests,
            headers: { [RETRY_AFTER_HEADER]: String(waitSeconds) },
          }),
      ),
    );
    await typeCommand(mounted.container, 'what do you build?');
    await submitCommand(mounted.container);
    await advance(0);
  }

  async function mountShell() {
    mounted = await mountClient(tree('visible'));
    vi.useFakeTimers();
  }

  const listen = () => recordMutations(within(mounted.container).getByRole('status'));
  const said = (watch: ReturnType<typeof listen>) => {
    watch.stop();
    return accessibleChanges(watch.records);
  };
  async function seconds(count: number) {
    for (let passed = 0; passed < count; passed += 1) await advance(MS_PER_SECOND);
  }
  async function hideFor(count: number) {
    await show('hidden');
    await seconds(count);
    await show('visible');
  }

  it('keeps the time it ends at when the shell is hidden and shown again', async () => {
    await mountShell();
    await askLimited(WAIT_MINUTES * SECONDS_PER_MINUTE);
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

  it('says once that the wait ended, and nothing while it runs', async () => {
    await mountShell();
    await askLimited(SHORT_WAIT_S);
    const watch = listen();

    await seconds(SHORT_WAIT_S * 2);
    await hideFor(1);
    await seconds(SHORT_WAIT_S);

    expect(said(watch)).toEqual([states.rateLimitReady]);
  });

  it('still says it when the shell is hidden and shown before the wait ends', async () => {
    await mountShell();
    await askLimited(SHORT_WAIT_S);
    const watch = listen();

    await hideFor(1);
    await seconds(SHORT_WAIT_S);

    expect(said(watch)).toEqual([states.rateLimitReady]);
  });

  it('says nothing when the shell comes back after the wait ended', async () => {
    await mountShell();
    await askLimited(SHORT_WAIT_S);
    const watch = listen();

    await hideFor(SHORT_WAIT_S * 2);
    await seconds(SHORT_WAIT_S);

    expect(
      within(mounted.container).getByText(states.rateLimitReady, { selector: 'strong' }),
    ).toBeVisible();
    expect(said(watch)).toEqual([]);
  });

  it('says it once, for the newest wait, after the question was asked twice', async () => {
    await mountShell();
    await askLimited(SHORT_WAIT_S);
    await seconds(1);
    await askLimited(SHORT_WAIT_S);
    const watch = listen();

    await seconds(SHORT_WAIT_S - 1);
    expect(said(watch)).toEqual([]);

    const rest = listen();
    await seconds(SHORT_WAIT_S);
    expect(said(rest)).toEqual([states.rateLimitReady]);
  });
});
