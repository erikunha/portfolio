import { motionInEffect } from '@/lib/motion/motion';
import { createTypist, EMPTY_FRAME, type TypedFrame } from './typist';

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
  const listeners = new Set<() => void>();
  let typist = createTypist();
  let received = '';
  let frame: TypedFrame = EMPTY_FRAME;
  let request: number | null = null;
  let onCaughtUp: (() => void) | null = null;

  function show(next: TypedFrame) {
    if (next.text === frame.text && next.decoding.length === 0 && frame.decoding.length === 0) {
      return;
    }
    frame = next;
    for (const listener of listeners) listener();
  }

  function draw(now: number) {
    request = null;
    if (!motionInEffect()) {
      show({ text: received, decoding: [] });
      onCaughtUp?.();
      return;
    }
    show(typist.advance(now));
    if (typist.isResting()) onCaughtUp?.();
    else schedule();
  }

  const guardedDraw = releaseOnFailure(draw, () => onCaughtUp?.());

  function schedule() {
    request ??= requestAnimationFrame(guardedDraw);
  }

  return {
    receive: (text: string) => {
      received = text;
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
      received = '';
      frame = EMPTY_FRAME;
      typist = createTypist();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    frame: () => frame,
  };
}
