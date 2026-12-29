import { act, render, screen } from '@testing-library/react';
import { type ComponentType, lazy } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorsClientContent } from '@/content/errors-client';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { createIslandGate, type IslandGate } from '@/lib/dom/island-gate';
import { applyMotion } from '@/lib/motion/motion';
import { installIntersectionObserver } from '@/tests/support/intersection-observer';
import { IslandSlot } from './IslandSlot';
import { OnDemandIsland } from './OnDemandIsland.client';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

const COPY = errorsClientContent.en;
const precedes = (first: Node, second: Node) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

const HOST_ID = 'host';

function Command({ onRun }: { onRun: () => void }) {
  return (
    <button type="button" onClick={onRun}>
      command
    </button>
  );
}

function island(gate: IslandGate, importModule: () => void, onRun: () => void) {
  const Lazy = lazy(() =>
    gate.load(async () => {
      importModule();
      return { default: Command };
    }),
  );
  return (
    <section id={HOST_ID}>
      <OnDemandIsland gate={gate} hostId={HOST_ID} name="terminal" loading={<p>loading</p>}>
        <Lazy onRun={onRun} />
      </OnDemandIsland>
    </section>
  );
}

function serverDocument(onRun: () => void) {
  const container = document.createElement('div');
  container.innerHTML = renderToString(
    <section id={HOST_ID}>
      <OnDemandIsland
        gate={createIslandGate()}
        hostId={HOST_ID}
        name="terminal"
        loading={<p>loading</p>}
      >
        <Command onRun={onRun} />
      </OnDemandIsland>
    </section>,
  );
  document.body.append(container);
  return container;
}

beforeEach(() => {
  installIntersectionObserver();
  localStorage.clear();
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('an island that loads when it is needed', () => {
  it('keeps the server markup and asks for no code until the host is used', async () => {
    const container = serverDocument(() => undefined);
    const serverButton = screen.getByRole('button', { name: 'command' });
    const importModule = vi.fn();
    const onRun = vi.fn();
    const gate = createIslandGate();

    await act(async () => {
      hydrateRoot(container, island(gate, importModule, onRun));
    });
    expect(importModule).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'command' })).toBe(serverButton);
    expect(screen.queryByText('loading')).toBeNull();

    await act(async () => {
      serverButton.click();
    });

    expect(importModule).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'command' })).toBe(serverButton);
    await vi.waitFor(() => expect(onRun).toHaveBeenCalledTimes(1));
  });

  it('loads at once when there is no server markup to keep', async () => {
    const importModule = vi.fn();

    await act(async () => {
      render(island(createIslandGate(), importModule, () => undefined));
    });

    expect(await screen.findByRole('button', { name: 'command' })).toBeInTheDocument();
    expect(importModule).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['is off when the page arrives', () => applyMotion(false)],
    ['is turned off later', null],
  ])('loads at once when motion %s', async (_name, before) => {
    before?.();
    const container = serverDocument(() => undefined);
    const importModule = vi.fn();

    await act(async () => {
      hydrateRoot(
        container,
        island(createIslandGate(), importModule, () => undefined),
      );
    });
    if (!before) {
      expect(importModule).not.toHaveBeenCalled();
      await act(async () => applyMotion(false));
    }

    expect(importModule).toHaveBeenCalledTimes(1);
  });
});

function Draft() {
  return (
    <>
      <input aria-label="draft" />
      <IslandSlot />
      <p>notes</p>
    </>
  );
}

function draftIsland(gate: IslandGate, Content: ComponentType, locale?: SiteLocale) {
  return (
    <section id={HOST_ID}>
      <OnDemandIsland
        gate={gate}
        hostId={HOST_ID}
        name="terminal"
        loading={<p>loading</p>}
        {...(locale ? { locale } : {})}
      >
        <Content />
      </OnDemandIsland>
    </section>
  );
}

async function hydratedDraft(
  importModule: () => Promise<{ default: typeof Draft }>,
  locale?: SiteLocale,
) {
  const container = document.createElement('div');
  container.innerHTML = renderToString(draftIsland(createIslandGate(), Draft, locale));
  document.body.append(container);
  const field = screen.getByLabelText<HTMLInputElement>('draft');
  const gate = createIslandGate();
  const Lazy = lazy(() => gate.load(importModule));
  await act(async () => {
    hydrateRoot(container, draftIsland(gate, Lazy, locale));
  });
  return field;
}

describe('an island whose code does not come', () => {
  const arrives = async () => ({ default: Draft });
  const fails = () => Promise.reject(new Error('Failed to load chunk'));

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null)),
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('says why nothing happens once the reader uses it offline, and takes the line away', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const field = await hydratedDraft(arrives);
    expect(screen.queryByText(COPY.waitingForNetwork)).toBeNull();

    await act(async () => field.focus());
    expect(screen.getByText(COPY.waitingForNetwork)).toHaveAttribute('aria-live', 'polite');

    online.mockReturnValue(true);
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByText(COPY.waitingForNetwork)).toBeNull();
    expect(screen.getByText(COPY.readyAnnouncement)).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByLabelText('draft')).toBe(field);
    online.mockRestore();
  });

  it('keeps what was typed and loads again in place from the box below it', async () => {
    const importModule = vi.fn(arrives).mockImplementationOnce(fails);
    const field = await hydratedDraft(importModule);
    field.value = 'whoami';
    await act(async () => {
      field.focus();
    });

    expect(screen.getByRole('alert')).toHaveTextContent(COPY.notLoaded.terminal);
    expect(screen.getByRole('alert')).toHaveTextContent(COPY.typedKept);
    expect(precedes(screen.getByRole('alert'), screen.getByText('notes'))).toBe(true);
    expect(screen.getByLabelText('draft')).toBe(field);
    expect(screen.queryByRole('button', { name: COPY.reloadLabel })).toBeNull();

    await act(async () => screen.getByRole('button', { name: COPY.retryLabel }).click());

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('draft')).toBe(field);
    expect(field).toHaveValue('whoami');
    expect(field).toHaveFocus();
    expect(importModule).toHaveBeenCalledTimes(2);
  });

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'says both states in the language of the page (%s)',
    async (locale) => {
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const copy = errorsClientContent[locale];
      const field = await hydratedDraft(fails, locale);
      field.value = 'whoami';
      await act(async () => field.focus());
      expect(screen.getByText(copy.waitingForNetwork)).toBeInTheDocument();

      online.mockReturnValue(true);
      await act(async () => {
        window.dispatchEvent(new Event('online'));
      });

      expect(screen.getByRole('button', { name: copy.retryLabel })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(copy.notLoaded.terminal);
      expect(screen.getByRole('alert')).toHaveTextContent(copy.typedKept);
    },
  );

  it('offers the reload, and says what it loses, once loading again fails', async () => {
    const field = await hydratedDraft(fails);
    field.value = 'whoami';
    await act(async () => {
      field.focus();
    });

    await act(async () => screen.getByRole('button', { name: COPY.retryLabel }).click());

    expect(screen.getByRole('alert')).toHaveTextContent(COPY.componentExplanation);
    expect(screen.getByRole('button', { name: COPY.reloadLabel })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: COPY.retryLabel })).toBeNull();
  });

  it('keeps the markup and the click when nothing was typed, and runs it after a retry', async () => {
    const onRun = vi.fn();
    const container = serverDocument(onRun);
    const button = screen.getByRole('button', { name: 'command' });
    const gate = createIslandGate();
    const importModule = vi.fn(async () => ({ default: Command })).mockImplementationOnce(fails);
    const Lazy = lazy(() => gate.load(importModule));
    await act(async () => {
      hydrateRoot(
        container,
        <section id={HOST_ID}>
          <OnDemandIsland gate={gate} hostId={HOST_ID} name="terminal" loading={<p>loading</p>}>
            <Lazy onRun={onRun} />
          </OnDemandIsland>
        </section>,
      );
    });

    await act(async () => button.click());

    expect(screen.getByRole('button', { name: 'command' })).toBe(button);
    expect(screen.getByRole('alert')).toHaveTextContent(COPY.notLoaded.terminal);
    expect(screen.getByRole('alert')).not.toHaveTextContent(COPY.typedKept);
    const retry = screen.getByRole('button', { name: COPY.retryLabel });

    await act(async () => retry.click());

    await vi.waitFor(() => expect(onRun).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: COPY.retryLabel })).toBeNull();
    expect(screen.getByText(COPY.readyAnnouncement)).toBeInTheDocument();
  });

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'announces ready after a wait, in the language of the page (%s)',
    async (locale) => {
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const copy = errorsClientContent[locale];
      const field = await hydratedDraft(arrives, locale);
      await act(async () => field.focus());
      expect(screen.queryByText(copy.readyAnnouncement)).toBeNull();

      online.mockReturnValue(true);
      await act(async () => {
        window.dispatchEvent(new Event('online'));
      });

      expect(screen.getAllByText(copy.readyAnnouncement)).toHaveLength(1);
    },
  );
});

function Terminal({ onRun }: { onRun: () => void }) {
  return (
    <>
      <input aria-label="draft" />
      <Command onRun={onRun} />
    </>
  );
}

describe('an action that waits for its code', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([SITE_LOCALE.en, SITE_LOCALE.pt])(
    'says after a second that it is still loading, inside the slot (%s)',
    async (locale) => {
      const copy = errorsClientContent[locale];
      const container = document.createElement('div');
      const markup = (gate: IslandGate, Content: ComponentType) => (
        <section id={HOST_ID}>
          <OnDemandIsland
            gate={gate}
            hostId={HOST_ID}
            name="terminal"
            loading={<p>loading</p>}
            locale={locale}
          >
            <Content />
          </OnDemandIsland>
        </section>
      );
      const Waiting = () => (
        <>
          <button type="button">command</button>
          <IslandSlot />
          <p>notes</p>
        </>
      );
      container.innerHTML = renderToString(markup(createIslandGate(), Waiting));
      document.body.append(container);
      const gate = createIslandGate();
      const Lazy = lazy(() =>
        gate.load(() => new Promise<{ default: typeof Waiting }>(() => undefined)),
      );
      await act(async () => {
        hydrateRoot(container, markup(gate, Lazy));
      });

      await act(async () => screen.getByRole('button', { name: 'command' }).click());
      expect(screen.queryByText(copy.stillLoading.terminal)).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(1000));

      expect(
        precedes(screen.getByText(copy.stillLoading.terminal), screen.getByText('notes')),
      ).toBe(true);
      expect(screen.getByText(copy.stillLoading.terminal)).toHaveAttribute('aria-live', 'polite');
    },
  );
});

describe('a click that waited for its code', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null)),
    );
  });

  function terminal(
    gate: IslandGate,
    Content: ComponentType<{ onRun: () => void }>,
    onRun: () => void,
  ) {
    return (
      <section id={HOST_ID}>
        <OnDemandIsland gate={gate} hostId={HOST_ID} name="terminal" loading={<p>loading</p>}>
          <Content onRun={onRun} />
        </OnDemandIsland>
      </section>
    );
  }

  async function clicked(importModule: () => Promise<{ default: typeof Terminal }>) {
    const onRun = vi.fn();
    const container = document.createElement('div');
    container.innerHTML = renderToString(terminal(createIslandGate(), Terminal, onRun));
    document.body.append(container);
    const field = screen.getByLabelText<HTMLInputElement>('draft');
    const gate = createIslandGate();
    const Lazy = lazy(() => gate.load(importModule));
    await act(async () => {
      hydrateRoot(container, terminal(gate, Lazy, onRun));
    });
    await act(async () => screen.getByRole('button', { name: 'command' }).click());
    return { field, onRun };
  }

  it.each([
    ['runs where the draft is the same', '', 1],
    ['is dropped where the reader has typed since', 'something else', 0],
  ])('%s, after a slow load', async (_name, typed, runs) => {
    let arrive: () => void = () => undefined;
    const slow = new Promise<{ default: typeof Terminal }>((resolve) => {
      arrive = () => resolve({ default: Terminal });
    });
    const { field, onRun } = await clicked(() => slow);
    field.value = typed;

    await act(async () => arrive());
    await act(() => vi.runAllTimersAsync());

    expect(onRun).toHaveBeenCalledTimes(runs);
  });

  it.each([
    ['runs where the draft is the same', '', 1],
    ['is dropped where the reader has typed since', 'something else', 0],
  ])('%s, after a failed load and a retry', async (_name, typed, runs) => {
    const importModule = vi
      .fn(async () => ({ default: Terminal }))
      .mockRejectedValueOnce(new Error('Failed to load chunk'));
    const { field, onRun } = await clicked(importModule);
    field.value = typed;

    await act(async () => screen.getByRole('button', { name: COPY.retryLabel }).click());
    await act(() => vi.runAllTimersAsync());

    expect(importModule).toHaveBeenCalledTimes(2);
    expect(onRun).toHaveBeenCalledTimes(runs);
  });
});
