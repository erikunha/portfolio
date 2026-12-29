import { screen } from '@testing-library/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type IntersectionObserverStub,
  installIntersectionObserver,
} from '@/tests/support/intersection-observer';
import { setupUser } from '@/tests/support/user';
import { PRELOAD_MARGIN_PX } from './in-view';
import { createIslandGate, GATE_STATUS, watchForUse } from './island-gate';

let observing: IntersectionObserverStub;

const margins = () => observing.instances.map((observer) => observer.rootMargin);

function reaches(host: Element, index: number, isIntersecting: boolean): void {
  observing.instances[index]?.intersect([{ target: host, isIntersecting }]);
}

const watching: ReturnType<typeof watchForUse>[] = [];

function watch(host: Element, open: () => void, used?: () => void) {
  const current = watchForUse(host, open, used);
  watching.push(current);
  return current;
}

function markup() {
  document.body.innerHTML = `
    <section id="host">
      <input aria-label="field" />
      <button type="button"><span>command</span></button>
      <button type="submit">send</button>
    </section>
    <button type="button" id="outside">outside</button>
  `;
  return {
    host: document.getElementById('host') as HTMLElement,
    field: screen.getByLabelText<HTMLInputElement>('field'),
    command: screen.getByText('command'),
    button: screen.getByRole<HTMLButtonElement>('button', { name: 'command' }),
    send: screen.getByRole<HTMLButtonElement>('button', { name: 'send' }),
    outside: screen.getByRole<HTMLButtonElement>('button', { name: 'outside' }),
  };
}

function clicksOn(element: Element): () => number {
  let count = 0;
  element.addEventListener('click', () => {
    count += 1;
  });
  return () => count;
}

function swallowClicks(): () => void {
  const stop = (event: Event) => event.stopPropagation();
  document.addEventListener('click', stop, true);
  return () => document.removeEventListener('click', stop, true);
}

function swallowKeys(): () => void {
  const stop = (event: Event) => event.stopPropagation();
  document.addEventListener('keydown', stop, true);
  return () => document.removeEventListener('keydown', stop, true);
}

beforeEach(() => {
  vi.useFakeTimers();
  observing = installIntersectionObserver();
});

afterEach(() => {
  for (const current of watching.splice(0)) current.release();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('an island gate', () => {
  it('asks for no module until it opens, and then asks once per load', async () => {
    const gate = createIslandGate();
    const importModule = vi.fn(async () => 'module');
    const loaded = gate.load(importModule);
    await Promise.resolve();
    expect(importModule).not.toHaveBeenCalled();

    gate.open();

    await expect(loaded).resolves.toBe('module');
    expect(importModule).toHaveBeenCalledTimes(1);
  });

  it('waits for the network before it asks, so a lost connection keeps the server markup', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const gate = createIslandGate();
    const importModule = vi.fn(async () => 'module');
    const loaded = gate.load(importModule);
    gate.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(importModule).not.toHaveBeenCalled();

    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));

    await expect(loaded).resolves.toBe('module');
    online.mockRestore();
  });

  it('loads at once where there is no window, so the server renders the island', async () => {
    const importModule = vi.fn(async () => 'module');
    vi.stubGlobal('window', undefined);

    await expect(createIslandGate().load(importModule)).resolves.toBe('module');
  });
});

describe('watching a host for use', () => {
  it.each([
    ['focusin', 'focusin'],
    ['pointerdown', 'pointerdown'],
    ['keydown', 'keydown'],
    ['input', 'input'],
    ['click', 'click'],
  ])('opens on %s inside the host and on none outside it', (_name, type) => {
    const { host, field, outside } = markup();
    const open = vi.fn();
    const use = watch(host, open);

    outside.dispatchEvent(new Event(type, { bubbles: true }));
    expect(open).not.toHaveBeenCalled();
    field.dispatchEvent(new Event(type, { bubbles: true }));
    expect(open).toHaveBeenCalledTimes(1);
    use.release();
  });

  it.each([
    ['focusin', 1],
    ['keydown', 1],
    ['input', 1],
    ['click', 1],
    ['pointerdown', 0],
    ['hashchange', 0],
  ])('counts %s as the reader using the section: %s', (type, count) => {
    const { host, field } = markup();
    const used = vi.fn();
    watch(host, () => undefined, used);

    field.dispatchEvent(new Event(type, { bubbles: true }));

    expect(used).toHaveBeenCalledTimes(count);
  });

  it('opens when the host is on screen, with no margin while the visitor is still', () => {
    const { host } = markup();
    const open = vi.fn();
    watch(host, open);
    expect(margins()).toEqual(['0px']);

    reaches(host, 0, false);
    expect(open).not.toHaveBeenCalled();
    reaches(host, 0, true);

    expect(open).toHaveBeenCalledTimes(1);
    expect(observing.instances[0]?.disconnected).toBe(true);
  });

  it.each([['scroll'], ['wheel'], ['touchstart']])(
    'looks ahead by the preload margin once the visitor moves (%s), and only once',
    (type) => {
      const { host } = markup();
      const open = vi.fn();
      watch(host, open);

      window.dispatchEvent(new Event(type));
      window.dispatchEvent(new Event(type));

      expect(margins()).toEqual(['0px', `${PRELOAD_MARGIN_PX}px`]);
      expect(open).not.toHaveBeenCalled();
      reaches(host, 1, true);
      expect(open).toHaveBeenCalledTimes(1);
    },
  );

  it('looks ahead at once on a page that arrives already scrolled', () => {
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(1);
    const { host } = markup();

    watch(host, () => undefined);

    expect(margins()).toEqual(['0px', `${PRELOAD_MARGIN_PX}px`]);
    vi.restoreAllMocks();
  });

  it('opens on a same-page link, before a history step back could discard the server markup', () => {
    const { host } = markup();
    const open = vi.fn();
    const use = watch(host, open);

    window.dispatchEvent(new Event('hashchange'));
    expect(open).toHaveBeenCalledTimes(1);

    use.release();
    window.dispatchEvent(new Event('hashchange'));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('opens at once where the browser cannot observe the screen', () => {
    installIntersectionObserver({ supported: false });
    const { host } = markup();
    const open = vi.fn();

    watch(host, open).release();

    expect(open).toHaveBeenCalledTimes(1);
  });

  it('clicks again, after the island commits, a command button whose click was swallowed', () => {
    const { host, command, button } = markup();
    const restore = swallowClicks();
    const use = watch(host, () => undefined);
    command.click();
    restore();
    const clicks = clicksOn(button);

    use.replay();
    expect(clicks()).toBe(0);
    vi.runAllTimers();

    expect(clicks()).toBe(1);
  });

  it('cancels a pointer click if the draft changes before the replay timer runs', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = setupUser();
    const { host, button, field } = markup();
    const use = watch(host, () => undefined);
    const restore = swallowClicks();
    await user.click(button);
    restore();
    const clicks = clicksOn(button);

    use.replay();
    field.value = 'new draft';
    vi.runAllTimers();

    expect(clicks()).toBe(0);
  });

  it('keeps the order and the number of the swallowed clicks', () => {
    const { host, command, button } = markup();
    const restore = swallowClicks();
    const use = watch(host, () => undefined);
    command.click();
    command.click();
    restore();
    const clicks = clicksOn(button);

    use.replay();
    vi.runAllTimers();

    expect(clicks()).toBe(2);
  });

  it('does not repeat a click that reached the page', () => {
    const { host, command, button } = markup();
    const use = watch(host, () => undefined);
    command.click();
    const clicks = clicksOn(button);

    use.replay();
    vi.runAllTimers();

    expect(clicks()).toBe(0);
  });

  it('leaves a submit click to the form, which React replays itself', () => {
    const { host, send } = markup();
    const restore = swallowClicks();
    const use = watch(host, () => undefined);
    send.click();
    restore();
    const clicks = clicksOn(send);

    use.replay();
    vi.runAllTimers();

    expect(clicks()).toBe(0);
  });

  function keysOn(element: Element): string[] {
    const keys: string[] = [];
    element.addEventListener('keydown', (event) => keys.push((event as KeyboardEvent).key));
    return keys;
  }

  const press = (element: Element, key: string) =>
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

  it.each([
    ['Enter', 'next'],
    ['pointer', 'command'],
    ['elsewhere', null],
    ['section', null],
  ])('replays ArrowRight then %s with activation %s', async (activation, expected) => {
    const { host, button, outside } = markup();
    const next = document.createElement('button');
    next.type = 'button';
    next.textContent = 'next';
    button.after(next);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = setupUser();
    const use = watch(host, () => undefined);
    const restoreKeys = swallowKeys();
    const restoreClicks = swallowClicks();
    button.focus();
    try {
      await user.keyboard('{ArrowRight}');
      if (activation === 'pointer') await user.click(button);
      else await user.keyboard('{Enter}');
    } finally {
      restoreKeys();
      restoreClicks();
    }
    if (activation === 'elsewhere') outside.focus();
    if (activation === 'section') {
      host.tabIndex = -1;
      host.focus();
    }
    const activated: string[] = [];
    button.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight') next.focus();
    });
    for (const control of [button, next]) {
      control.addEventListener('click', () => activated.push(control.textContent));
    }

    use.replay();
    vi.runAllTimers();

    expect(activated).toEqual(expected ? [expected] : []);
    if (activation === 'elsewhere') expect(outside).toHaveFocus();
  });

  it('presses again, on the button that has focus by then, the keys a command button lost', () => {
    const { host, button, send } = markup();
    const restore = swallowKeys();
    const use = watch(host, () => undefined);
    button.focus();
    press(button, 'ArrowRight');
    press(button, 'End');
    restore();
    const keys = keysOn(button);

    use.replay();
    vi.runAllTimers();

    expect(keys).toEqual(['ArrowRight', 'End']);
    expect(document.activeElement).not.toBe(send);
  });

  it('drops the lost keys of a button the reader has left', () => {
    const { host, button, outside } = markup();
    const restore = swallowKeys();
    const use = watch(host, () => undefined);
    button.focus();
    press(button, 'ArrowRight');
    restore();
    outside.focus();
    const keys = keysOn(button);

    use.replay();
    vi.runAllTimers();

    expect(keys).toEqual([]);
  });

  it.each(['submit', 'click'])('counts a %s as an action that waits for the code', (type) => {
    const { host } = markup();
    const form = document.createElement('form');
    const button = document.createElement('button');
    button.type = type === 'click' ? 'button' : 'submit';
    form.append(button);
    host.append(form);
    const acted = vi.fn();
    watching.push(watchForUse(host, () => undefined, undefined, acted));

    (type === 'click' ? button : form).dispatchEvent(new Event(type, { bubbles: true }));

    expect(acted).toHaveBeenCalledTimes(1);
  });

  it('does not count focus or typing as an action', () => {
    const { host, field } = markup();
    const acted = vi.fn();
    watching.push(watchForUse(host, () => undefined, undefined, acted));

    for (const type of ['focusin', 'keydown', 'input']) {
      field.dispatchEvent(new Event(type, { bubbles: true }));
    }

    expect(acted).not.toHaveBeenCalled();
  });

  it('stops listening and observing once released', () => {
    const { host, field, command } = markup();
    const open = vi.fn();
    const use = watch(host, open);

    use.release();
    field.dispatchEvent(new Event('focusin', { bubbles: true }));
    command.click();

    window.dispatchEvent(new Event('scroll'));

    expect(open).not.toHaveBeenCalled();
    expect(observing.instances.map((observer) => observer.disconnected)).toEqual([true]);
  });
});

describe('an island gate that cannot get its code', () => {
  const recover = vi.fn();
  const failure = new Error('Failed to load chunk');
  const post = vi.fn(async () => new Response(null));

  beforeEach(() => {
    vi.stubGlobal('fetch', post);
    post.mockClear();
    vi.stubGlobal('recoverChunk', recover);
    recover.mockReset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function started(importModule: () => Promise<string>) {
    const { host, field } = markup();
    const gate = createIslandGate();
    gate.attach(host);
    const settled = vi.fn();
    const loaded = gate.load(importModule);
    loaded.then(settled, settled);
    return { gate, field, loaded, settled };
  }

  it('says it waits for the network only once the reader uses the section, until the code arrives', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { gate, loaded } = started(async () => 'module');
    const heard = vi.fn();
    gate.subscribe(heard);
    gate.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(gate.status()).toBe(GATE_STATUS.Idle);

    gate.use();
    expect(gate.status()).toBe(GATE_STATUS.Waiting);
    expect(heard).toHaveBeenCalled();

    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await expect(loaded).resolves.toBe('module');
    expect(gate.status()).toBe(GATE_STATUS.Ready);
  });

  it('has nothing to call ready where it never said it was not', async () => {
    const { gate, loaded } = started(async () => 'module');
    gate.use();
    gate.open();

    await expect(loaded).resolves.toBe('module');
    expect(gate.status()).toBe(GATE_STATUS.Idle);
  });

  it('keeps the server markup after a failed load over typed text, and asks again on retry', async () => {
    const importModule = vi.fn(async () => 'module').mockRejectedValueOnce(failure);
    const { gate, field, loaded, settled } = started(importModule);
    field.value = 'whoami';
    gate.open();
    await vi.advanceTimersByTimeAsync(0);

    expect(settled).not.toHaveBeenCalled();
    expect(gate.status()).toBe(GATE_STATUS.Failed);
    expect(gate.kept()).toBe(true);
    expect(recover).toHaveBeenCalledWith(failure, undefined, undefined);
    expect(post).toHaveBeenCalledWith('/api/log', expect.objectContaining({ method: 'POST' }));

    gate.retry();
    expect(gate.status()).toBe(GATE_STATUS.Retrying);
    gate.retry();
    await expect(loaded).resolves.toBe('module');
    expect(importModule).toHaveBeenCalledTimes(2);
    expect(gate.status()).toBe(GATE_STATUS.Ready);
  });

  it.each([
    [999, GATE_STATUS.Idle],
    [1000, GATE_STATUS.Slow],
  ])('an action that has waited %i ms reads %s', async (waited, status) => {
    const { gate } = started(() => new Promise<string>(() => undefined));
    gate.open();
    gate.act();
    await vi.advanceTimersByTimeAsync(waited);

    expect(gate.status()).toBe(status);
  });

  it('calls it ready once the code it said was still loading lands', async () => {
    let arrive: (module: string) => void = () => undefined;
    const { gate, loaded } = started(
      () =>
        new Promise<string>((resolve) => {
          arrive = resolve;
        }),
    );
    gate.open();
    gate.act();
    await vi.advanceTimersByTimeAsync(1000);

    arrive('module');

    await expect(loaded).resolves.toBe('module');
    expect(gate.status()).toBe(GATE_STATUS.Ready);
  });

  it('says nothing about an action the code overtook', async () => {
    const { gate, loaded } = started(async () => 'module');
    gate.open();
    gate.act();
    await expect(loaded).resolves.toBe('module');
    gate.act();
    await vi.advanceTimersByTimeAsync(1000);

    expect(gate.status()).toBe(GATE_STATUS.Idle);
  });

  it('puts focus back in the typed field when retry is pressed', async () => {
    const { gate, field } = started(() => Promise.reject(failure));
    field.value = 'whoami';
    gate.open();
    await vi.advanceTimersByTimeAsync(0);
    const focused = vi.spyOn(field, 'focus');

    gate.retry();

    expect(focused).toHaveBeenCalledWith({ preventScroll: true });
  });

  it.each([
    ['Enter', 'command'],
    ['Enter with draft', 'command'],
    ['Enter with draft then edit', null],
    ['Enter with draft and a different button before retry', null],
    ['Enter with draft then focus next', null],
    ['Enter with draft then focus next during replay', null],
    ['Enter with draft then leave and return', null],
    ['Enter with draft then leave during replay', null],
    ['pointer', 'command'],
    ['ArrowRight then Enter', 'next'],
    ['Enter then focus elsewhere', null],
    ['Enter then return to the section', null],
    ['Enter then return during replay', null],
  ])('replays %s after keyboard retry returns focus, activating %s', async (input, expected) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = setupUser();
    let rejectLoad: (error: Error) => void = () => undefined;
    const pending = new Promise<string>((_, reject) => {
      rejectLoad = reject;
    });
    const importModule = vi.fn(async () => 'module').mockReturnValueOnce(pending);
    const { gate, field, loaded } = started(importModule);
    const typed = input.startsWith('Enter with draft');
    if (typed) field.value = 'my draft';
    const host = document.getElementById('host') as HTMLElement;
    host.tabIndex = -1;
    const help = screen.getByRole('button', { name: 'command' });
    const next = document.createElement('button');
    next.type = 'button';
    next.textContent = 'next';
    help.after(next);
    const use = watch(host, gate.open);
    const restoreClicks = swallowClicks();
    const restoreKeys = swallowKeys();
    try {
      help.focus();
      if (input === 'pointer') await user.click(help);
      else
        await user.keyboard(input === 'ArrowRight then Enter' ? '{ArrowRight}{Enter}' : '{Enter}');
    } finally {
      restoreKeys();
      restoreClicks();
    }
    expect(importModule).toHaveBeenCalledTimes(1);
    if (input === 'Enter with draft and a different button before retry') next.focus();
    rejectLoad(failure);
    await vi.advanceTimersByTimeAsync(0);
    expect(gate.status()).toBe(GATE_STATUS.Failed);
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'eb-reload';
    retry.addEventListener('click', gate.retry);
    host.append(retry);
    retry.focus();
    const target = typed ? field : host;
    const focused = vi.spyOn(target, 'focus');
    await user.keyboard('{Enter}');
    expect(target).toHaveFocus();
    expect(focused).toHaveBeenCalledWith({ preventScroll: true });
    await expect(loaded).resolves.toBe('module');
    if (input === 'Enter then focus elsewhere')
      screen.getByRole('button', { name: 'outside' }).focus();
    if (input === 'Enter with draft then focus next') next.focus();
    if (input === 'Enter with draft then edit') field.value = 'another draft';
    if (
      input === 'Enter then return to the section' ||
      input === 'Enter with draft then leave and return'
    ) {
      screen.getByRole('button', { name: 'outside' }).focus();
      target.focus();
    }
    const activated: string[] = [];
    help.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight') next.focus();
    });
    for (const control of [help, next]) {
      control.addEventListener('click', () => activated.push(control.textContent));
    }

    use.replay();
    if (input === 'Enter with draft then focus next during replay') next.focus();
    if (
      input === 'Enter then return during replay' ||
      input === 'Enter with draft then leave during replay'
    ) {
      screen.getByRole('button', { name: 'outside' }).focus();
      target.focus();
    }
    vi.runAllTimers();

    expect(activated).toEqual(expected ? [expected] : []);
    if (input.includes('focus next')) expect(next).toHaveFocus();
    expect(importModule).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['above', -40],
    ['below', window.innerHeight],
  ])('allows focus to scroll to the typed field %s the viewport on retry', async (_, top) => {
    const { gate, field } = started(() => Promise.reject(failure));
    field.value = 'whoami';
    gate.open();
    await vi.advanceTimersByTimeAsync(0);
    vi.spyOn(field, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 120, 40));
    const focused = vi.spyOn(field, 'focus');

    gate.retry();

    expect(field).toHaveFocus();
    expect(focused).toHaveBeenCalledWith({ preventScroll: false });
  });

  it('cancels outstanding recovery probes on retry and marks the new load as requested', async () => {
    const { gate } = started(() => Promise.reject(failure));
    gate.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(gate.status()).toBe(GATE_STATUS.Failed);

    gate.retry();
    expect(recover).toHaveBeenLastCalledWith(null, undefined, true);
    await vi.advanceTimersByTimeAsync(0);

    expect(recover).toHaveBeenLastCalledWith(failure, undefined, true);
    expect(gate.status()).toBe(GATE_STATUS.Stuck);
  });

  it('is stuck once the retry fails too', async () => {
    const { gate, field, settled } = started(() => Promise.reject(failure));
    field.value = 'whoami';
    gate.open();
    await vi.advanceTimersByTimeAsync(0);
    gate.retry();
    await vi.advanceTimersByTimeAsync(0);

    expect(gate.status()).toBe(GATE_STATUS.Stuck);
    expect(settled).not.toHaveBeenCalled();
  });

  it('keeps the server markup after a failed load where nothing was typed', async () => {
    const { gate, settled } = started(() => Promise.reject(failure));
    gate.open();
    await vi.advanceTimersByTimeAsync(0);

    expect(settled).not.toHaveBeenCalled();
    expect(gate.status()).toBe(GATE_STATUS.Failed);
    expect(gate.kept()).toBe(false);
  });

  it('leaves a failed load to the error box where there is no server markup', async () => {
    const { gate, loaded } = started(() => Promise.reject(failure));
    gate.openWithoutMarkup();

    await expect(loaded).rejects.toBe(failure);
    expect(gate.status()).toBe(GATE_STATUS.Idle);
  });

  it('asks again by itself when the connection dropped under a load over typed text', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const importModule = vi
      .fn(async () => 'module')
      .mockImplementationOnce(() => {
        online.mockReturnValue(false);
        return Promise.reject(failure);
      });
    const { gate, field, loaded } = started(importModule);
    field.value = 'whoami';
    gate.use();
    gate.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(gate.status()).toBe(GATE_STATUS.Waiting);

    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));

    await expect(loaded).resolves.toBe('module');
    expect(importModule).toHaveBeenCalledTimes(2);
  });

  it('waits, with nothing typed, when the connection drops under a load', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const importModule = vi
      .fn(async () => 'module')
      .mockImplementationOnce(() => {
        online.mockReturnValue(false);
        return Promise.reject(failure);
      });
    const { gate, loaded, settled } = started(importModule);
    gate.use();
    gate.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).not.toHaveBeenCalled();
    expect(gate.status()).toBe(GATE_STATUS.Waiting);

    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));

    await expect(loaded).resolves.toBe('module');
  });
});
