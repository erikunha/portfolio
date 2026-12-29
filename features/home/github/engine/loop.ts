import { MS_PER_SECOND } from '@/lib/time/time';

const FRAME_RATE = 30;
const DRAG_FRAME_RATE = 60;
const FRAME_MS = MS_PER_SECOND / FRAME_RATE;
const DRAG_FRAME_MS = MS_PER_SECOND / DRAG_FRAME_RATE;
const EARLY_MS = 4;
const BEHIND_MS = 100;
const LONGEST_STEP_MS = 500;
const LATE_MS = 60;
const LATE_FRAMES = 6;

export type Play = {
  clock: number;
  held: number;
  previous: number;
  step: number;
  on: boolean;
  seen: boolean;
  begun: boolean;
};

export type Loop = {
  once: () => void;
  gate: () => void;
  rest: () => void;
};

export function frameLoop(
  play: Play,
  input: { down: boolean; flying?: boolean },
  paint: () => void,
  { live, late }: { live: () => boolean; late: () => void },
): Loop {
  let last = 0;
  let due = 0;
  let raf = 0;
  let behind = 0;
  const tick = (now: number) => {
    raf = window.requestAnimationFrame(tick);
    if (now < due - EARLY_MS) return;
    const gap = input.down || input.flying ? DRAG_FRAME_MS : FRAME_MS;
    due = now - due > BEHIND_MS ? now + gap : due + gap;
    behind = last && now - last > LATE_MS ? behind + 1 : 0;
    if (behind === LATE_FRAMES) {
      behind = 0;
      late();
    }
    if (last && play.begun) play.clock += Math.min(now - last, LONGEST_STEP_MS);
    last = now;
    paint();
  };
  const rest = () => {
    window.cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
    due = 0;
    behind = 0;
  };
  const once = () => {
    if (raf || !play.seen || document.hidden || !live()) return;
    raf = window.requestAnimationFrame(() => {
      raf = 0;
      paint();
    });
  };
  const gate = () => {
    rest();
    if (play.on && play.seen && !document.hidden && live())
      raf = window.requestAnimationFrame(tick);
    else once();
  };
  return { once, gate, rest };
}
