import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { MAIN_CONTENT_ID } from '@/components/PageMain';
import { jumpTarget, jumpToSection } from './sectionScroll';

const SECTION = 'sec-contact';
const OTHER_SECTION = 'sec-projects';
const SHIFTED_TOP = 2800;
const UNDER_HEADER_TOP = 21;
const AIM = 5420;
const NEAR_PX = 1;
const SHORT_OF_AIM = 2000;
const PAST_AIM = 6000;
const PADDING = 57;
const MARGIN = 4;
const CORRECTION_TIMEOUT_PAST_MS = 5000;
const MID_SCROLL_PAUSE_MS = 600;
const REST_PAST_MS = 200;

let scrollIntoView: ReturnType<typeof vi.fn>;

function takeAwayScrollEnd() {
  let owner: object | null = window;
  while (owner && !Object.hasOwn(owner, 'onscrollend')) owner = Object.getPrototypeOf(owner);
  if (!owner) return () => undefined;
  const holder = owner;
  const kept = Object.getOwnPropertyDescriptor(holder, 'onscrollend') as PropertyDescriptor;
  Reflect.deleteProperty(holder, 'onscrollend');
  return () => void Object.defineProperty(holder, 'onscrollend', kept);
}

function mount() {
  document.body.innerHTML = `<main id="${MAIN_CONTENT_ID}" tabindex="-1"><section id="${SECTION}" tabindex="-1"></section><section id="${OTHER_SECTION}" tabindex="-1"></section></main>`;
}

function section(id: string) {
  return document.getElementById(id) as HTMLElement;
}

function placeAt(id: string, top: number) {
  vi.spyOn(section(id), 'getBoundingClientRect').mockReturnValue({ top } as DOMRect);
}

function scrollTo(position: number) {
  vi.stubGlobal('scrollY', position);
}

function jumpFromTopTo(id: string, top: number) {
  scrollTo(0);
  placeAt(id, top);
  jumpToSection(id);
}

function scrollEnds() {
  window.dispatchEvent(new Event('scrollend'));
}

function pageScrolls(position: number) {
  scrollTo(position);
  window.dispatchEvent(new Event('scroll'));
}

describe('sectionScroll', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    mount();
    scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView =
      scrollIntoView as unknown as typeof Element.prototype.scrollIntoView;
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });

  afterEach(() => {
    jumpToSection('bio');
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute('style');
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('resolves Home to the main landmark and any other id to its own element', () => {
    expect(jumpTarget('bio')).toBe(section(MAIN_CONTENT_ID));
    expect(jumpTarget(SECTION)).toBe(section(SECTION));
    expect(jumpTarget('sec-missing')).toBeNull();
  });

  it('reports a missing target without scrolling or moving focus', () => {
    expect(jumpToSection('sec-missing')).toBe(false);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('scrolls to a section, focuses it and reports the jump', () => {
    expect(jumpToSection(SECTION)).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(document.activeElement).toBe(section(SECTION));
  });

  it('sends Home to the top and focuses the main landmark', () => {
    expect(jumpToSection('bio')).toBe(true);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(document.activeElement).toBe(section(MAIN_CONTENT_ID));
  });

  it('writes the chosen section in the address without a new history entry', () => {
    const entries = window.history.length;
    jumpToSection(SECTION);
    expect(window.location.hash).toBe(`#${SECTION}`);
    expect(window.history.length).toBe(entries);
  });

  it('drops the hash and keeps path and query when the jump is Home', () => {
    window.history.replaceState(null, '', `/pt?x=1#${SECTION}`);
    jumpToSection('bio');
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/pt?x=1',
    );
  });

  it('leaves the address alone when the target does not exist', () => {
    window.history.replaceState(null, '', `/pt#${SECTION}`);
    jumpToSection('sec-missing');
    expect(window.location.pathname + window.location.hash).toBe(`/pt#${SECTION}`);
  });

  it('aligns the section once when the scroll ends where it aimed and the section moved', () => {
    jumpFromTopTo(SECTION, AIM);
    scrollTo(AIM);
    placeAt(SECTION, UNDER_HEADER_TOP);
    scrollEnds();
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'start' });
    scrollEnds();
    expect(scrollIntoView, 'its own scroll end asks for nothing more').toHaveBeenCalledTimes(2);
  });

  it('allows the aim the room a fractional scroll position needs', () => {
    jumpFromTopTo(SECTION, AIM);
    scrollTo(AIM - NEAR_PX);
    scrollEnds();
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['short of it', SHORT_OF_AIM],
    ['past it', PAST_AIM],
  ])('leaves the reader where a drag of the scroll bar put the page, %s', (_, position) => {
    jumpFromTopTo(SECTION, AIM);
    scrollTo(position);
    placeAt(SECTION, SHIFTED_TOP);
    scrollEnds();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('takes the header space into account when it works out the aim', () => {
    document.documentElement.style.scrollPaddingTop = `${PADDING}px`;
    section(SECTION).style.scrollMarginTop = `${MARGIN}px`;
    jumpFromTopTo(SECTION, AIM);
    scrollTo(AIM - PADDING - MARGIN);
    scrollEnds();
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('keeps its correction when an interrupted scroll ends on the way', () => {
    jumpFromTopTo(SECTION, AIM);
    scrollTo(SHORT_OF_AIM);
    scrollEnds();
    scrollTo(AIM);
    scrollEnds();
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('leaves a later scroll alone once the jump has ended', () => {
    jumpFromTopTo(SECTION, AIM);
    scrollTo(AIM);
    scrollEnds();
    scrollTo(PAST_AIM);
    scrollEnds();
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['wheel', () => new Event('wheel')],
    ['touchstart', () => new Event('touchstart')],
    ['keydown', () => new KeyboardEvent('keydown', { key: 'ArrowDown' })],
    ['pointerdown', () => new Event('pointerdown')],
  ])('cancels the correction when the visitor scrolls by %s', (_, makeEvent) => {
    jumpFromTopTo(SECTION, AIM);
    scrollTo(AIM);
    window.dispatchEvent(makeEvent());
    scrollEnds();
    expect(
      scrollIntoView,
      'a correction after the visitor took over would fight their scroll',
    ).toHaveBeenCalledTimes(1);
  });

  it('cancels a correction that never saw its scroll end', () => {
    vi.useFakeTimers();
    jumpFromTopTo(SECTION, AIM);
    scrollTo(AIM);
    vi.advanceTimersByTime(CORRECTION_TIMEOUT_PAST_MS);
    scrollEnds();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('lets a second jump win over the first', () => {
    jumpFromTopTo(SECTION, AIM);
    jumpFromTopTo(OTHER_SECTION, AIM);
    scrollTo(AIM);
    scrollEnds();
    expect(scrollIntoView).toHaveBeenCalledTimes(3);
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(section(OTHER_SECTION));
    scrollEnds();
    expect(scrollIntoView).toHaveBeenCalledTimes(3);
  });

  it('drops the pending correction when the next jump is Home', () => {
    placeAt(SECTION, SHIFTED_TOP);
    jumpToSection(SECTION);
    jumpToSection('bio');
    scrollEnds();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('without scrollend, aligns once the page rests on the aim', () => {
    onTestFinished(takeAwayScrollEnd());
    vi.useFakeTimers();
    jumpFromTopTo(SECTION, AIM);

    pageScrolls(SHORT_OF_AIM);
    vi.advanceTimersByTime(MID_SCROLL_PAUSE_MS);
    pageScrolls(AIM);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(REST_PAST_MS);

    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('without scrollend, leaves a reader who took over where they are', () => {
    onTestFinished(takeAwayScrollEnd());
    vi.useFakeTimers();
    jumpFromTopTo(SECTION, AIM);

    pageScrolls(AIM);
    window.dispatchEvent(new Event('wheel'));
    pageScrolls(PAST_AIM);
    vi.advanceTimersByTime(REST_PAST_MS);

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
