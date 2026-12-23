import { within } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mobileViewport } from '@/__tests__/helpers/InteractiveShell.setup';
import { flushMicrotasks, hydrateClient, type MountedClient } from '@/__tests__/helpers/render';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { InteractiveShell } from './InteractiveShell.client';

const ui = shellUi[SITE_LOCALE.en];

function feedText(mounted: MountedClient): string {
  return within(mounted.container).getByRole('log', { name: ui.outputLabel }).textContent ?? '';
}

function hydrateShell() {
  return hydrateClient(
    createElement(InteractiveShell, {
      locale: SITE_LOCALE.en,
      ui,
      chrome: shellChrome[SITE_LOCALE.en],
    }),
    () => undefined,
  );
}

describe('InteractiveShell welcome line across hydration', () => {
  let mounted: MountedClient;

  afterEach(() => {
    mounted?.unmount();
    vi.unstubAllGlobals();
  });

  it('shows the mobile welcome on first load when the client viewport is mobile', async () => {
    mobileViewport.value = true;
    mounted = await hydrateShell();
    await flushMicrotasks();

    expect(
      feedText(mounted),
      'the server snapshot says desktop, so hydration must re-derive the welcome once the real viewport is read',
    ).toContain(ui.mobileWelcome);
    expect(feedText(mounted)).not.toContain(ui.welcome);
  });

  it('keeps the desktop welcome when the client viewport is desktop', async () => {
    mobileViewport.value = false;
    mounted = await hydrateShell();
    await flushMicrotasks();

    expect(feedText(mounted)).toContain(ui.welcome);
    expect(feedText(mounted)).not.toContain(ui.mobileWelcome);
  });
});
