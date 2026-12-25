'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { ShellLineKind, type ShellUi } from '@/content/shell-ui';
import type { TypedAnswer } from './typed-answer';

const STREAM_CARET = '█';

type TypedAnswerLineProps = { answer: TypedAnswer; ui: ShellUi; onGrow: () => void };

export function TypedAnswerLine({ answer, ui, onGrow }: TypedAnswerLineProps) {
  const { text, decoding } = useSyncExternalStore(answer.subscribe, answer.frame, answer.frame);
  const length = text.length + decoding.length;

  // biome-ignore lint/correctness/useExhaustiveDependencies: the typed length is the signal to keep the end of the feed in view
  useEffect(onGrow, [length]);

  return (
    <span
      className="shell-line shell-line-output"
      data-kind={ShellLineKind.Output}
      data-testid="shell-typed-answer"
      aria-hidden="true"
    >
      <span className="shell-ai-label">{ui.aiLabel}: </span>
      {text}
      {decoding.map(({ at, letter, glyph }) =>
        glyph ? (
          <span key={at} className="shell-decoding" data-glyph={glyph}>
            {letter}
          </span>
        ) : (
          letter
        ),
      )}
      <span key={`caret-${length}`} className="shell-caret" aria-hidden="true">
        {STREAM_CARET}
      </span>
    </span>
  );
}
