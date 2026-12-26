import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushMicrotasks, type MountedClient } from '@/__tests__/helpers/render';
import { askQuestion, renderShell } from '@/__tests__/helpers/shell';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';

const ID = '7f3a9c2e-41b0-4d8e-9a77-3c51d0b2e8aa';
const FORGET_URL = '/api/log/forget';
const ui = shellUi[SITE_LOCALE.en];

function stubBackend() {
  const releases: (() => void)[] = [];
  let forgets = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url !== FORGET_URL) {
        return new Response('An answer.', { headers: { 'X-Request-Id': ID } });
      }
      forgets += 1;
      await new Promise<void>((release) => releases.push(release));
      return Response.json({ ok: true });
    }),
  );
  return {
    forgets: () => forgets,
    release: async () => {
      await act(async () => {
        for (const release of releases.splice(0)) release();
      });
      await flushMicrotasks();
      await flushMicrotasks();
    },
  };
}

function receiptButton(container: HTMLElement, name: string) {
  const receipt = within(container).getByRole('group', { name: ui.receiptLabel });
  return within(receipt).getByRole<HTMLButtonElement>('button', { name });
}

async function click(button: HTMLElement) {
  await act(async () => {
    button.click();
  });
  await flushMicrotasks();
}

const linesForgotten = (container: HTMLElement) =>
  within(container).getByRole('log').textContent?.split(ui.conversationForgotten).length;

const announced = (container: HTMLElement) =>
  within(container)
    .getAllByRole('status')
    .find((region) => region.getAttribute('aria-atomic') === 'true')?.textContent;

const ONE_LINE = 2;

describe('one forget at a time, whichever control starts it', () => {
  let mounted: MountedClient | undefined;

  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    vi.unstubAllGlobals();
  });

  async function answered() {
    const backend = stubBackend();
    mounted = await renderShell();
    await askQuestion(mounted.container, 'first question', 2);
    return { ...backend, container: mounted.container };
  }

  it.each(['privacy forget', 'privacy forget 1', 'privacy forget --all'])(
    'sends nothing more when "%s" is typed while the receipt is forgetting',
    async (command) => {
      const { container, forgets, release } = await answered();
      await click(receiptButton(container, ui.forget));
      await click(receiptButton(container, ui.forgetConfirm));

      await askQuestion(container, command, 2);

      expect(forgets()).toBe(1);
      expect(announced(container)).toBe(ui.forgetting);
      await release();
      expect(linesForgotten(container)).toBe(ONE_LINE);
    },
  );

  it('holds the receipt button while a typed forget runs', async () => {
    const { container, forgets, release } = await answered();
    await click(receiptButton(container, ui.forget));
    await askQuestion(container, 'privacy forget 1', 2);
    const confirm = receiptButton(container, ui.forgetConfirm);
    expect(confirm.getAttribute('aria-disabled')).toBe('true');

    await click(confirm);

    expect(forgets()).toBe(1);
    await release();
    expect(linesForgotten(container)).toBe(ONE_LINE);
  });
});
