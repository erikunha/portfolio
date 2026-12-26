import { motionInEffect } from '@/lib/motion/motion';
import { createTypist, type TypedFrame } from './typist';

export type TypedAnswer = ReturnType<typeof createTypedAnswer>;

function releaseOnFailure(draw: FrameRequestCallback, release: () => void): FrameRequestCallback {
  return (now) => {
    try {
      draw(now);
    } catch (error) {
      release();
      throw error;
    }
  };
}

export function createTypedAnswer() {
  let paint: ((frame: TypedFrame) => void) | null = null;
  let typist = createTypist();
  let request: number | null = null;
  let onCaughtUp: (() => void) | null = null;

  function draw(now: number) {
    request = null;
    if (!motionInEffect()) typist.skip();
    paint?.(typist.advance(now));
    if (typist.isResting()) onCaughtUp?.();
    else schedule();
  }

  const guardedDraw = releaseOnFailure(draw, () => onCaughtUp?.());

  function schedule() {
    request ??= requestAnimationFrame(guardedDraw);
  }

  return {
    receive: (text: string) => {
      typist.receive(text, performance.now());
      schedule();
    },
    isBehind: () => motionInEffect() && !document.hidden && !typist.isResting(),
    whenCaughtUp: (callback: () => void) => {
      onCaughtUp = callback;
      schedule();
    },
    reset: () => {
      if (request !== null) cancelAnimationFrame(request);
      request = null;
      onCaughtUp = null;
      typist = createTypist();
    },
    watch: (painter: (frame: TypedFrame) => void) => {
      paint = painter;
      schedule();
      return () => {
        paint = null;
      };
    },
  };
}
