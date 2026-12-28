const PICKABLE = '.wm-item, .wm-clip';
const PICTURED = '[data-sec]';
const ZOOM = { duration: 420, easing: 'cubic-bezier(0.72, 0, 0.18, 1)' };

const WHOLE_LIMIT = 1.12;
const FADE_PX = 56;
const PX_PER_SECOND = 45;
const MOVING_SHARE = 0.88;

function pace(image: HTMLImageElement) {
  const screen = image.closest<HTMLElement>('.wm-screen');
  if (!screen?.clientWidth || !image.naturalWidth) return;
  const height = (screen.clientWidth * image.naturalHeight) / image.naturalWidth;
  const travel = height - screen.clientHeight + FADE_PX;
  const long = height > screen.clientHeight * WHOLE_LIMIT;
  image.closest('.wm-shot')?.toggleAttribute('data-long', long);
  image.style.setProperty('--wm-travel', `${-travel}px`);
  image.style.setProperty('--wm-slide', `${travel / PX_PER_SECOND / MOVING_SHARE}s`);
}

async function fetchAhead(panel: HTMLElement, closed: AbortSignal) {
  const connection = (navigator as { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
  const current = panel.querySelector<HTMLImageElement>('.wm-shot[data-on] img');
  for (const image of [current, ...panel.querySelectorAll<HTMLImageElement>('.wm-shot img')]) {
    if (closed.aborted || !image) return;
    image.fetchPriority = image === current ? 'high' : 'low';
    image.loading = 'eager';
    await image.decode().catch(() => undefined);
  }
}

function zoom(panel: HTMLElement, direction: PlaybackDirection) {
  const view = panel.querySelector('.wm-view');
  if (!view || document.body.dataset.motion === 'reduce') return;
  const box = view.getBoundingClientRect();
  const page = `translate(${-box.left}px, ${-box.top}px) scale(${innerWidth / box.width}, ${innerHeight / box.height})`;
  return view.animate?.([{ transform: page }, { transform: 'none' }], { ...ZOOM, direction })
    .finished;
}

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
    const image = panel.querySelector<HTMLImageElement>('.wm-shot[data-on] img');
    if (image) pace(image);
  };

  const idOf = (node: unknown, within: string) =>
    (node as Element | null)?.closest<HTMLElement>(within)?.dataset.sec;
  const point = (event: PointerEvent) =>
    show(idOf(document.elementFromPoint(event.clientX, event.clientY), PICKABLE));
  const options = { signal: listening.signal, capture: true };
  panel.addEventListener('load', (e) => pace(e.target as HTMLImageElement), options);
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

  show(here);
  zoom(panel, 'normal');
  fetchAhead(panel, listening.signal).catch(reportError);

  return {
    leave: () => {
      show(chosen ?? here);
      return zoom(panel, 'reverse');
    },
    stop: () => listening.abort(),
  };
}

export type Follower = Awaited<ReturnType<typeof follow>>;
