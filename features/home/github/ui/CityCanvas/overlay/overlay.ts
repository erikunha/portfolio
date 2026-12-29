import { githubCityCanvas } from '@/content/github-city-canvas';
import type { SiteLocale } from '@/content/site-locale';
import type { Camera } from '@/features/home/github/engine/camera';
import type { CityOptions, Flown, Room } from '@/features/home/github/engine/city';
import { type Light, type Navigator, navigator } from '@/features/home/github/engine/nav/navigator';
import { spreadOf, targetOf } from '@/features/home/github/engine/nav/places';
import { visit } from '@/features/home/github/engine/pick';
import { type Box, covers, shadesOf, within } from './boxes';
import { cluster, keys } from './controls';
import { el } from './dom';
import { watchIdle } from './idle';
import { placeTags, type Space, type Tag, tagsOf } from './tags';
import { tips } from './tips';

const SHADES = 16;
const WIDE_PX = 768;
const WIDE_SECTION_PX = 960;
const LEAST_GAP = { wide: 96, narrow: 48 } as const;
const BUTTON = { size: 44, apart: 4 } as const;
const CARD = { width: 280, height: 80, floor: 20, slack: 4 } as const;
const KEPT = { must: 4, may: 1 } as const;
const MONTH_TAGS = { wide: 12, narrow: 2 } as const;
const HOME = { drift: 1, zoom: 0.05 } as const;
const CENTRE = { wide: { x: 0.46, y: 0.46 }, narrow: { y: 0.34 } } as const;
const TALL_SHARE = 0.55;
const FACING_ZOOM = 0.78;
const CONTROLS =
  '.city-nav > button:not([hidden]):not(.city-back:not([data-away])), .city-pad:not([hidden])';
const CARD_SHOWN = '.city-canvas-layer:not([hidden]) .city-canvas-box';
export const HOW_ID = 'city-how';

const seen = { seen: false };

export type OverlaySetup = {
  host: HTMLElement;
  surface: HTMLElement;
  locale: SiteLocale;
  still: () => boolean;
};

export type Overlay = Required<Pick<CityOptions, 'drive' | 'lens' | 'room' | 'clash'>> & {
  destroy: () => void;
};

type Parts = { section: HTMLElement; head: HTMLElement; score: HTMLElement };

function partsOf(host: HTMLElement): Parts {
  const section = host.closest<HTMLElement>('.github-city, [data-city-scope]') ?? host;
  const find = (selector: string) => section.querySelector<HTMLElement>(selector) ?? host;
  return { section, head: find('[data-city-head]'), score: find('[data-city-copy]') };
}

function arrangeButtons(group: HTMLElement, { head, score }: Parts): void {
  const count = group.querySelectorAll(':scope > button:not([hidden])').length;
  const column = count * BUTTON.size + (count - 1) * BUTTON.apart;
  const gap = window.innerWidth >= WIDE_PX ? LEAST_GAP.wide : LEAST_GAP.narrow;
  group.toggleAttribute('data-row', head.offsetTop + column + gap > score.offsetTop);
}

function middle(tip: HTMLElement, { view }: Flown, head: Box, score: Box): Box {
  const { offsetWidth: width, offsetHeight: height } = tip;
  const left = Math.round((view.width - width) / 2);
  const top = Math.round((head.bottom + score.top - height) / 2);
  tip.style.transform = `translate(${left}px,${top}px)`;
  return { left, top, right: left + width, bottom: top + height };
}

function strip({ view }: Flown, score: Box, height: number): Box {
  const left = (view.width - CARD.width) / 2;
  const bottom = score.top - CARD.floor;
  return { left, top: bottom - height + CARD.slack, right: left + CARD.width, bottom };
}

function atRest(nav: Navigator): boolean {
  const pose = nav.pose();
  if (!pose) return true;
  return Math.hypot(pose.x, pose.z) < HOME.drift && Math.abs(pose.zoom - 1) < HOME.zoom;
}

function roomOf(section: HTMLElement, width: number, height: number): Room {
  const room = { left: 0, top: 0, right: width, bottom: height };
  const from = section.querySelector('canvas')?.getBoundingClientRect();
  if (!from) return room;
  for (const part of section.querySelectorAll('[data-city-head], [data-city-copy]')) {
    const box = part.getBoundingClientRect();
    const right = box.right - from.left;
    if (box.height > height * TALL_SHARE && right + CARD.width <= width) {
      room.left = Math.max(room.left, right);
    } else if (box.top - from.top + box.height / 2 < height / 2) {
      room.top = Math.max(room.top, box.bottom - from.top);
    } else room.bottom = Math.min(room.bottom, box.top - from.top);
  }
  return room;
}

const lensOf =
  (section: HTMLElement): Overlay['lens'] =>
  (found, width, height) => {
    if (section.clientWidth < WIDE_SECTION_PX) {
      return { ...found, centreY: height * CENTRE.narrow.y };
    }
    return { ...found, centreX: width * CENTRE.wide.x, centreY: height * CENTRE.wide.y };
  };

function face(nav: Navigator, own: Tag['buildings']): void {
  const { heading, x, z } = targetOf(spreadOf(own));
  nav.fly({ heading, x: x / 2, z: z / 2, zoom: FACING_ZOOM });
}

type Stage = Parts & {
  tags: Tag[];
  held: Tag | null;
  lit: Light | null;
  guard: { box: Box; weight: number }[];
  shades: ReturnType<typeof shadesOf>;
  tallest: number;
  group: HTMLElement;
  guide: ReturnType<typeof tips>;
  nav: () => Navigator;
};

function select(stage: Stage, tag: Tag | null): void {
  stage.held?.element.setAttribute('aria-pressed', 'false');
  stage.held = tag;
  stage.held?.element.setAttribute('aria-pressed', 'true');
  stage.lit = stage.held?.light ?? null;
  stage.nav().light(stage.lit);
}

function press(stage: Stage, tag: Tag): void {
  const off = stage.held === tag;
  select(stage, off ? null : tag);
  if (off) stage.nav().home();
  else face(stage.nav(), tag.buildings);
}

function spaceOf(stage: Stage, scene: Flown, fixed: readonly [Box, Box], tip: Box | null): Space {
  const local = within(scene.canvas);
  const all = (selector: string) => [...stage.section.querySelectorAll(selector)].map(local);
  const [head, score] = fixed;
  const narrow = window.innerWidth < WIDE_PX;
  const shaded = [...fixed, ...(tip ? [tip] : [])];
  return {
    taken: [...shaded, ...all(CONTROLS)],
    card: all(CARD_SHOWN),
    kept: narrow ? [strip(scene, score, stage.tallest)] : [],
    field: { top: head.top, bottom: score.top },
    months: narrow ? MONTH_TAGS.narrow : MONTH_TAGS.wide,
    roam: narrow,
    stay: atRest(stage.nav()),
    most: SHADES - shaded.length,
  };
}

function relightWhenMoved(stage: Stage, scene: Flown): void {
  const local = within(scene.canvas);
  const spots = () =>
    [...stage.section.querySelectorAll(`${CONTROLS}, ${CARD_SHOWN}`)]
      .map((one) => JSON.stringify(local(one)))
      .join();
  const used = spots();
  queueMicrotask(() => {
    if (spots() !== used) stage.nav().light(stage.lit);
  });
}

function framed(stage: Stage, scene: Flown, cam: Camera, seconds: number): number[] {
  const local = within(scene.canvas);
  arrangeButtons(stage.group, stage);
  const fixed = [local(stage.head), local(stage.score)] as const;
  const tip = stage.guide.frame(seconds)
    ? middle(stage.guide.element, scene, fixed[0], fixed[1])
    : null;
  relightWhenMoved(stage, scene);
  const card = stage.section.querySelector<HTMLElement>('.city-canvas-box');
  stage.tallest = Math.max(stage.tallest, card?.offsetHeight ?? 0);
  const space = spaceOf(stage, scene, fixed, tip);
  const seats = placeTags(stage.tags, scene, cam, space);
  const shaded = [...fixed, ...(tip ? [tip] : [])];
  stage.guard = [
    ...space.taken.map((box) => ({ box, weight: KEPT.must })),
    ...seats.map(({ tag, box }) => ({
      box,
      weight: tag.rank === 'first' ? KEPT.must : KEPT.may,
    })),
  ];
  return stage.shades(shaded, seats);
}

type Page = Omit<OverlaySetup, 'still'> & { layer: HTMLElement; group: HTMLElement };

function ready(stage: Stage, scene: Flown, { host, surface, locale, layer, group }: Page): void {
  const words = githubCityCanvas[locale];
  if (stage.held) stage.nav().light(null);
  stage.held = null;
  stage.lit = null;
  stage.tags = tagsOf(scene, { locale, press: (tag) => press(stage, tag) });
  layer.replaceChildren(stage.guide.element, ...stage.tags.map((tag) => tag.element));
  host.replaceChildren(group, layer);
  const named = {
    tabindex: '0',
    role: 'application',
    'aria-label': words.city,
    'aria-describedby': HOW_ID,
  };
  for (const [name, value] of Object.entries(named)) surface.setAttribute(name, value);
}

function stageOf(
  parts: Parts,
  group: HTMLElement,
  guide: Stage['guide'],
  nav: Stage['nav'],
): Stage {
  return {
    ...parts,
    tags: [],
    held: null,
    lit: null,
    guard: [],
    shades: shadesOf(SHADES),
    tallest: CARD.height,
    group,
    guide,
    nav,
  };
}

function idleReturn(stage: Stage, signal: AbortSignal) {
  return watchIdle(stage.section, signal, (protectedFocus) => {
    if (!stage.nav().resume(protectedFocus)) return false;
    if (stage.held) select(stage, null);
    return true;
  });
}

export function overlay({ host, surface, locale, still }: OverlaySetup): Overlay {
  const words = githubCityCanvas[locale];
  const halt = new AbortController();
  const parts = partsOf(host);
  let found: Navigator | null = null;
  const nav = () => found as Navigator;
  const controls = cluster(words, nav);
  const guide = tips({ words: words.tips, nav, still, visit: seen });
  const layer = el('div', { class: 'city-tags' });
  const stage = stageOf(parts, controls.element, guide, nav);
  const active = idleReturn(stage, halt.signal);
  found = navigator(
    {
      moved: (away) => {
        controls.away(away);
        if (!away) for (const tag of stage.tags) tag.reseat();
      },
      moving: (now) => stage.section.toggleAttribute('data-moving', now),
      picked: (building) => controls.offer(building ? () => visit(building) : null),
      framed: (scene, cam, shot) => {
        shot.shade = framed(stage, scene, cam, shot.seconds);
      },
      ready: (scene) =>
        ready(stage, scene, { host, surface, locale, layer, group: controls.element }),
      holds: () =>
        guide.holds() ||
        (active() && (stage.held !== null || stage.section.matches(':has(:focus-visible)'))),
    },
    still,
  );
  keys(surface, nav, halt.signal);
  guide.listen(parts.section, halt.signal);

  return {
    drive: (scene) => nav().drive(scene),
    lens: lensOf(parts.section),
    room: (width, height) => roomOf(parts.section, width, height),
    clash: (card) =>
      stage.guard.reduce((cost, one) => (covers(card, one.box) ? cost + one.weight : cost), 0),
    destroy: () => {
      halt.abort();
      host.replaceChildren();
      parts.section.removeAttribute('data-moving');
      for (const name of ['tabindex', 'role', 'aria-label', 'aria-describedby']) {
        surface.removeAttribute(name);
      }
    },
  };
}
