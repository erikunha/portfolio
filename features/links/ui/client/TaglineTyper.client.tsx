'use client';

import { useEffect, useRef } from 'react';
import { afterActivation } from '@/lib/dom/prerender.client';
import { splitTail } from '@/lib/format/keep-tail';
import { readMotion } from '@/lib/motion/motion';
import { subscribeMotion } from '@/lib/motion/motion-change';
import { createPauseControl } from '@/lib/motion/pause-control';
import { pauseWhileHidden } from '@/lib/motion/pause-when-hidden';

const TYPE_MS = 70;
const HOLD_MS = 1_540;
const BACK_MS = 40;
const INTER_MS = 280;
const ACCESSIBLE_SEPARATOR = ' · ';
const SPACE = ' ';

function leadingText(phrase: string): string {
  const { head, tail } = splitTail(phrase);
  if (tail === '') return phrase;
  return head === '' ? '' : `${head}${SPACE}`;
}

function write(lead: HTMLElement, tail: HTMLElement, phrase: string, chars: number) {
  const shown = phrase.slice(0, Math.max(chars, 0));
  const leadLength = leadingText(phrase).length;
  lead.textContent = shown.slice(0, leadLength);
  tail.textContent = shown.slice(leadLength);
}

function createTypingSteps(lead: HTMLElement, tail: HTMLElement, phrases: readonly string[]) {
  let phraseIdx = 0;
  let charIdx = 0;
  let phase: 'type' | 'hold' | 'back' = 'type';
  const currentPhrase = () => phrases[phraseIdx % phrases.length] ?? '';

  function typeChar(): number {
    const phrase = currentPhrase();
    charIdx++;
    write(lead, tail, phrase, charIdx);
    if (charIdx < phrase.length) return TYPE_MS;
    phase = 'hold';
    return HOLD_MS;
  }

  function eraseChar(): number {
    charIdx--;
    write(lead, tail, currentPhrase(), charIdx);
    if (charIdx > 0) return BACK_MS;
    phraseIdx++;
    charIdx = 0;
    phase = 'type';
    return INTER_MS;
  }

  return {
    rewind() {
      charIdx = 0;
      phase = 'type';
    },
    next(): number {
      if (phase === 'type') return typeChar();
      if (phase === 'back') return eraseChar();
      phase = 'back';
      return BACK_MS;
    },
  };
}

function animate(lead: HTMLElement, tail: HTMLElement, phrases: readonly string[]): () => void {
  const firstPhrase = phrases[0] ?? '';
  const steps = createTypingSteps(lead, tail, phrases);
  let cancelled = false;
  let activated = false;
  let parked = false;
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const pauses = createPauseControl((paused) => {
    if (paused || !parked) return;
    parked = false;
    tick();
  });

  function tick() {
    if (cancelled) return;
    if (pauses.isPaused()) {
      parked = true;
      return;
    }
    const delay = steps.next();
    timerId = setTimeout(tick, delay);
  }

  function start() {
    if (!activated) return;
    steps.rewind();
    write(lead, tail, firstPhrase, 0);
    tick();
  }

  const cancelActivation = afterActivation(() => {
    activated = true;
    if (readMotion()) start();
  });

  const unwatch = pauseWhileHidden(lead, pauses);

  const unsubscribe = subscribeMotion((on) => {
    clearTimeout(timerId);
    if (on) {
      cancelled = false;
      start();
      return;
    }
    cancelled = true;
    write(lead, tail, firstPhrase, firstPhrase.length);
  });

  return () => {
    cancelled = true;
    cancelActivation();
    clearTimeout(timerId);
    unsubscribe();
    unwatch();
  };
}

export function TaglineTyper({ phrases }: { phrases: readonly string[] }) {
  const leadRef = useRef<HTMLSpanElement>(null);
  const tailRef = useRef<HTMLSpanElement>(null);
  const first = phrases[0] ?? '';
  const firstLead = leadingText(first);

  useEffect(() => {
    const leadEl = leadRef.current;
    const tailEl = tailRef.current;
    if (!leadEl || !tailEl || phrases.length === 0) return;
    return animate(leadEl, tailEl, phrases);
  }, [phrases]);

  return (
    <>
      <span aria-hidden="true">
        <span ref={leadRef}>{firstLead}</span>
        <span ref={tailRef} className="keep-together">
          {first.slice(firstLead.length)}
        </span>
      </span>
      <span className="sr-only">{phrases.join(ACCESSIBLE_SEPARATOR)}</span>
    </>
  );
}
