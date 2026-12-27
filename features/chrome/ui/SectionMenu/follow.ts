const PICKABLE = '.wm-item, .wm-clip';
const PICTURED = '[data-sec]';
const ZOOM = { duration: 420, easing: 'cubic-bezier(0.72, 0, 0.18, 1)' };

export async function follow(panel: HTMLElement, source: string) {
  const slot = panel.querySelector('.wm-slot');
  if (slot && !slot.firstChild) {
    const response = await fetch(source);
    if (response.ok) slot.innerHTML = await response.text();
  }

  const listening = new AbortController();
  const here = panel.querySelector<HTMLElement>('[aria-current="location"]')?.dataset.sec;
  let chosen: string | undefined;
  let shown: string | undefined;

  const show = (id: string | undefined) => {
    if (!id || id === shown) return;
    for (const node of panel.querySelectorAll<HTMLElement>(PICTURED)) {
      node.toggleAttribute('data-was', node.dataset.sec === shown);
      node.toggleAttribute('data-on', node.dataset.sec === id);
    }
    shown = id;
  };

  const zoom = (direction: PlaybackDirection) => {
    const view = panel.querySelector('.wm-view');
    const box = view?.getBoundingClientRect();
    if (!box?.width || document.body.dataset.motion === 'reduce') return;
    const page = `translate(${-box.left}px, ${-box.top}px) scale(${innerWidth / box.width}, ${innerHeight / box.height})`;
    return view?.animate([{ transform: page }, { transform: 'none' }], { ...ZOOM, direction })
      .finished;
  };

  const idOf = (node: unknown, within: string) =>
    (node as Element | null)?.closest<HTMLElement>(within)?.dataset.sec;
  const point = (event: PointerEvent) =>
    show(idOf(document.elementFromPoint?.(event.clientX, event.clientY), PICKABLE));
  const options = { signal: listening.signal, capture: true };
  panel.addEventListener('pointerdown', point, options);
  panel.addEventListener('pointermove', point, options);
  panel.addEventListener('focusin', (e) => show(idOf(e.target, PICKABLE)), options);
  panel.addEventListener(
    'click',
    (e) => {
      chosen = idOf(e.target, PICTURED);
      show(chosen);
    },
    options,
  );

  show(here ?? idOf(panel.querySelector('.wm-item'), PICKABLE));

  return {
    enter: () => zoom('normal'),
    leave: () => {
      show(chosen ?? here);
      return zoom('reverse');
    },
    stop: () => listening.abort(),
  };
}

export type Follower = Awaited<ReturnType<typeof follow>>;
