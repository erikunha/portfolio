const PICKABLE = '.wm-item, .wm-clip';
const PICTURED = '[data-sec]';
const CURRENT = '.wm-item[aria-current="location"]';
const ZOOM = { duration: 420, easing: 'cubic-bezier(0.72, 0, 0.18, 1)' };

export async function fill(panel: HTMLElement, source: string) {
  const view = panel.querySelector('.wm-view');
  if (!view || view.childElementCount > 0) return;
  const response = await fetch(source);
  if (!response.ok) return;
  const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
  if (view.childElementCount > 0) return;
  for (const part of [...parsed.body.children]) {
    panel.querySelector(`.${part.className}`)?.replaceChildren(...part.childNodes);
  }
}

export function follow(panel: HTMLElement) {
  const listening = new AbortController();
  const here = panel.querySelector<HTMLElement>(CURRENT)?.dataset.sec;
  const view = panel.querySelector<HTMLElement>('.wm-view');
  const names = panel.querySelector<HTMLElement>('.wm-names');
  let shown = panel.querySelector<HTMLElement>(`${PICTURED}[data-on]`)?.dataset.sec;
  let chosen: string | undefined;

  const show = (id: string | undefined) => {
    if (!id) return;
    panel.toggleAttribute('data-here', id === here);
    if (id === shown) return;
    for (const node of panel.querySelectorAll<HTMLElement>(PICTURED)) {
      node.toggleAttribute('data-was', node.dataset.sec === shown);
      node.toggleAttribute('data-on', node.dataset.sec === id);
    }
    shown = id;
  };

  const zoom = (direction: PlaybackDirection) => {
    if (document.body.dataset.motion === 'reduce' || !view?.animate) return null;
    const box = view.getBoundingClientRect();
    if (!box.width) return null;
    const page = `translate(${-box.left}px, ${-box.top}px) scale(${innerWidth / box.width}, ${innerHeight / box.height})`;
    return view.animate([{ transform: page }, { transform: 'none' }], {
      ...ZOOM,
      direction,
      fill: 'backwards',
    });
  };

  const idOf = (node: Element | null | undefined, within: string) =>
    node?.closest<HTMLElement>(within)?.dataset.sec;
  const point = (event: PointerEvent) =>
    show(idOf(document.elementFromPoint?.(event.clientX, event.clientY), PICKABLE));
  const options = { signal: listening.signal };
  panel.addEventListener('pointerdown', point, options);
  panel.addEventListener('pointermove', point, options);
  panel.addEventListener('focusin', (e) => show(idOf(e.target as Element, PICKABLE)), options);
  panel.addEventListener(
    'click',
    (e) => {
      chosen = idOf(e.target as Element, PICTURED);
      show(chosen);
    },
    { ...options, capture: true },
  );

  show(here);
  if (names) names.style.touchAction = panel.scrollHeight > panel.clientHeight ? 'pan-y' : 'none';
  zoom('normal');

  return {
    leave: () => {
      show(chosen ?? here);
      return zoom('reverse')?.finished;
    },
    stop: () => listening.abort(),
  };
}

export type Follower = ReturnType<typeof follow>;
