import { within } from '@testing-library/react';
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { fillShellState, ShellLineKind, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { LineText, RateLimitCountdown, ShellLine, ThinkingLine } from './ShellLines.client';
import type { Line } from './transcript';

const ui = shellUi[SITE_LOCALE.en];
const states = shellStates[SITE_LOCALE.en];
const MS_PER_SECOND = 1000;

describe('shell line parts', () => {
  let mounted: MountedClient | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
    vi.useRealTimers();
  });

  async function advance(ms: number) {
    await act(async () => {
      vi.advanceTimersByTime(ms);
    });
  }

  it('ThinkingLine counts elapsed tenths of a second into its template', async () => {
    mounted = await mountClient(
      createElement('p', null, createElement(ThinkingLine, { template: states.thinkingElapsed })),
    );
    const text = () => mounted?.container.textContent;
    expect(text()).toBe('[ thinking 0.0s ]');
    await advance(MS_PER_SECOND * 2.5);
    expect(text()).toBe('[ thinking 2.5s ]');
  });

  it('LineText links the contact address inside a sentence and leaves other text plain', async () => {
    mounted = await mountClient(
      createElement('p', null, createElement(LineText, { text: `write to ${ui.email} today`, ui })),
    );
    const link = within(mounted.container).getByRole('link', { name: ui.email });
    expect(link?.getAttribute('href')).toBe(ui.emailHref);
    expect(link?.textContent).toBe(ui.email);
    expect(mounted.container.textContent).toBe(`write to ${ui.email} today`);
    mounted.unmount();
    mounted = await mountClient(
      createElement('p', null, createElement(LineText, { text: 'plain', ui })),
    );
    expect(mounted.container.querySelector('a')).toBeNull();
    expect(mounted.container.textContent).toBe('plain');
  });

  it('RateLimitCountdown counts down, then announces readiness and fills the bar', async () => {
    const seconds = 3;
    mounted = await mountClient(
      createElement(RateLimitCountdown, {
        seconds,
        retryAt: Date.now() + seconds * MS_PER_SECOND,
        announcement: 'wait please',
        states,
      }),
    );
    const visible = () => mounted?.container.querySelector('[aria-hidden="true"]');
    const announcement = within(mounted.container).getByText('wait please');
    expect(announcement.textContent).toBe('wait please');
    expect(announcement).toHaveClass('sr-only');
    expect(visible()?.textContent).toContain('! question limit reached: wait 3 s');
    expect(within(visible() as HTMLElement).getByText(/^\[[.#]+\]$/).textContent).toBe(
      `[${'.'.repeat(20)}]`,
    );
    await advance(MS_PER_SECOND);
    expect(visible()?.textContent).toContain('wait 2 s');
    await advance(MS_PER_SECOND * 2);
    expect(within(visible() as HTMLElement).getByText(states.rateLimitReady).textContent).toBe(
      states.rateLimitReady,
    );
    expect(within(visible() as HTMLElement).getByText(/^\[[.#]+\]$/).textContent).toBe(
      `[${'#'.repeat(20)}]`,
    );
    expect(visible()?.textContent).toContain(states.localCommands);
  });

  it('RateLimitCountdown never shows more than the wait when the clock is set back', async () => {
    const seconds = 90;
    mounted = await mountClient(
      createElement(RateLimitCountdown, {
        seconds,
        retryAt: Date.now() + seconds * MS_PER_SECOND,
        announcement: 'wait',
        states,
      }),
    );
    vi.setSystemTime(Date.now() - 60 * 60 * MS_PER_SECOND);
    await advance(MS_PER_SECOND);
    const shown = within(mounted.container);
    expect(shown.getByText(/! question limit reached:/).textContent).toBe(
      fillShellState(states.slowDown, { left: `2 ${states.minutesUnit}` }),
    );
    expect(shown.getByText(/^\[[.#]+\]$/).textContent).toBe(`[${'.'.repeat(20)}]`);
  });

  it('RateLimitCountdown says nothing for a wait that is already over', async () => {
    const announce = vi.fn();
    mounted = await mountClient(
      createElement(RateLimitCountdown, {
        seconds: 3,
        retryAt: Date.now() - MS_PER_SECOND,
        announcement: 'wait',
        states,
        onReady: announce,
      }),
    );
    await advance(MS_PER_SECOND * 5);
    expect(announce).not.toHaveBeenCalled();
  });

  it('RateLimitCountdown shows minutes for waits of a minute or more', async () => {
    mounted = await mountClient(
      createElement(RateLimitCountdown, {
        seconds: 90,
        retryAt: Date.now() + 90 * MS_PER_SECOND,
        announcement: 'wait',
        states,
      }),
    );
    expect(within(mounted.container).getByText(/! question limit reached:/).textContent).toContain(
      `2 ${states.minutesUnit}`,
    );
  });
});

describe('ShellLine', () => {
  let mounted: MountedClient | undefined;

  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
  });

  async function renderLine(
    line: Line,
    extra: { isMobile?: boolean; onRetry?: (command: string) => void } = {},
  ) {
    mounted = await mountClient(
      createElement(ShellLine, {
        line,
        ui,
        states,
        isMobile: extra.isMobile ?? false,
        announce: () => undefined,
        onRetry: extra.onRetry ?? (() => undefined),
        busy: false,
        onConversationForgotten: () => undefined,
      }),
    );
    return mounted.container;
  }

  it('renders a loading line as an aria-hidden thinking indicator, leaving the stop hint to the stop pill', async () => {
    const container = await renderLine({ id: 1, kind: ShellLineKind.Loading, text: '' });
    const line = container.querySelector('[data-testid="shell-line-loading"]');
    expect(line?.getAttribute('aria-hidden')).toBe('true');
    expect(line?.textContent).toContain('[ thinking');
    expect(line?.querySelector('kbd')).toBeNull();
  });

  it('renders a reference line as the conversation receipt', async () => {
    const container = await renderLine({ id: 2, kind: ShellLineKind.Reference, text: 'req-1' });
    expect(
      within(within(container).getByRole('group', { name: ui.receiptLabel })).getByRole('code')
        .textContent,
    ).toBe('req-1');
  });

  it('renders a rate-limit line with a countdown only when it carries a wait', async () => {
    const withWait = await renderLine({
      id: 3,
      kind: ShellLineKind.RateLimit,
      text: 'wait',
      retryAfter: 5,
      retryAt: Date.now() + 5 * MS_PER_SECOND,
    });
    expect(within(withWait).getByText(/! question limit reached:/)).toHaveClass(
      'shell-ratelimit-headline',
    );
    mounted?.unmount();
    const withoutWait = await renderLine({
      id: 4,
      kind: ShellLineKind.RateLimit,
      text: 'plain limit',
    });
    expect(withoutWait.querySelector('.shell-ratelimit-headline')).toBeNull();
    expect(withoutWait.textContent).toContain('plain limit');
  });

  it('renders a hint line with the offline command and the contact link', async () => {
    const container = await renderLine({ id: 5, kind: ShellLineKind.Hint, text: '' });
    expect(within(container).getByRole('code').textContent).toBe(states.tryCommand);
    expect(within(container).getByRole('link', { name: ui.email }).getAttribute('href')).toBe(
      ui.emailHref,
    );
  });

  it('renders an AI answer with its label and a prefixed failure with a retry that reports its command', async () => {
    const onRetry = vi.fn();
    const answer = await renderLine({ id: 6, kind: ShellLineKind.Output, text: 'Hello', ai: true });
    expect(within(answer).getByText(`${ui.aiLabel}:`).textContent).toBe(`${ui.aiLabel}: `);
    mounted?.unmount();
    const failure = await renderLine(
      { id: 7, kind: ShellLineKind.Error, text: 'boom', prefix: 'ask:', retry: 'who is erik' },
      { onRetry },
    );
    expect(within(failure).getByRole('strong').textContent).toBe('ask:');
    const retry = within(failure).getByRole('button', { name: 'Retry the last question' });
    await act(async () => {
      retry?.click();
    });
    expect(onRetry).toHaveBeenCalledWith('who is erik');
  });

  it('swaps the welcome line for its short form on a narrow viewport only', async () => {
    const welcome: Line = { id: 8, kind: ShellLineKind.Info, text: ui.welcome, welcome: true };
    expect((await renderLine(welcome, { isMobile: true })).textContent).toBe(ui.mobileWelcome);
    mounted?.unmount();
    expect((await renderLine(welcome, { isMobile: false })).textContent).toBe(ui.welcome);
  });

  it('tags each line with its kind class and data attribute', async () => {
    const container = await renderLine({ id: 9, kind: ShellLineKind.Info, text: 'info' });
    const line = container.querySelector('.shell-line');
    expect(line?.classList.contains('shell-line-info')).toBe(true);
    expect(line?.getAttribute('data-kind')).toBe(ShellLineKind.Info);
  });
});
