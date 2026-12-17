import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MountedClient } from '@/__tests__/helpers/render';
import { renderShell, submitCommand, typeCommand } from '@/__tests__/helpers/shell';
import SHELL_RESPONSES from '@/content/shell-commands';
import { ShellCommand, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';

vi.mock('@/lib/hooks/use-breakpoint.client', () => ({
  useBreakpoint: () => ({ isMobile: false }),
}));
vi.mock('@/lib/motion/motion', () => ({ readMotion: () => false }));

const QUESTION = 'what does erik build?';
const LOCAL_COMMAND = ShellCommand.WhoAmI;
const LOCAL_ANSWER =
  SHELL_RESPONSES.find((entry) => entry.commands.includes(LOCAL_COMMAND))?.text ?? '';
const ui = shellUi[SITE_LOCALE.en];

describe('InteractiveShell after the network fails', () => {
  let mounted: MountedClient | undefined;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.sessionStorage.clear();
    fetchMock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const input = (container: HTMLElement) =>
    container.querySelector('input[name="command"]') as HTMLInputElement;
  const feed = (container: HTMLElement) =>
    container.querySelector('[role="log"]')?.textContent ?? '';

  it.each([
    ['online', true, ui.networkError],
    ['offline', false, ui.offline],
  ])(
    'restores the draft and still runs a local command when %s',
    async (_name, onLine, message) => {
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(onLine);
      mounted = await renderShell(SITE_LOCALE.en);
      const container = mounted.container;

      await typeCommand(container, QUESTION);
      await submitCommand(container);
      await vi.waitFor(() => expect(feed(container)).toContain(message));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(input(container).value, 'the question is back in the prompt').toBe(QUESTION);
      expect(input(container).disabled).toBe(false);

      await typeCommand(container, LOCAL_COMMAND);
      await submitCommand(container);
      expect(LOCAL_ANSWER.length).toBeGreaterThan(0);
      await vi.waitFor(() => expect(feed(container)).toContain(LOCAL_ANSWER));
      expect(fetchMock, 'a local command never reaches the network').toHaveBeenCalledTimes(1);
      expect(container.querySelector('[role="log"]')?.getAttribute('aria-busy')).toBe('false');
    },
  );
});
