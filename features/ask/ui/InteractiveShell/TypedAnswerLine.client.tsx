'use client';

import { useLayoutEffect, useRef } from 'react';
import { ShellLineKind, type ShellUi } from '@/content/shell-ui';
import type { TypedAnswer } from './typed-answer';
import type { TypedLetter } from './typist';

const STREAM_CARET = '█';

type TypedAnswerLineProps = { answer: TypedAnswer; ui: ShellUi; onGrow: () => void };

function drawLetter({ letter, glyph }: TypedLetter): Node | string {
  if (!glyph) return letter;
  const span = document.createElement('span');
  span.className = 'shell-decoding';
  span.dataset.glyph = glyph;
  span.textContent = letter;
  return span;
}

export function TypedAnswerLine({ answer, ui, onGrow }: TypedAnswerLineProps) {
  const bodyRef = useRef<HTMLSpanElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new subscription would replace the text already drawn and drop a selection in it, and onGrow only reads a stable ref
  useLayoutEffect(() => {
    const body = bodyRef.current as HTMLSpanElement;
    const caret = body.nextSibling as Element;
    const resolved = new Text();
    const decodingTail = document.createElement('span');
    body.replaceChildren(resolved, decodingTail);
    let drawn = 0;
    let drawnTail = '';
    return answer.watch(({ text, decoding }) => {
      resolved.appendData(text.slice(resolved.length));
      const tail = decoding.map(({ letter, glyph }) => letter + glyph).join();
      if (tail !== drawnTail) {
        drawnTail = tail;
        decodingTail.replaceChildren(...decoding.map(drawLetter));
      }
      const length = text.length + decoding.length;
      if (length === drawn) return;
      drawn = length;
      caret.replaceWith(caret);
      onGrow();
    });
  }, [answer]);

  return (
    <span
      className="shell-line shell-line-output"
      data-kind={ShellLineKind.Output}
      aria-hidden="true"
    >
      <span className="shell-ai-label">{ui.aiLabel}: </span>
      <span ref={bodyRef} />
      <span className="shell-caret" aria-hidden="true">
        {STREAM_CARET}
      </span>
    </span>
  );
}
