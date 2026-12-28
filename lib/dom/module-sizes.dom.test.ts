import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFERRED_CLASS } from './defer-props';
import { KEEP_MODULE_SIZES_SCRIPT, RELEASE_FRAGMENT_SCRIPT } from './module-sizes';

const HEIGHT = 2263;
const RULE = `#sec-contact{--module-estimate:${HEIGHT}px}`;
const PHONE_PX = 390;
const DESKTOP_PX = 1280;

class Sheet {
  text = '';
  replaceSync(text: string) {
    this.text = text;
  }
}

const listeners: [string, EventListener][] = [];

function arriveBy(type: string, width = PHONE_PX) {
  vi.stubGlobal('innerWidth', width);
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type } as never]);
  Object.defineProperty(document, 'adoptedStyleSheets', {
    configurable: true,
    writable: true,
    value: [],
  });
  new Function(KEEP_MODULE_SIZES_SCRIPT)();
}

function leave() {
  window.dispatchEvent(new Event('pagehide'));
}

const restored = () =>
  (document.adoptedStyleSheets as unknown as Sheet[]).map((sheet) => sheet.text);

describe('deferred module sizes across documents', () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    vi.stubGlobal('CSSStyleSheet', Sheet);
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener) => {
      listeners.push([type, listener as EventListener]);
      add(type, listener);
    });
    document.body.innerHTML = `<section id="sec-contact" class="${DEFERRED_CLASS}"></section>`;
    const section = document.getElementById('sec-contact') as HTMLElement;
    Object.defineProperty(section, 'clientHeight', { value: HEIGHT });
  });

  afterEach(() => {
    for (const [type, listener] of listeners.splice(0)) {
      window.removeEventListener(type, listener);
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, 'adoptedStyleSheets');
    document.body.innerHTML = '';
  });

  it.each(['back_forward', 'reload'])('a %s gives each module the height it had', (type) => {
    arriveBy('navigate');
    leave();

    arriveBy(type);

    expect(restored()).toEqual([RULE]);
  });

  it('a new visit keeps the estimates', () => {
    arriveBy('navigate');
    leave();

    arriveBy('navigate');

    expect(restored()).toEqual([]);
  });

  it('heights measured at another width are not used', () => {
    arriveBy('navigate', PHONE_PX);
    leave();

    arriveBy('back_forward', DESKTOP_PX);

    expect(restored()).toEqual([]);
  });

  it('a change of width drops the restored heights', () => {
    arriveBy('navigate');
    leave();
    arriveBy('back_forward');

    window.dispatchEvent(new Event('resize'));
    expect(restored()).toEqual([RULE]);
    vi.stubGlobal('innerWidth', DESKTOP_PX);
    window.dispatchEvent(new Event('resize'));

    expect(restored()).toEqual([]);
  });

  it.each(['back_forward', 'reload'])('a %s holds the place against the fragment', (type) => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    vi.stubGlobal('scrollX', 0);
    vi.stubGlobal('scrollY', HEIGHT);
    window.history.replaceState(null, '', '/#sec-contact');
    arriveBy(type);
    new Function(RELEASE_FRAGMENT_SCRIPT)();

    window.dispatchEvent(new Event('load'));

    expect(scrollTo).toHaveBeenCalledWith(0, HEIGHT);
  });

  it('a new visit leaves the fragment in charge', () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    window.history.replaceState(null, '', '/#sec-contact');
    arriveBy('navigate');
    new Function(RELEASE_FRAGMENT_SCRIPT)();

    window.dispatchEvent(new Event('load'));

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('blocked storage leaves the page as it was', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    expect(() => arriveBy('back_forward')).not.toThrow();
    expect(restored()).toEqual([]);
  });
});
