import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFERRED_CLASS } from './defer-props';
import { KEEP_MODULE_SIZES_SCRIPT } from './module-sizes';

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
const documentListeners: [string, EventListener][] = [];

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

function forgetListeners() {
  for (const [type, listener] of listeners.splice(0)) {
    window.removeEventListener(type, listener);
  }
  for (const [type, listener] of documentListeners.splice(0)) {
    document.removeEventListener(type, listener);
  }
}

const restored = () =>
  (document.adoptedStyleSheets as unknown as Sheet[]).map((sheet) => sheet.text);

describe('deferred module sizes across documents', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal('CSSStyleSheet', Sheet);
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener) => {
      listeners.push([type, listener as EventListener]);
      add(type, listener);
    });
    const addToDocument = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation((type, listener) => {
      documentListeners.push([type, listener as EventListener]);
      addToDocument(type, listener);
    });
    document.body.innerHTML = `<section id="sec-contact" class="${DEFERRED_CLASS}"></section>`;
    vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
      return (this.hasAttribute('hidden') ? [] : [{}]) as unknown as DOMRectList;
    });
    const section = document.getElementById('sec-contact') as HTMLElement;
    Object.defineProperty(section, 'clientHeight', { value: HEIGHT });
  });

  afterEach(() => {
    forgetListeners();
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

  it('blocked storage leaves the page as it was', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    expect(() => arriveBy('back_forward')).not.toThrow();
    expect(restored()).toEqual([]);
  });

  describe('the place of the reader', () => {
    const ENTRY = 'entry-a';
    const OTHER_ENTRY = 'entry-b';
    const enter = (key: string) => vi.stubGlobal('navigation', { currentEntry: { key } });
    const sizes = (width = PHONE_PX) => sessionStorage.getItem(`erik.module-sizes:${width}/`);
    const place = (width = PHONE_PX, entry = ENTRY) =>
      sessionStorage.getItem(`erik.module-sizes:${width}/ ${entry}`);

    const LEFT_AT = -400;
    const SCROLLED = 3000;
    const GREW = 87;
    const scrollTo = vi.fn();

    function sectionAt(top: number) {
      const section = document.getElementById('sec-contact') as HTMLElement;
      vi.spyOn(section, 'getBoundingClientRect').mockReturnValue({ top } as DOMRect);
    }

    function leaveFrom(top: number, scrollY = SCROLLED) {
      document.body.innerHTML = `<main><section id="sec-contact" class="${DEFERRED_CLASS}"></section></main>`;
      sectionAt(top);
      vi.stubGlobal('scrollY', scrollY);
      arriveBy('navigate');
      leave();
      forgetListeners();
    }

    function load() {
      document.dispatchEvent(new Event('DOMContentLoaded'));
      window.dispatchEvent(new Event('load'));
      vi.runAllTimers();
    }

    beforeEach(() => {
      vi.useFakeTimers();
      scrollTo.mockClear();
      enter(ENTRY);
      vi.stubGlobal('scrollTo', scrollTo);
      window.history.scrollRestoration = 'auto';
    });

    afterEach(() => {
      vi.useRealTimers();
      window.history.replaceState(null, '', '/');
    });

    it.each(['back_forward', 'reload'])('a %s puts the section back where it was', (type) => {
      leaveFrom(LEFT_AT);
      vi.stubGlobal('scrollY', 0);
      sectionAt(SCROLLED + LEFT_AT + GREW);

      arriveBy(type);
      expect(window.history.scrollRestoration).toBe('manual');
      load();

      expect(scrollTo).toHaveBeenCalledTimes(3);
      expect(scrollTo).toHaveBeenLastCalledWith({ top: SCROLLED + GREW, behavior: 'instant' });
      expect(window.history.scrollRestoration).toBe('auto');
    });

    it('a place above every section is the scroll position', () => {
      leaveFrom(window.innerHeight);

      arriveBy('back_forward');
      load();

      expect(scrollTo).toHaveBeenLastCalledWith({ top: SCROLLED, behavior: 'instant' });
    });

    it.each(['wheel', 'touchstart', 'keydown', 'pointerdown', 'click'])(
      'a %s keeps the reader',
      (type) => {
        leaveFrom(LEFT_AT);
        arriveBy('back_forward');

        window.dispatchEvent(new Event(type));
        load();

        expect(scrollTo).not.toHaveBeenCalled();
        expect(window.history.scrollRestoration).toBe('auto');
      },
    );

    it('a section the page does not render is not the place', () => {
      document.body.innerHTML = `<main><section id="bio" hidden></section><section id="sec-contact"></section></main>`;
      vi.spyOn(
        document.getElementById('bio') as HTMLElement,
        'getBoundingClientRect',
      ).mockReturnValue({ top: 0 } as DOMRect);
      sectionAt(window.innerHeight);
      vi.stubGlobal('scrollY', SCROLLED);
      arriveBy('navigate');
      leave();
      forgetListeners();

      vi.stubGlobal('scrollY', 0);
      arriveBy('reload');
      load();

      expect(scrollTo).toHaveBeenLastCalledWith({ top: SCROLLED, behavior: 'instant' });
    });

    it('leaving before the reader is back saves nothing and hands restoration back', () => {
      leaveFrom(LEFT_AT);
      const kept = [sizes(), place()];
      document.body.innerHTML = '';

      arriveBy('reload');
      leave();

      expect([sizes(), place()]).toEqual(kept);
      expect(window.history.scrollRestoration).toBe('auto');
    });

    it('a page without deferred modules keeps the heights of the last one that had them', () => {
      leaveFrom(LEFT_AT);
      const kept = sizes();
      document.body.innerHTML = '';

      arriveBy('navigate');
      leave();

      expect(sizes()).toBe(kept);
    });

    it('each history entry keeps its own place', () => {
      leaveFrom(LEFT_AT);
      enter(OTHER_ENTRY);
      leaveFrom(window.innerHeight, GREW);

      enter(ENTRY);
      vi.stubGlobal('scrollY', 0);
      sectionAt(SCROLLED + LEFT_AT);
      arriveBy('back_forward');
      load();

      expect(scrollTo).toHaveBeenLastCalledWith({ top: SCROLLED, behavior: 'instant' });
    });

    it('without the Navigation API the browser keeps the scroll position', () => {
      vi.stubGlobal('navigation', undefined);
      leaveFrom(LEFT_AT);

      arriveBy('back_forward');
      load();

      expect(scrollTo).not.toHaveBeenCalled();
      expect(window.history.scrollRestoration).toBe('auto');
      expect(restored()).toHaveLength(1);
    });

    it('a rotation saves the place under the new width', () => {
      leaveFrom(LEFT_AT);
      sessionStorage.clear();
      arriveBy('navigate', PHONE_PX);

      vi.stubGlobal('innerWidth', DESKTOP_PX);
      leave();

      expect(place(DESKTOP_PX)).not.toBeNull();
      expect(place(PHONE_PX)).toBeNull();
    });

    it('a browser that cannot construct a stylesheet still gets its place back', () => {
      leaveFrom(LEFT_AT);
      vi.stubGlobal(
        'CSSStyleSheet',
        class {
          constructor() {
            throw new TypeError('Illegal constructor');
          }
        },
      );

      arriveBy('back_forward');
      load();

      expect(scrollTo).toHaveBeenCalled();
    });

    it('a place that cannot be read does not stop the next one from being saved', () => {
      sessionStorage.setItem(`erik.module-sizes:${PHONE_PX}/ ${ENTRY}`, '{bad');
      arriveBy('reload');

      leave();

      expect(JSON.parse(place() as string)).toHaveLength(3);
      expect(window.history.scrollRestoration).toBe('auto');
    });

    it('a new visit is left to the browser', () => {
      leaveFrom(LEFT_AT);

      arriveBy('navigate');
      load();

      expect(scrollTo).not.toHaveBeenCalled();
      expect(window.history.scrollRestoration).toBe('auto');
    });

    it('a page that does not show the section of its address saves no place', () => {
      window.history.replaceState(null, '', '/#sec-missing');
      leaveFrom(LEFT_AT);

      arriveBy('reload');
      load();

      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('a place is used only at the width it was left at', () => {
      leaveFrom(LEFT_AT);

      arriveBy('back_forward', DESKTOP_PX);
      load();

      expect(scrollTo).not.toHaveBeenCalled();
    });
  });
});
